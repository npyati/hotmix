/**
 * The synth host's transport to a synth outside the page: the iPhone app's
 * native engine (dsp/src/native.rs), reached through a message handler.
 *
 * The native engine counts its own sample frames from 0, on its own audio
 * clock. The page still schedules in its AudioContext's time, so a context
 * time becomes a native frame through performance.now(), which both are
 * read against:
 *  - the app tells the page the native frame about every 10 ms; a report
 *    that arrived late shows a lower frame for its time, so the clock keeps
 *    the most advanced reading of the last second;
 *  - the context's currentTime moves in steps of a render; the clock keeps
 *    its most advanced reading of the last second the same way.
 * A reading far behind (an interruption) starts the clock again.
 * A note for now or the past (a key played: the engine gives it the
 * context's currentTime) is sent as frame 0, at once: it starts with the
 * next native render. A note scheduled ahead (the sequencer) goes on the
 * mapped frame, so its spacing holds.
 */

const WINDOW_MS = 1000;
// A reading this far behind the leading one means the clock jumped (the
// audio was interrupted and started again), not that it arrived late
const JUMP_SECONDS = 0.1;

/** The most advanced (offset, at) reading of the last WINDOW_MS */
class Leading {
  constructor() {
    this.readings = [];
  }

  add(offset, at) {
    const r = this.readings;
    if (r.length && offset < r[0].offset - JUMP_SECONDS) r.length = 0;
    while (r.length && (r[0].at < at - WINDOW_MS || r[r.length - 1].offset <= offset)) {
      // Drop what's too old, and anything the new reading is ahead of
      if (r[0].at < at - WINDOW_MS) r.shift();
      else r.pop();
    }
    r.push({ offset, at });
  }

  get value() {
    return this.readings.length ? this.readings[0].offset : null;
  }
}

export class NativeClock {
  constructor({ now = () => performance.now() } = {}) {
    this.now = now;
    this.sampleRate = 48000;
    this._native = new Leading(); // native seconds minus performance seconds
    this._context = new Leading(); // context seconds minus performance seconds
  }

  /** The app's report: the native engine has rendered `frame` frames */
  native(frame, sampleRate, at = this.now()) {
    if (sampleRate > 0) this.sampleRate = sampleRate;
    this._native.add(frame / this.sampleRate - at / 1000, at);
  }

  /** Whether the app has reported the native clock yet */
  get running() {
    return this._native.value !== null;
  }

  /** The native frame for a context time */
  frameOf(when, ctx) {
    const at = this.now();
    this._context.add(ctx.currentTime - at / 1000, at);
    const native = this._native.value;
    if (native === null || when <= ctx.currentTime) return 0;
    const performanceSeconds = when - this._context.value;
    return Math.max(0, Math.round((performanceSeconds + native) * this.sampleRate));
  }
}

/**
 * Typed arrays become plain arrays, and what isn't a finite number becomes
 * null (the app reads null as "none": no override, no release limit), so a
 * command survives the trip through a message handler
 */
export function plainCommand(command) {
  return command.map((value) => {
    if (ArrayBuffer.isView(value)) return Array.from(value, v => (Number.isFinite(v) ? v : null));
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    return value;
  });
}

/**
 * A transport for SynthHost: `post(commands)` hands plain commands to the
 * app; the app's reports go to transport.receive({ frame, sampleRate,
 * ended, refused }). Pass the app's one `clock` so it outlives transports.
 */
export function nativeTransport(ctx, { post, now, clock = new NativeClock(now ? { now } : {}) } = {}) {
  const transport = {
    kind: 'native',
    clock,
    onmessage: null,
    post(commands) {
      post(commands.map(plainCommand));
    },
    frameOf(when) {
      return clock.frameOf(when, ctx);
    },
    receive(data) {
      if (!data) return;
      if (Number.isFinite(data.frame)) clock.native(data.frame, data.sampleRate);
      if (data.ended?.length || data.refused !== undefined) transport.onmessage?.(data);
    },
    dispose() {},
  };
  return transport;
}
