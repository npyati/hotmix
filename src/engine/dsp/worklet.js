/**
 * HOT MIX's own signal processing on the audio thread, as AudioWorklet
 * processors (the "new" engine; see ./next.js). The processing itself is
 * the Rust crate in dsp/, run as WebAssembly through ./kernel.js:
 *
 *   hotmix-filter  a zero-delay-feedback state-variable filter (lowpass,
 *                   highpass, bandpass, notch) with a soft-saturating band
 *                   state: sweeps stay smooth, resonance sings instead of
 *                   whistling, and loud input bends rather than clips
 *   hotmix-reverb  an 8-line feedback delay network with input diffusion,
 *                   high-frequency damping and slow modulation of the lines
 *   hotmix-drive   the distortion curve run at 4x the sample rate, so
 *                   heavy settings stay free of aliasing
 *   hotmix-crush   fewer bits and a lower sample rate (`crush`)
 *   hotmix-shift   pitch shift by two crossfaded read heads (`shift`)
 *   hotmix-limiter `limiter on`: a stereo sample-peak ceiling with 5 ms lookahead
 *   hotmix-synth   every note the synth engine plays, in one node: the
 *                   crate's synth (dsp/src/synth), driven by messages
 *
 * This file is bundled with its imports (Vite in the web app, esbuild in
 * the iPhone app), so it loads as one module.
 */
import { SVFilter, FDNReverb, Drive, Crush, Shift, Limiter, Synth } from './kernel.js';
import { runSynthCommand } from './synth-commands.js';

if (typeof registerProcessor === 'function' && typeof AudioWorkletProcessor === 'function') {
  /** Per-channel state, grown when the input gains channels */
  const perChannel = (list, count, make) => {
    while (list.length < count) list.push(make());
    return list;
  };

  /** Free a processor's Rust state as it ends */
  const freeAll = (list) => {
    for (const item of list) item.free();
    list.length = 0;
  };

  class FilterProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'frequency', defaultValue: 20000, minValue: 10, maxValue: 24000, automationRate: 'a-rate' },
        { name: 'resonance', defaultValue: 1, minValue: 0, maxValue: 40, automationRate: 'a-rate' },
      ];
    }
    constructor(options) {
      super();
      this.mode = options?.processorOptions?.mode || 'lowpass';
      this.filters = [];
      this.stopped = false;
      this.port.onmessage = (e) => {
        if (e.data?.stop) this.stopped = true;
        if (e.data?.mode) {
          this.mode = e.data.mode;
          for (const f of this.filters) f.setMode(this.mode);
        }
      };
    }
    process(inputs, outputs, params) {
      const input = inputs[0];
      const output = outputs[0];
      // Only the app ends a processor (stopProcessing, as its note or chain
      // is cleared away). No input is just silence: master's processors sit
      // idle between notes and must still be there for the next one.
      if (this.stopped) {
        freeAll(this.filters);
        return false;
      }
      if (!input || input.length === 0) return true;
      const filters = perChannel(this.filters, output.length, () => new SVFilter(sampleRate, this.mode));
      for (let ch = 0; ch < output.length; ch++) {
        filters[ch].process(input[Math.min(ch, input.length - 1)], output[ch], params.frequency, params.resonance);
      }
      return true;
    }
  }

  class ReverbProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [
        { name: 'decay', defaultValue: 1.5, minValue: 0.05, maxValue: 30, automationRate: 'k-rate' },
        { name: 'freeze', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      ];
    }
    constructor() {
      super();
      this.reverb = new FDNReverb(sampleRate);
      this.stopped = false;
      this.port.onmessage = (e) => { if (e.data?.stop) this.stopped = true; };
    }
    process(inputs, outputs, params) {
      if (this.stopped) return this.end();
      const input = inputs[0];
      const output = outputs[0];
      const inL = input && input.length ? input[0] : null;
      const inR = input && input.length > 1 ? input[1] : null;
      // With no input it keeps running: the tail rings out, and a master
      // reverb waits for the next note. Only stopProcessing ends it.
      if (params.freeze) this.reverb.setFreeze(params.freeze[0]);
      this.reverb.process(inL, inR, output[0], output.length > 1 ? output[1] : null, params.decay[0]);
      return true;
    }
    end() {
      this.reverb?.free();
      this.reverb = null;
      return false;
    }
  }

  class DriveProcessor extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [{ name: 'amount', defaultValue: 25, minValue: 0, maxValue: 100, automationRate: 'k-rate' }];
    }
    constructor() {
      super();
      this.drives = [];
      this.stopped = false;
      this.port.onmessage = (e) => { if (e.data?.stop) this.stopped = true; };
    }
    process(inputs, outputs, params) {
      const input = inputs[0];
      const output = outputs[0];
      if (this.stopped) {
        freeAll(this.drives);
        return false;
      }
      if (!input || input.length === 0) return true;
      const drives = perChannel(this.drives, output.length, () => new Drive());
      for (let ch = 0; ch < output.length; ch++) {
        drives[ch].process(input[Math.min(ch, input.length - 1)], output[ch], params.amount[0]);
      }
      return true;
    }
  }

  /**
   * A processor of one channel per input channel, made by `make`, whose
   * params are one value a block: crush and shift
   */
  const perChannelProcessor = (descriptors, make, run) => class extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return descriptors;
    }
    constructor() {
      super();
      this.units = [];
      this.stopped = false;
      this.port.onmessage = (e) => { if (e.data?.stop) this.stopped = true; };
    }
    process(inputs, outputs, params) {
      const input = inputs[0];
      const output = outputs[0];
      if (this.stopped) {
        freeAll(this.units);
        return false;
      }
      if (!input || input.length === 0) return true;
      const units = perChannel(this.units, output.length, make);
      for (let ch = 0; ch < output.length; ch++) {
        run(units[ch], input[Math.min(ch, input.length - 1)], output[ch], params);
      }
      return true;
    }
  };

  const CrushProcessor = perChannelProcessor([
    { name: 'bits', defaultValue: 8, minValue: 1, maxValue: 24, automationRate: 'k-rate' },
    { name: 'rate', defaultValue: 12000, minValue: 1, maxValue: 192000, automationRate: 'k-rate' },
  ], () => new Crush(sampleRate), (unit, input, output, params) => unit.process(input, output, params.bits[0], params.rate[0]));

  const ShiftProcessor = perChannelProcessor([
    { name: 'pitch', defaultValue: 1200, minValue: -4800, maxValue: 4800, automationRate: 'k-rate' },
  ], () => new Shift(sampleRate), (unit, input, output, params) => unit.process(input, output, params.pitch[0]));

  /**
   * The synth engine's notes, all of them, in one node. The page sends
   * lists of commands (synth-host.js); frames are the context's own
   * (when x sampleRate), so notes start on their sample. Ended notes are
   * posted back as { ended: [ids] }. Lives until told { dispose }.
   */
  class SynthProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.synth = new Synth(sampleRate);
      this.synth.setFrame(currentFrame);
      this.right = new Float32Array(128);
      this.port.onmessage = (e) => {
        if (!this.synth) return;
        for (const command of e.data) this.run(command);
      };
    }
    run(c) {
      if (!this.synth) return;
      if (!runSynthCommand(this.synth, c, (message) => this.port.postMessage(message))) this.synth = null;
    }
    process(inputs, outputs) {
      const s = this.synth;
      if (!s) return false;
      const out = outputs[0];
      const left = out[0];
      if (!left) return true;
      let right = out[1];
      if (!right) {
        if (this.right.length !== left.length) this.right = new Float32Array(left.length);
        right = this.right;
      }
      s.setFrame(currentFrame);
      s.render(left, right);
      const ended = s.takeEnded();
      if (ended.length) this.port.postMessage({ ended });
      return true;
    }
  }

  const CEILING = 10 ** (-1 / 20); // -1 dBFS, sample peaks
  class LimiterProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.limiter = new Limiter(sampleRate);
      this.active = false;
      this.failed = false;
      // Frames of input still inside the lookahead once the input goes away
      this.pending = 0;
      this.stopped = false;
      this.port.onmessage = (e) => { if (e.data?.stop) this.stopped = true; };
    }
    process(inputs, outputs) {
      if (this.stopped) {
        this.limiter?.free();
        this.limiter = null;
        return false;
      }
      const input = inputs[0];
      const output = outputs[0];
      if (!output?.length) return true;
      const connected = !!input?.length;
      // Between notes, once what it was holding has left and its gain is
      // back at rest, there is nothing to do until the next one. A quiet
      // block does not show that: the lookahead can still hold sound.
      if (!connected && !this.active) return true;
      const inL = connected ? input[0] : null;
      const inR = connected && input.length > 1 ? input[1] : null;
      try {
        this.limiter ??= new Limiter(sampleRate);
        const activity = this.limiter.process(inL, inR, output[0], output.length > 1 ? output[1] : null, CEILING);
        this.pending = connected ? this.limiter.latency : Math.max(0, this.pending - output[0].length);
        this.active = connected || this.pending > 0 || activity > 1e-9;
      } catch (error) {
        // Silence is under any ceiling; what it was holding went with its state
        this.active = false;
        this.pending = 0;
        for (const channel of output) channel.fill(0);
        try { this.limiter?.free(); } catch { /* discard damaged state */ }
        this.limiter = null;
        if (!this.failed) this.port.postMessage({ error: String(error) });
        this.failed = true;
      }
      return true;
    }
  }

  registerProcessor('hotmix-limiter', LimiterProcessor);
  registerProcessor('hotmix-filter', FilterProcessor);
  registerProcessor('hotmix-reverb', ReverbProcessor);
  registerProcessor('hotmix-drive', DriveProcessor);
  registerProcessor('hotmix-crush', CrushProcessor);
  registerProcessor('hotmix-shift', ShiftProcessor);
  registerProcessor('hotmix-synth', SynthProcessor);
}
