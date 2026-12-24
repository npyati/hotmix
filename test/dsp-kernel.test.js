import { describe, it, expect, beforeAll } from 'vitest';
import { join } from 'node:path';
import { SVFilter, FDNReverb, Drive, Crush, Shift, kernel } from '../src/engine/dsp/kernel.js';
import { SOURCE_HASH } from '../src/engine/dsp/kernel.wasm.js';
import { dspSourceHash } from '../scripts/dsp-hash.mjs';

const SR = 48000;

function noise(n, seed = 7) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    seed = (seed * 16807) % 2147483647;
    out[i] = (seed / 2147483647) * 2 - 1;
  }
  return out;
}

describe('the Rust kernel', () => {
  it('is built from the Rust sources as they are now (run npm run build:dsp)', () => {
    expect(SOURCE_HASH).toBe(dspSourceHash(join(__dirname, '..', 'dsp')));
  });

  it('needs nothing from the page to run', () => {
    expect(typeof kernel().filter_new).toBe('function');
    expect(kernel().memory).toBeInstanceOf(WebAssembly.Memory);
  });

  it('filters a block as it filters sample by sample, cutoff moving each sample', () => {
    const n = 1000; // more than one internal block
    const x = noise(n);
    const freq = new Float32Array(n).map((_, i) => 200 + 5000 * (i / n));
    const res = new Float32Array([6]);
    const block = new SVFilter(SR, 'lowpass');
    const out = new Float32Array(n);
    block.process(x, out, freq, res);
    const single = new SVFilter(SR, 'lowpass');
    for (let i = 0; i < n; i++) {
      single.tune(Math.fround(freq[i]), 6);
      expect(out[i]).toBeCloseTo(single.tick(x[i]), 5);
    }
  });

  it('runs the room and the drive in blocks as sample by sample', () => {
    const n = 700;
    const x = noise(n);
    const room = new FDNReverb(SR);
    const outL = new Float32Array(n);
    const outR = new Float32Array(n);
    const peak = room.process(x, null, outL, outR, 2);
    const one = new FDNReverb(SR);
    one.setDecay(2);
    const o = [0, 0];
    let worst = 0;
    for (let i = 0; i < n; i++) {
      one.tick(x[i], x[i], o);
      expect(outL[i]).toBeCloseTo(o[0], 5);
      expect(outR[i]).toBeCloseTo(o[1], 5);
      worst = Math.max(worst, Math.abs(o[0]) + Math.abs(o[1]));
    }
    expect(peak).toBeCloseTo(worst, 4);

    const drive = new Drive();
    const driven = new Float32Array(n);
    drive.process(x, driven, 60);
    const d1 = new Drive();
    for (let i = 0; i < n; i++) expect(driven[i]).toBeCloseTo(d1.tick(x[i], 60), 5);
  });

  it('a room with no input rings out to silence', () => {
    const room = new FDNReverb(SR);
    const block = new Float32Array(128);
    room.process(new Float32Array(128).fill(0.5), null, block, null, 0.3);
    let peak = 1;
    for (let i = 0; i < 200; i++) peak = room.process(null, null, block, null, 0.3);
    expect(peak).toBeLessThan(1e-5);
  });

  it('gives its memory back: thousands of notes leave the module the same size', () => {
    for (let i = 0; i < 200; i++) new SVFilter(SR).free();
    const before = kernel().memory.buffer.byteLength;
    for (let i = 0; i < 5000; i++) {
      const f = new SVFilter(SR);
      const d = new Drive();
      f.free();
      d.free();
      f.free(); // a second free is harmless
    }
    expect(kernel().memory.buffer.byteLength).toBe(before);
  });
});

describe('the worklet processors', () => {
  const registered = {};

  beforeAll(async () => {
    globalThis.sampleRate = SR;
    globalThis.AudioWorkletProcessor = class {
      constructor() { this.port = { onmessage: null }; }
    };
    globalThis.registerProcessor = (name, cls) => { registered[name] = cls; };
    await import('../src/engine/dsp/worklet.js?processors');
  });

  const block = (fill) => new Float32Array(128).fill(fill);

  it('registers the filter, the room, the drive, the crusher, the shifter, the limiter and the synth', () => {
    expect(Object.keys(registered).sort()).toEqual(['hotmix-crush', 'hotmix-drive', 'hotmix-filter', 'hotmix-limiter', 'hotmix-reverb', 'hotmix-shift', 'hotmix-synth']);
  });

  /** A second of a 220 Hz sine through a processor, in blocks; the output */
  const render = (p, params, seconds = 1) => {
    const out = [];
    for (let b = 0; b < (SR * seconds) / 128; b++) {
      const input = new Float32Array(128).map((_, i) => 0.5 * Math.sin(2 * Math.PI * 220 * (b * 128 + i) / SR));
      const o = [[block(0), block(0)]];
      expect(p.process([[input, input]], o, params)).toBe(true);
      out.push(...o[0][0]);
    }
    return Float32Array.from(out);
  };
  /** The largest jump between neighbouring samples */
  const biggestStep = (x) => x.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - x[i - 1])) : m), 0);

  it('the crusher holds and rounds, with no NaN, and stops', () => {
    const p = new registered['hotmix-crush']();
    const out = render(p, { bits: [3], rate: [4000] });
    expect(out.every(Number.isFinite)).toBe(true);
    // Three bits: a handful of levels
    expect(new Set(out.map(v => Math.round(v * 1e4))).size).toBeLessThanOrEqual(8);
    p.port.onmessage({ data: { stop: true } });
    expect(p.process([[block(0.3)]], [[block(0)]], { bits: [8], rate: [8000] })).toBe(false);
  });

  it('the shifter moves the pitch without a click or NaN, and stops', () => {
    const p = new registered['hotmix-shift']();
    const out = render(p, { pitch: [700] });
    expect(out.every(Number.isFinite)).toBe(true);
    // A 220 Hz sine at 0.5 moves at most ~0.015 a sample; a seam would jump
    expect(biggestStep(out.subarray(4800))).toBeLessThan(0.05);
    p.port.onmessage({ data: { stop: true } });
    expect(p.process([[block(0.3)]], [[block(0)]], { pitch: [0] })).toBe(false);
  });

  it('the room frozen holds its tail', () => {
    const p = new registered['hotmix-reverb']();
    const out = [[block(0), block(0)]];
    for (let i = 0; i < 40; i++) p.process([[block(0.3)]], out, { decay: [0.3], freeze: [0] });
    const energy = () => {
      let e = 0;
      for (let i = 0; i < 40; i++) {
        p.process([[block(0.3)]], out, { decay: [0.3], freeze: [1] });
        for (const ch of out[0]) for (const v of ch) e += v * v;
      }
      return e;
    };
    energy(); // (the freeze glides in over 50 ms)
    const first = energy();
    for (let i = 0; i < 400; i++) p.process([[block(0.3)]], out, { decay: [0.3], freeze: [1] });
    const later = energy();
    expect(later).toBeGreaterThan(first * 0.8);
    expect(later).toBeLessThan(first * 1.2);
  });

  it('the filter passes DC on both channels, idles without input, and ends when told to stop', () => {
    const p = new registered['hotmix-filter']({ processorOptions: { mode: 'lowpass' } });
    const out = [[block(0), block(0)]];
    let alive;
    for (let i = 0; i < 40; i++) {
      alive = p.process([[block(0.5), block(-0.5)]], out, { frequency: new Float32Array([1000]), resonance: new Float32Array([0]) });
    }
    expect(alive).toBe(true);
    expect(out[0][0][127]).toBeCloseTo(0.5, 3);
    expect(out[0][1][127]).toBeCloseTo(-0.5, 3);
    // No input is silence between notes, not the end (a master filter waits)
    expect(p.process([[]], out, { frequency: new Float32Array([1000]), resonance: new Float32Array([0]) })).toBe(true);
    p.port.onmessage({ data: { stop: true } });
    expect(p.process([[]], out, { frequency: new Float32Array([1000]), resonance: new Float32Array([0]) })).toBe(false);
    expect(p.filters.length).toBe(0);
  });

  it('a mode message changes the filter', () => {
    const p = new registered['hotmix-filter']({ processorOptions: { mode: 'lowpass' } });
    p.port.onmessage({ data: { mode: 'highpass' } });
    const out = [[block(0)]];
    for (let i = 0; i < 40; i++) p.process([[block(0.5)]], out, { frequency: new Float32Array([1000]), resonance: new Float32Array([0]) });
    expect(Math.abs(out[0][0][127])).toBeLessThan(0.01);
  });

  it('the room answers an impulse in stereo, waits through silence, and ends when told to stop', () => {
    const p = new registered['hotmix-reverb']();
    const impulse = block(0); impulse[0] = 1;
    const out = [[block(0), block(0)]];
    p.process([[impulse]], out, { decay: [0.2] });
    let energy = 0;
    for (let i = 0; i < 10; i++) {
      p.process([[block(0)]], out, { decay: [0.2] });
      for (const ch of out[0]) for (const v of ch) energy += v * v;
    }
    expect(energy).toBeGreaterThan(0);
    let alive = true;
    for (let i = 0; i < 2000 && alive; i++) alive = p.process([[]], out, { decay: [0.2] });
    expect(alive).toBe(true);
    p.port.onmessage({ data: { stop: true } });
    expect(p.process([[]], out, { decay: [0.2] })).toBe(false);
    expect(p.reverb).toBe(null);
  });

  it('the drive shapes and stops', () => {
    const p = new registered['hotmix-drive']();
    const out = [[block(0)]];
    for (let i = 0; i < 4; i++) p.process([[block(0.3)]], out, { amount: [50] });
    expect(out[0][0][127]).toBeGreaterThan(0.3);
    p.port.onmessage({ data: { stop: true } });
    expect(p.process([[block(0.3)]], out, { amount: [50] })).toBe(false);
  });
});
