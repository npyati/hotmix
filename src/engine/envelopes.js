/**
 * Envelope scheduling primitives.
 *
 * Every scheduled ramp is recorded as (time, value) breakpoints in an
 * EnvelopeTracker, so the exact envelope value at any timestamp can be
 * computed analytically. Releases anchor an explicit event at the release
 * time from the *computed* value:
 *  - never read param.value for automation (stale mid-ramp in some engines)
 *  - linearRampToValueAtTime ramps from the previous event, so without an
 *    anchor a release would jump to a mid-interpolated value (audible click)
 *  - works for future timestamps (time-addressable), which
 *    cancelAndHoldAtTime alone cannot anchor and Firefox lacks entirely
 */

export function cancelAndHold(param, time) {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(time);
    return true;
  }
  param.cancelScheduledValues(time);
  return false;
}

export class EnvelopeTracker {
  constructor(param) {
    this.param = param;
    this.points = []; // [{t, v}] sorted by t; linear segments between
  }

  setValueAt(v, t) {
    this.param.setValueAtTime(v, t);
    this._record(t, v, true);
  }

  rampTo(v, t) {
    this.param.linearRampToValueAtTime(v, t);
    this._record(t, v, false);
  }

  _record(t, v, isStep) {
    // Drop any points at/after t (they're being rescheduled)
    while (this.points.length && this.points[this.points.length - 1].t >= t) {
      this.points.pop();
    }
    if (isStep && this.points.length) {
      // A step holds the previous value right up to t
      const prev = this.points[this.points.length - 1];
      this.points.push({ t, v: prev.v });
    }
    this.points.push({ t, v });
  }

  valueAt(t) {
    const pts = this.points;
    if (pts.length === 0) return this.param.value;
    if (t <= pts[0].t) return pts[0].v;
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i].t) {
        const a = pts[i - 1];
        const b = pts[i];
        if (b.t === a.t) return b.v;
        const frac = (t - a.t) / (b.t - a.t);
        return a.v + (b.v - a.v) * frac;
      }
    }
    return pts[pts.length - 1].v;
  }

  // Capture the automation a tentative gate is about to replace. Replay
  // only future endpoints. A pair at the same time represents a step.
  saveFrom(when) {
    const original = this.points.slice();
    return () => {
      this.param.cancelScheduledValues(when);
      for (const [i, { t, v }] of original.entries()) {
        if (t < when) continue;
        if (i === 0 || original[i - 1].t === t) this.param.setValueAtTime(v, t);
        else this.param.linearRampToValueAtTime(v, t);
      }
      this.points = original;
    };
  }

  /**
   * Truncate the envelope at `t` (hold the computed value) — the anchor
   * for a following release ramp.
   */
  holdAt(t) {
    const v = this.valueAt(t);
    const held = cancelAndHold(this.param, t);
    // cancelScheduledValues also removes the endpoint of an in-flight
    // ramp. Restore the part before the cut, especially for future gates.
    if (!held && this.points[0]?.t < t && t <= this.points.at(-1).t) {
      this.param.linearRampToValueAtTime(v, t);
    }
    this.param.setValueAtTime(v, t);
    while (this.points.length && this.points[this.points.length - 1].t > t) {
      this.points.pop();
    }
    this.points.push({ t, v });
    return v;
  }

  /**
   * Hold at `when`, then ramp to zero over `releaseTime` seconds.
   * Returns the time the envelope reaches silence.
   */
  release(when, releaseTime) {
    this.holdAt(when);
    const end = when + Math.max(0.003, releaseTime);
    this.rampTo(0, end);
    return end;
  }
}

/**
 * Attack -> sustain (no decay stage; peak == sustain, per-osc level shape)
 */
export function scheduleAttackSustain(tracker, { attack, sustain }, when) {
  tracker.setValueAt(0, when);
  tracker.rampTo(sustain, when + Math.max(0.003, attack));
}

/**
 * Attack -> decay -> sustain (normalized voice shape)
 */
export function scheduleADS(tracker, { attack, decay, sustain, peak = 1 }, when) {
  tracker.setValueAt(0, when);
  const attackEnd = when + Math.max(0.003, attack);
  tracker.rampTo(peak, attackEnd);
  tracker.rampTo(sustain, attackEnd + Math.max(0.003, decay));
}

// ---------------------------------------------------------------------------
// The envelope modulator's whole shape: delay, attack, hold, decay, sustain,
// a curve on every stage, and `repeat`. One drawing for both the scheduled
// automation (scheduleEnvelope) and the value read as a note starts
// (envelopeAt, used by modulation.js).
// ---------------------------------------------------------------------------

/** Linear pieces each curved stage is scheduled as */
export const CURVE_SEGMENTS = 8;
/** A repeating envelope is scheduled this far ahead at most... */
export const REPEAT_HORIZON = 600; // seconds
/** ...and in no more than this many automation events */
export const REPEAT_EVENTS = 2400;
const MIN_STAGE = 0.003;

/**
 * How far along a stage is, 0..1, bent by `curve` (-100..100): 0 straight;
 * above 0 fast first and settling, as an analog envelope; below 0 slow first
 */
export function bend(u, curve = 0) {
  const k = (Number(curve) || 0) / 100 * 5;
  if (Math.abs(k) < 1e-6) return u;
  return (1 - Math.exp(-k * u)) / (1 - Math.exp(-k));
}

/** Stage lengths, in seconds, as the envelope runs them */
function stagesOf(shape) {
  return {
    delay: Math.max(0, shape.delay || 0),
    attack: Math.max(MIN_STAGE, shape.attack || 0),
    hold: Math.max(0, shape.hold || 0),
    decay: Math.max(MIN_STAGE, shape.decay || 0),
    sustain: shape.sustain ?? 1,
    curve: shape.curve || 0,
    repeat: !!shape.repeat,
  };
}

/**
 * The envelope's value (0..1) `elapsed` seconds after the key went down,
 * while it is held. `shape`: { attack, decay, sustain, delay, hold, curve,
 * repeat }, times in seconds, sustain 0..1.
 */
export function envelopeAt(elapsed, shape) {
  const s = stagesOf(shape);
  let t = elapsed - s.delay;
  if (t < 0) return 0;
  const cycle = (time, from) => {
    if (time < s.attack) return from + (1 - from) * bend(time / s.attack, s.curve);
    time -= s.attack;
    if (time < s.hold) return 1;
    time -= s.hold;
    if (time < s.decay) return 1 + (s.sustain - 1) * bend(time / s.decay, s.curve);
    return null;
  };
  const first = cycle(t, 0);
  if (first !== null) return first;
  if (!s.repeat) return s.sustain;
  const period = s.attack + s.hold + s.decay;
  t = (t - period) % period;
  return cycle(t, s.sustain) ?? s.sustain;
}

/** A ramp from `from` to `to` between t0 and t1, curved */
export function curveTo(tracker, from, to, t0, t1, curve = 0) {
  if (!curve) {
    tracker.rampTo(to, t1);
    return;
  }
  for (let i = 1; i <= CURVE_SEGMENTS; i++) {
    const u = i / CURVE_SEGMENTS;
    tracker.rampTo(from + (to - from) * bend(u, curve), t0 + (t1 - t0) * u);
  }
}

/**
 * Schedule the whole envelope from `when`. `from` is where it starts (0 for
 * a new note; the value it was at when master's envelope starts again).
 * A repeating envelope goes round for as long as REPEAT_HORIZON, or
 * REPEAT_EVENTS, allow; a release cuts it off as usual.
 */
export function scheduleEnvelope(tracker, shape, when, { from = 0, fresh = true } = {}) {
  const s = stagesOf(shape);
  if (fresh) tracker.setValueAt(from, when);
  let t = when;
  if (s.delay > 0) {
    t += s.delay;
    tracker.rampTo(from, t);
  }
  const cycle = (start) => {
    curveTo(tracker, start, 1, t, t + s.attack, s.curve);
    t += s.attack;
    if (s.hold > 0) {
      t += s.hold;
      tracker.rampTo(1, t);
    }
    curveTo(tracker, 1, s.sustain, t, t + s.decay, s.curve);
    t += s.decay;
  };
  cycle(from);
  if (!s.repeat) return t;
  const period = s.attack + s.hold + s.decay;
  const events = (s.curve ? 2 * CURVE_SEGMENTS : 2) + (s.hold > 0 ? 1 : 0);
  const cycles = Math.min(Math.ceil(REPEAT_HORIZON / period), Math.floor(REPEAT_EVENTS / events));
  for (let i = 0; i < cycles; i++) cycle(s.sustain);
  return t;
}

/** Hold at `when`, then fall to zero over `releaseTime`, curved; returns the end */
export function releaseCurved(tracker, when, releaseTime, curve = 0) {
  if (!curve) return tracker.release(when, releaseTime);
  const v = tracker.holdAt(when);
  const end = when + Math.max(MIN_STAGE, releaseTime);
  curveTo(tracker, v, 0, when, end, curve);
  return end;
}
