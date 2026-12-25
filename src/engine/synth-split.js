/**
 * A note the synth engine plays on several synths at once (CL-46).
 *
 * A synth renders a note into one output. When a note's oscillators go
 * different ways (one into a mix, another to the bus or a send) or one has
 * a delay or reverb of its own (`effect echo` under it, shared by that
 * oscillator's notes, osc-effects.js), the note is split: each group of
 * oscillators that goes the same way plays on the synth for that way, and
 * the parts start, release and end together as one note.
 *
 * `synthGroups` says how to split; `SplitVoice` is what the engine holds.
 */
import { resolveAttr, resolveNumeric } from './resolve.js';
import { currentComponent } from './component-factory.js';
import { modulationRefs } from './modulation.js';
import { oscillatorRouting, shareOf, synthRoute } from './routing.js';
import { oscillatorEffects, splitEffects } from './osc-effects.js';
import { OSCILLATOR_SOURCES } from '../dsl/schemas.js';

/** Modulators whose every note draws its own values: two synths would draw two */
const DRAWS = new Set(['noise', 'random']);

/** The oscillators `osc` listens to (FM, ring, sync), by name */
function drivers(store, osc, scopeKey) {
  const attrs = osc.attributes || {};
  const names = [];
  for (const attr of ['pitch', 'detune', 'volume']) {
    for (const ref of modulationRefs(store, attrs[attr])) {
      if (OSCILLATOR_SOURCES.includes(ref.componentType)) names.push(ref.value);
    }
  }
  const sync = resolveAttr(store, currentComponent(store, osc).attributes.sync, scopeKey).value;
  const syncName = sync && typeof sync === 'object' ? sync.value : sync;
  if (typeof syncName === 'string') names.push(syncName);
  return names;
}

/** The modulators of `osc` (and its filter) that draw values per note */
function drawsOf(store, osc) {
  const found = new Set();
  const look = (component) => {
    for (const value of Object.values(component?.attributes || {})) {
      for (const ref of modulationRefs(store, value)) {
        const c = store.getComponent(ref.value);
        const random = c && (DRAWS.has(c.type) || (c.type === 'lfo' && resolveAttr(store, c.attributes.wave, null).value === 'random'));
        if (random) found.add(ref.value);
      }
    }
  };
  look(osc);
  const filter = resolveAttr(store, osc.attributes?.filter, null).value;
  const name = filter && typeof filter === 'object' ? filter.value : filter;
  if (typeof name === 'string') look(store.getComponent(name));
  return found;
}

/**
 * How to play a note whose oscillators are `oscs` on synths.
 *
 * Returns null when one synth plays it (nothing to split: the engine's
 * own route, or none), false when it can't be split (an oscillator heard
 * in one group drives one in another, or two groups would each draw their
 * own random values from one modulator), or the groups:
 * [{ oscs, names: Set, route, chain }], where `route` is what synthRoute
 * gives for the group (null: the bus) and `chain` is { osc, effects } when
 * the group is one oscillator with a delay or reverb of its own.
 */
export function synthGroups(store, oscs, instrumentScope = null, patchRouting = null, scopeKey = null) {
  if (!oscs.length) return null;
  const chainOf = new Map();
  for (const osc of oscs) {
    const { shared } = splitEffects(oscillatorEffects(store, osc));
    if (shared.length) chainOf.set(osc.name, shared);
  }
  if (!chainOf.size && synthRoute(store, oscs, instrumentScope, patchRouting, scopeKey) !== false) return null;

  const level = (osc) => resolveNumeric(store, currentComponent(store, osc).attributes?.volume, scopeKey, 50);
  const way = (osc) => {
    if (chainOf.has(osc.name)) return `chain:${osc.name}`;
    const r = oscillatorRouting(store, osc, instrumentScope, patchRouting);
    const shares = r.sends.map(s => `${s.name}:${s.mix ? 'mix' : 'send'}:${shareOf(store, s.amount, scopeKey)}`).sort().join(',');
    return `into:${r.into ?? ''}|${shares}`;
  };
  const groups = new Map(); // way -> oscillators
  const wayOf = new Map();
  for (const osc of oscs) {
    // (one at volume 0 only drives others: it goes where they go, below)
    if (level(osc) === 0 && !chainOf.has(osc.name)) continue;
    const w = way(osc);
    wayOf.set(osc.name, w);
    if (!groups.has(w)) groups.set(w, []);
    groups.get(w).push(osc);
  }
  if (!groups.size) return null;

  // Oscillators driving oscillators: a silent one joins every group it
  // drives (it is only heard through them); a heard one must be in the
  // group of everything it drives
  const byName = new Map(oscs.map(o => [o.name, o]));
  const pull = (w, name, seen = new Set()) => {
    if (seen.has(name)) return true;
    seen.add(name);
    const source = byName.get(name);
    if (!source) return true; // drives nothing in this note
    if (wayOf.has(name)) {
      if (wayOf.get(name) !== w) return false;
    } else if (!groups.get(w).includes(source)) {
      groups.get(w).push(source);
    }
    return drivers(store, source, scopeKey).every(n => pull(w, n, seen));
  };
  for (const [w, members] of groups) {
    for (const osc of [...members]) {
      if (!drivers(store, osc, scopeKey).every(n => pull(w, n))) return false;
    }
  }

  // A random modulator two groups read would draw differently in each
  const drawnBy = new Map();
  for (const [w, members] of groups) {
    for (const osc of members) {
      for (const name of drawsOf(store, osc)) {
        if (drawnBy.has(name) && drawnBy.get(name) !== w) return false;
        drawnBy.set(name, w);
      }
    }
  }

  const out = [];
  for (const [w, members] of groups) {
    const route = synthRoute(store, members, instrumentScope, patchRouting, scopeKey);
    if (route === false) return false;
    const chained = w.startsWith('chain:') ? members.find(o => chainOf.has(o.name)) : null;
    out.push({
      oscs: members,
      names: new Set(members.map(o => o.name)),
      route,
      chain: chained ? { osc: chained, effects: chainOf.get(chained.name) } : null,
    });
  }
  return out;
}

/**
 * The parts of one split note, held by the engine and the players as one
 * voice. Each part is a SynthVoice on its own synth; `chain` is the
 * shared delay or reverb it plays into, if any.
 */
export class SplitVoice {
  constructor(parts, opts) {
    this.parts = parts;
    this.id = opts.id;
    this.store = opts.store;
    this.noteName = opts.noteName;
    this.frequency = opts.frequency;
    this.velocity = opts.velocity ?? 127;
    this.isSynthetic = !!opts.isSynthetic;
    this.part = opts.part || 'chord';
    this.playGroup = opts.playGroup || '';
    this.chordSize = opts.chordSize || 1;
    this.glide = opts.glide || null;
    this.env = opts.env;
    this.onEnded = opts.onEnded || (() => {});
    // (aftertouch reaches each part on its own synth)
    this.synthId = parts[0].voice.synthId;
    this.host = { setNotePressure: (_, value) => this._each(v => v.host.setNotePressure(v, value)) };
    let left = parts.length;
    for (const part of parts) {
      part.chain?.users.add(this);
      part.voice.onEnded = () => {
        part.chain?.leave(this);
        if (--left === 0) this.onEnded(this);
      };
    }
  }

  _each(fn) {
    return this.parts.map(p => fn(p.voice));
  }

  get released() { return this.parts.every(p => p.voice.released); }
  get _released() { return this.released; }
  get _hardStopped() { return this.parts.every(p => p.voice._hardStopped); }
  get startTime() { return this.parts[0].voice.startTime; }
  get releaseAt() { return Math.min(...this._each(v => v.releaseAt)); }
  get endTime() {
    const ends = this._each(v => v.endTime);
    return ends.some(e => e === undefined) ? undefined : Math.max(...ends);
  }

  // Each part's synth is its own worklet node, so their starts can land a
  // block apart; a start that lands late catches its oscillators up
  // (Voice::catch_up in dsp/src/synth/voice.rs), keeping the parts in phase
  start(destination, when) { this._each(v => v.start(destination, when)); }
  glideTo(frequency, when, time = 0) {
    this.frequency = frequency;
    this._each(v => v.glideTo(frequency, when, time));
  }
  refresh() {
    for (const part of this.parts) part.chain?.refresh();
  }
  release(when, opts) {
    when = Math.max(when, this.startTime ?? when);
    this._each(v => v.release(when, opts));
    return this.endTime;
  }
  bookEarlierRelease(when) {
    const undos = this._each(v => v.bookEarlierRelease(when)).filter(Boolean);
    return undos.length ? () => undos.forEach(undo => undo()) : undefined;
  }
  stop(when) { this._each(v => v.stop(when)); }
  cancel() { this._each(v => v.cancel()); }
}
