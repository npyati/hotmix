/**
 * MIDI out and the MIDI clock (CL-63).
 *
 *   MidiOut   notes to hardware: a track or instrument with `output midi`
 *             (src/dsl/output.js) sends its notes to a device, timed on
 *             the audio clock; and the bytes the clock and `sends cc` send
 *   ClockOut  24 clock ticks a beat, start and stop, while HOT MIX's
 *             transport runs, for the devices marked `clock out`
 *   ClockIn   follows a device marked `clock in`: its tempo, from the ticks
 *             (24 a beat, averaged over a beat), and its start, continue
 *             and stop
 *
 * Nothing here touches the browser's MIDI directly: ports come in as
 * objects with `name` and `send(bytes, timestamp)`, so tests pass fakes.
 */
import { portMatches } from './midi-devices.js';

export const CLOCK = 0xf8;
export const START = 0xfa;
export const CONTINUE = 0xfb;
export const STOP = 0xfc;
export const PPQN = 24;

const EPSILON = 1e-9;
const perfNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class MidiOut {
  /**
   * clock: the AudioContext (currentTime); transport: the lookahead
   * scheduler (src/engine/transport.js), which books each note-off just
   * before it is due, so a stopped loop can take its note-offs back;
   * outputs(): the MIDI output ports; devices(): the document's devices
   */
  constructor({ clock, transport = null, outputs = () => [], devices = () => new Map(), now = perfNow } = {}) {
    this.clock = clock;
    this.transport = transport;
    this.outputs = outputs;
    this.devices = devices;
    this.now = now;
    this._sounding = new Set(); // { owner, ports, status, midi, on, event, finish }
  }

  /** The ports a device name reaches: its own (by its match), or with no name every output */
  ports(device = null) {
    const all = [...(this.outputs() ?? [])].filter(p => p && p.state !== 'disconnected');
    if (!device) return all;
    const d = this.devices()?.get?.(device);
    return d ? all.filter(p => portMatches(p.name, d.match)) : [];
  }

  /** Audio-clock time to the performance.now() time Web MIDI stamps with */
  stamp(when) {
    const now = this.now();
    if (when == null || !this.clock) return now;
    return now + Math.max(0, (when - this.clock.currentTime) * 1000);
  }

  send(ports, bytes, when) {
    const at = this.stamp(when);
    for (const port of ports) {
      try { port.send(bytes, at); } catch (e) { /* a port unplugged mid-send */ }
    }
  }

  /**
   * One note from `when` to `end` (audio-clock seconds) to `dest` ({ device,
   * channel }). `owner` groups notes so a player can cut its own.
   */
  note(owner, dest, midi, velocity, when, end) {
    const ports = this.ports(dest?.device);
    if (!ports.length || midi < 0 || midi > 127) return;
    const ch = ((dest.channel ?? 1) - 1) & 0x0f;
    // The same note ending as this one starts lets go first, or its
    // note-off (at the same moment) would cut the new one
    for (const prev of [...this._sounding]) {
      if (prev.ch === ch && prev.midi === midi && prev.end <= when + EPSILON && prev.ports.some(p => ports.includes(p))) {
        if (prev.event) this.transport?.cancel(prev.event);
        prev.finish(prev.end);
      }
    }
    this.send(ports, [0x90 | ch, midi, clampVelocity(velocity)], when);
    const entry = { owner, ports, ch, midi, on: when, end, event: null };
    entry.finish = (at) => {
      if (!this._sounding.delete(entry)) return;
      this.send(ports, [0x80 | ch, midi, 0], at);
    };
    this._sounding.add(entry);
    if (this.transport) entry.event = this.transport.schedule(end, at => entry.finish(at));
    else entry.finish(end);
  }

  /**
   * Stop an owner's notes that start at or after `from` (pending ones a
   * replaced loop had booked), or all of them: their note-offs go now (or
   * as they start, for one booked ahead), not when they were due
   */
  cut(owner, from = -Infinity) {
    const now = this.clock?.currentTime ?? 0;
    for (const entry of [...this._sounding]) {
      if (entry.owner !== owner) continue;
      if (from !== -Infinity && entry.on < from - EPSILON) continue;
      if (entry.event) this.transport?.cancel(entry.event);
      entry.finish(Math.max(now, entry.on ?? now));
    }
  }

  /** Notes held from the keyboard: on now, off on release(). Returns what release() takes */
  hold(dest, notes, velocity, when) {
    const ports = this.ports(dest?.device);
    if (!ports.length) return null;
    const ch = ((dest.channel ?? 1) - 1) & 0x0f;
    const held = notes.filter(n => n >= 0 && n <= 127);
    for (const n of held) this.send(ports, [0x90 | ch, n, clampVelocity(velocity)], when);
    return { ports, ch, notes: held };
  }

  release(held, when) {
    if (!held) return;
    for (const n of held.notes) this.send(held.ports, [0x80 | held.ch, n, 0], when);
  }

  /** Everything off: what is sounding, then all notes off on every port that played */
  allOff() {
    const ports = new Set();
    for (const entry of [...this._sounding]) {
      if (entry.event) this.transport?.cancel(entry.event);
      for (const p of entry.ports) ports.add(p);
      entry.finish(null);
    }
    for (const p of ports) {
      for (let ch = 0; ch < 16; ch++) {
        try { p.send([0xb0 | ch, 123, 0]); } catch (e) { /* unplugged */ }
      }
    }
  }
}

function clampVelocity(v) {
  return Math.max(1, Math.min(127, Math.round(v ?? 100)));
}

/**
 * MIDI clock out: call tick() every 25 ms or so. state() says whether the
 * transport runs, its tempo and its beat origin (audio-clock seconds,
 * where beat one fell); send(bytes, when) sends to every `clock out`
 * device. Ticks are booked a little ahead and stamped, like the notes.
 */
export class ClockOut {
  constructor({ clock, send, state, lookahead = 0.1 }) {
    this.clock = clock;
    this.sendBytes = send;
    this.state = state;
    this.lookahead = lookahead;
    this.running = false;
    this.next = 0;
    this.origin = null;
  }

  tick() {
    const { running, tempo, origin } = this.state() || {};
    const now = this.clock.currentTime;
    if (!running || !(tempo > 0)) {
      if (this.running) this.stop(now);
      return;
    }
    const step = 60 / (tempo * PPQN);
    if (!this.running) {
      // Start on beat one: a count-in starts the far device when HOT MIX's loop does
      this.running = true;
      const start = Math.max(origin ?? now, now);
      this.origin = origin;
      this.next = start;
      this.sendBytes([START], start);
    } else if (origin != null && origin !== this.origin) {
      // The beat moved (a tempo change starts its bars afresh): keep to it
      this.origin = origin;
      this.next = origin + Math.ceil((this.next - origin) / step - EPSILON) * step;
    }
    const horizon = now + this.lookahead;
    while (this.next < horizon) {
      this.sendBytes([CLOCK], this.next);
      this.next += step;
    }
  }

  stop(now = this.clock.currentTime) {
    this.running = false;
    this.origin = null;
    this.sendBytes([STOP], now);
  }
}

/**
 * MIDI clock in. message(status, ms) with each real-time byte from the
 * device and its time in milliseconds. The tempo is the average tick
 * over the last beat; a gap of half a second (the clock stopped) starts
 * the count again. onTempo(bpm) is called once a beat.
 */
export class ClockIn {
  constructor({ onTempo = () => {}, onStart = () => {}, onContinue = () => {}, onStop = () => {}, window = PPQN } = {}) {
    Object.assign(this, { onTempo, onStart, onContinue, onStop, window });
    this.ticks = [];
    this.count = 0;
    this.bpm = null;
  }

  message(status, ms = perfNow()) {
    if (status === CLOCK) return this._tick(ms);
    if (status === START) {
      this.count = 0;
      this.onStart();
    } else if (status === CONTINUE) {
      this.onContinue();
    } else if (status === STOP) {
      this.onStop();
    }
  }

  _tick(ms) {
    const last = this.ticks.at(-1);
    if (last !== undefined && (ms - last > 500 || ms < last)) this.ticks = [];
    this.ticks.push(ms);
    if (this.ticks.length > this.window + 1) this.ticks.shift();
    this.count++;
    // Half a beat of ticks is enough for a first reading
    if (this.ticks.length < Math.ceil(this.window / 2) + 1) return;
    const span = this.ticks.at(-1) - this.ticks[0];
    if (!(span > 0)) return;
    const interval = span / (this.ticks.length - 1);
    this.bpm = 60000 / (interval * PPQN);
    if (this.count % PPQN === 0 || this.ticks.length === Math.ceil(this.window / 2) + 1) this.onTempo(roundTempo(this.bpm));
  }
}

/** A measured tempo as the text writes it: a whole number when it is that close, else tenths */
export function roundTempo(bpm) {
  const whole = Math.round(bpm);
  return Math.abs(bpm - whole) < 0.25 ? whole : Math.round(bpm * 10) / 10;
}
