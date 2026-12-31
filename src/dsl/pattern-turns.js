/**
 * Patterns made from patterns: `play kick`, `speed 2x`, `every 4th time`.
 *
 * A pattern with such lines isn't one fixed list of notes. It is asked
 * which notes it plays each time round, counting from 0: `turn.at(n, seed)`.
 * Every line wraps the turn above it in another, so a line acts on the
 * result of the lines above it.
 *
 * A turn: { length, step, at, key, varies, most, low, high }
 *   length, step   in bars; the step is what "late by half a step" counts
 *   at(n, seed)    the notes of the nth time round, starts within [0, length)
 *   key()          its content as text, to tell whether an edit changed it
 *   varies         whether some times round differ from others
 *   sounds, moves  whether it has notes, and settings to move
 *   most           no more notes than this in one time round
 *   low, high      its lowest and highest pitch
 *   follows        the lfos its notes follow, by name (src/dsl/follow.js)
 * What it moves is among its events: { sets, start, slot }, a value held
 * from `start` for `slot` bars. Once the pattern has notes to give them to,
 * those that start meanwhile carry it (`held`), and it goes no further.
 *
 *   count          (within `every`) which of the times it applies this is
 */
import { CHORD_DEFINITIONS, semitoneChord } from './chords.js';
import { commonStep, isTriplet, stepsPerBar } from './timing.js';
import { patternEvents } from './pattern.js';
import { followed, pitchName } from './follow.js';

export const MAX_TURN_NOTES = 1024;
export const MAX_TURN_BARS = 64;

const EPSILON = 1e-9;
const whole = (x) => Math.abs(x - Math.round(x)) < 1e-6;
const tidy = (x) => Math.round(x * 1e9) / 1e9;
const chords = new Map(CHORD_DEFINITIONS.map(c => [c.name, c.semitones]));

/** The same number, from 0 to 1, for the same seed, time round and index */
export function roll(seed, cycle, index) {
  let h = (seed ^ Math.imul(cycle + 1, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Lines ask the ones above for the same few times round again and again
function remember(turn) {
  const { at } = turn;
  const known = new Map();
  turn.at = (n, seed) => {
    const id = `${n} ${seed}`;
    let events = known.get(id);
    if (!events) {
      if (known.size > 32) known.clear();
      known.set(id, events = at(n, seed));
    }
    return events;
  };
  return turn;
}

/** The notes that start in the `span` bars from `from`, however often it repeats */
function between(turn, from, span, seed) {
  const events = [];
  for (let k = Math.floor(from / turn.length + EPSILON); k * turn.length < from + span - EPSILON; k++) {
    // Nothing comes before the first time round; within `every`, the one
    // time round it changes wraps onto itself
    if (k < 0 && turn.count === undefined) continue;
    for (const e of turn.at(k, seed)) {
      const start = k * turn.length + e.start - from;
      if (e.sets) {
        // (a value held as this begins is held from its beginning)
        const [on, off] = [Math.max(0, start), Math.min(span, start + e.slot)];
        if (off - on > EPSILON) events.push({ ...e, start: tidy(on), slot: off - on });
        continue;
      }
      if (start > -EPSILON && start < span - EPSILON) events.push({ ...e, start: Math.max(0, tidy(start)) });
    }
  }
  return events;
}

function wrapped(start, length) {
  const at = tidy(((start % length) + length) % length);
  return length - at < EPSILON ? 0 : at;
}

const mapped = (turn, name, change, more = {}) => remember({
  ...turn, ...more,
  at: (n, seed) => turn.at(n, seed).map(change),
  key: () => `${turn.key()}|${name}`,
});

// A change to the notes, leaving what is moved as it is
const notes = (turn, name, change, more) => mapped(turn, name, e => (e.sets ? e : change(e)), more);

// ---------------------------------------------------------------------------
// The lines

/** A pattern's own steps */
function written(pattern) {
  let low = Infinity, high = -Infinity;
  for (const hit of pattern.hits) {
    if (hit.midi === null) continue;
    for (const n of hit.chord ? chords.get(hit.chord) ?? semitoneChord(hit.chord.split(' ')) : [0]) {
      low = Math.min(low, hit.midi + n);
      high = Math.max(high, hit.midi + n);
    }
  }
  const { step } = pattern;
  const events = () => patternEvents(pattern, 0, step)
    // (a note takes up whole steps, for playing it backwards)
    .map(e => ({ ...e, slot: Math.max(1, Math.ceil(e.duration / step - 1e-6)) * step }))
    .concat(moved(pattern));
  return {
    length: pattern.steps * step, step, low, high, varies: false, most: Math.max(1, pattern.hits.length + pattern.moves.length),
    sounds: pattern.hits.some(hit => hit.midi !== null), moves: pattern.moves.length > 0, follows: [],
    at: events,
    key: () => JSON.stringify([pattern.steps, step, events().map(({ hit, line, pattern: _, sets, ...e }) => [e, hit?.lock, sets && [sets.name ?? `${sets.component}.${sets.attribute}`, sets.text]])]),
  };
}

const settingOf = (v) => (v.kind === 'variable' ? v.name : `${v.component}.${v.attribute}`);

/** What a pattern's steps move: each value until the next of the same setting */
function moved({ moves, steps, step }) {
  const bySetting = new Map();
  for (const { index, values } of moves) {
    for (const sets of values) {
      const name = settingOf(sets);
      if (!bySetting.has(name)) bySetting.set(name, []);
      bySetting.get(name).push({ sets, start: index * step });
    }
  }
  const length = steps * step;
  return [...bySetting.values()].flatMap(list => {
    // (the last holds on into the next time round, until the first)
    const all = list[0].start > 0 ? [{ sets: list.at(-1).sets, start: 0 }, ...list] : list;
    return all.map((e, i) => ({ ...e, slot: (all[i + 1]?.start ?? length) - e.start }));
  });
}

/** Give each note the values held as it starts. Its own pattern's come first. */
const settled = (turn) => (!turn.sounds || !turn.moves ? turn : remember({
  ...turn,
  moves: false,
  at: (n, seed) => {
    const events = turn.at(n, seed);
    const sets = events.filter(e => e.sets);
    return events.filter(e => !e.sets).map(e => {
      const held = {};
      for (const s of sets) {
        if (e.start > s.start - EPSILON && e.start < s.start + s.slot - EPSILON) held[settingOf(s.sets)] = s.sets;
      }
      return Object.keys(held).length ? { ...e, held: { ...held, ...e.held } } : e;
    });
  },
}));

/** Checked values as a note's own (src/engine/locks.js), or null for none */
export function lockOf(values) {
  const lock = { variables: {}, settings: [] };
  for (const v of values) {
    if (v?.kind === 'variable') lock.variables[v.name] = v.value;
    else if (v) lock.settings.push({ component: v.component, attribute: v.attribute, value: v.value });
  }
  if (!lock.settings.length && !Object.keys(lock.variables).length) return null;
  // (named by what it sets, so steps that set the same share a sound)
  lock.key = JSON.stringify([lock.variables, lock.settings]);
  return lock;
}

/** The values a note plays with: those held as it starts, and its step's own over them */
export function heldLock(event) {
  const own = event.hit?.lock ?? null;
  if (!event.held) return own;
  const held = Object.entries(event.held)
    .filter(([name]) => !event.hit.values.some(v => settingOf(v) === name)).map(([, v]) => v.checked);
  const lock = lockOf(held);
  if (!lock || !own) return lock ?? own;
  const both = { variables: { ...lock.variables, ...own.variables }, settings: [...lock.settings, ...own.settings] };
  return { ...both, key: JSON.stringify([both.variables, both.settings]) };
}

// Whether two turns together have notes, and settings to move, and what they follow
const either = (a, b) => ({ sounds: a.sounds || b.sounds, moves: a.moves || b.moves, follows: [...new Set([...a.follows, ...b.follows])] });

/** The same pattern counted in longer or shorter times round */
function lasting(turn, length) {
  const times = length / turn.length;
  if (Math.abs(length - turn.length) < EPSILON) return turn;
  return remember({
    ...turn, length,
    at: (n, seed) => between(turn, n * length, length, seed),
    key: () => `${turn.key()}|lasting ${length}`,
    varies: turn.varies || !whole(times),
    most: turn.most * (Math.ceil(times - 1e-6) + (whole(times) ? 0 : 1)),
  });
}

/** `play`: both at once, the other one repeating at its own length */
function playing(turn, other) {
  const times = turn.length / other.length;
  return remember({
    ...turn, ...either(turn, other),
    step: Math.min(turn.step, other.step),
    at: (n, seed) => [...turn.at(n, seed), ...between(other, (turn.count ?? n) * turn.length, turn.length, seed)],
    key: () => `${turn.key()}|play(${other.key()})`,
    varies: turn.varies || other.varies || !whole(times),
    most: turn.most + other.most * (Math.ceil(times - 1e-6) + (whole(times) ? 0 : 1)),
    low: Math.min(turn.low, other.low), high: Math.max(turn.high, other.high),
  });
}

/** `then`: the other one after it */
const followedBy = (turn, other) => remember({
  ...turn, ...either(turn, other),
  length: turn.length + other.length,
  step: Math.min(turn.step, other.step),
  at: (n, seed) => [...turn.at(n, seed), ...other.at(n, seed).map(e => ({ ...e, start: tidy(e.start + turn.length) }))],
  key: () => `${turn.key()}|then(${other.key()})`,
  varies: turn.varies || other.varies,
  most: turn.most + other.most,
  low: Math.min(turn.low, other.low), high: Math.max(turn.high, other.high),
});

// The lengths a note's `follow` lines give, in another unit
const lengthened = (follow, times) => follow.map(f => (f.what === 'length' ? { ...f, low: f.low * times, high: f.high * times } : f));

const faster = (turn, times) => remember({
  ...turn,
  step: turn.step / times,
  at: (n, seed) => between(turn, n * turn.length * times, turn.length * times, seed).map(e => ({
    ...e, start: tidy(e.start / times), duration: e.duration / times, slot: e.slot / times,
    ...(e.swing && { swing: { ...e.swing, unit: e.swing.unit / times } }),
    ...(e.follow && { follow: lengthened(e.follow, 1 / times) }),
  })),
  key: () => `${turn.key()}|speed ${times}`,
  varies: turn.varies || !whole(times),
  most: turn.most * (Math.ceil(times) + (whole(times) ? 0 : 1)),
});

const later = (turn, bars) => remember({
  ...turn,
  at: (n, seed) => between(turn, n * turn.length - bars, turn.length, seed),
  key: () => `${turn.key()}|late ${bars}`,
  // (what the first time round is late with has nothing before it)
  varies: true,
});

const swinging = (turn, swing, unit, over) => notes(turn, `swing ${swing} ${unit} ${over}`,
  e => (e.swing && !over ? e : { ...e, swing: { swing, unit, from: 0 } }));

/** The lines under `every` and `sometimes`, on the times round they apply to */
function when(turn, name, applies, change) {
  // (made once here so that its limits are known)
  const changed = change({ ...turn, count: 0 });
  return remember({
    ...turn, ...either(turn, changed),
    at: (n, seed) => {
      const count = applies(turn.count ?? n, seed);
      if (count === null) return turn.at(n, seed);
      return change({ ...turn, count, at: (_, s) => turn.at(n, s) }).at(0, seed);
    },
    key: () => `${turn.key()}|${name}`,
    varies: true,
    most: Math.max(turn.most, changed.most),
    low: Math.min(turn.low, changed.low), high: Math.max(turn.high, changed.high),
  });
}

// ---------------------------------------------------------------------------
// Putting a pattern together

const NO_SWING = 'Triplets have no second step to delay: swing goes with a plain step.';

// What a line does, as text, whatever line of the document it is on
const saying = ({ line, name, full, part, under, hits, ...change }) =>
  JSON.stringify([change, part?.key(), under.map(saying)]);

// One line's change to the turn above it. Throws { line, message }.
function apply(turn, change, context) {
  const { line, word } = change;
  const fail = (message) => { throw { line, message }; };
  let next;
  if (word === 'play' || word === 'spread') next = playing(turn, partOf(change, context));
  else if (word === 'speed') next = faster(turn, change.times);
  else if (word === 'late') {
    if (Math.abs(change.steps) * turn.step >= turn.length) fail('Move it by less than the length of the pattern.');
    next = later(turn, change.steps * turn.step);
  } else if (word === 'reverse') {
    next = mapped(turn, word, e => ({ ...e, start: wrapped(turn.length - e.start - e.slot, turn.length) }));
  } else if (word === 'start') {
    const by = (change.step - 1) * turn.step;
    if (by >= turn.length - EPSILON) fail(`There are ${Math.round(turn.length / turn.step)} steps to start from here.`);
    const from = turn;
    next = remember({
      ...from,
      at: (n, seed) => from.at(n, seed).flatMap(e => {
        const start = wrapped(e.start - by, from.length);
        const over = e.sets ? start + e.slot - from.length : 0;
        // (a value held across the new beginning is held in two parts)
        return over > EPSILON ? [{ ...e, start, slot: e.slot - over }, { ...e, start: 0, slot: over }] : [{ ...e, start }];
      }),
      key: () => `${from.key()}|start ${by}`,
    });
  } else if (word === 'up') {
    const by = change.semitones;
    if (turn.low + by < 0 || turn.high + by > 127) fail('That moves a note out of range (c-1 to g9). Move it less.');
    next = notes(turn, `up ${by}`, e => ({ ...e, midi: e.midi + by, pitch: pitchName(e.midi + by) }),
      { low: turn.low + by, high: turn.high + by });
  } else if (word === 'follow') {
    const { lfo, what, by = 0 } = change;
    if (turn.low - by < 0 || turn.high + by > 127) fail('That could move a note out of range (c-1 to g9). Follow it by less.');
    const line = { lfo, what, by, low: change.low, high: change.high };
    const [follow] = what === 'length' ? lengthened([line], turn.step) : [line];
    // Read as the note plays, wherever later lines put it
    next = notes(turn, `follow ${JSON.stringify(follow)}`, e => ({ ...e, follow: [...(e.follow ?? []), follow] }),
      { varies: true, follows: [...new Set([...turn.follows, lfo])], low: turn.low - by, high: turn.high + by });
  } else if (word === 'chance') {
    next = change.chance === 100 ? turn
      : notes(turn, `chance ${change.chance}`, e => ({ ...e, chance: (e.chance ?? 100) * change.chance / 100 }));
  } else if (word === 'swing') {
    const unit = change.swingStep ?? turn.step;
    if (isTriplet(unit)) fail(NO_SWING);
    next = swinging(turn, change.swing, unit, true);
  } else {
    const under = (t) => change.under.reduce((above, c) => apply(above, c, context), t);
    if (word === 'every') {
      const { times } = change;
      next = when(turn, saying(change), n => ((n + 1) % times ? null : (n + 1) / times - 1), under);
    } else {
      const id = change.id ??= context.nextId();
      // (with no seed, as when the text is read, it doesn't apply)
      next = when(turn, saying(change),
        (n, seed) => (seed != null && roll(seed ^ id, n, 0) < change.percent / 100 ? n : null), under);
    }
  }
  if (next.most > MAX_TURN_NOTES) fail(`That could play more than ${MAX_TURN_NOTES} notes in one time round.`);
  return next;
}

// The pattern a `play` or `then` line names, or the one a `spread` line is,
// with the lines under it
function partOf(change, context) {
  if (change.part) return change.part;
  const turn = change.word === 'spread' ? context.spread(change) : context.find(change).whole.turn;
  // Each line that plays a pattern is a layer: a slide goes to the next
  // note of its own layer, whatever plays between
  const id = context.nextId();
  const layered = notes(turn, `layer ${id}`, e => ({ ...e, layer: `${id} ${e.layer ?? ''}` }));
  return change.part = change.under.reduce((above, c) => apply(above, c, context), layered);
}

function nameSeed(name) {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return h;
}

/**
 * Give every pattern its `whole`: { turn, steps, step, made }, all it plays,
 * counted in the step a track takes from it. `made` is whether it has lines
 * that play or change patterns. `named` also knows variables that choose one.
 */
export function assemblePatterns(patterns, named, error) {
  const open = [];
  const plainly = (pattern, turn) => ({ turn, steps: pattern.steps, step: pattern.step, made: false });

  function finish(pattern, line) {
    if (pattern.whole) return pattern;
    if (open.includes(pattern)) {
      const way = [...open.slice(open.indexOf(pattern)), pattern].map(p => p.name).join(' plays ');
      throw { line, message: `A pattern can't play itself: ${way}.` };
    }
    open.push(pattern);
    try {
      pattern.whole = assemble(pattern);
    } catch (problem) {
      if (!problem.message || problem instanceof Error) throw problem;
      // (said once, on its line, however many patterns play this one)
      error(problem.line, problem.message);
      pattern.whole = plainly(pattern, written(pattern));
    } finally {
      open.pop();
    }
    return pattern;
  }

  function assemble(pattern) {
    const own = written(pattern);
    if (!pattern.changes.length && !pattern.moves.length) return plainly(pattern, own);
    let ids = 0;
    const steps = [];
    const context = {
      nextId: () => nameSeed(`${pattern.name} ${ids++}`),
      spread: ({ hits, over }) => {
        steps.push(pattern.step);
        return written({ ...pattern, hits, moves: [], steps: over });
      },
      find: ({ name, line }) => {
        const found = named.get(name);
        if (!found) throw { line, message: `No pattern named "${name}". Write it at the left margin, e.g. "pattern ${name}".` };
        finish(found, line);
        steps.push(found.whole.step);
        return found;
      },
    };
    // It is as long as its own steps, if it has any or says how many, or
    // else as the longest pattern it plays, whatever speed that plays at
    const fixed = !!pattern.stepsLine;
    let turn = fixed || pattern.hits.length || pattern.moves.length ? own : null;
    if (turn) steps.push(pattern.step);
    let swung = null;
    for (const change of pattern.changes) {
      const { line, word } = change;
      if (word === 'then') {
        if (!turn) throw { line, message: `Nothing comes before this. Start with "play ${change.name}".` };
        turn = followedBy(turn, partOf(change, context));
      } else if (word === 'play' || word === 'spread') {
        const other = partOf(change, context);
        if (!turn) turn = other;
        else {
          if (!fixed && other.length > turn.length + EPSILON) turn = lasting(turn, other.length);
          turn = playing(turn, other);
        }
        if (turn.most > MAX_TURN_NOTES) throw { line, message: `That could play more than ${MAX_TURN_NOTES} notes in one time round.` };
        if (pattern.stepLine) turn = { ...turn, step: pattern.step };
      } else if (!turn) {
        throw { line, message: 'There is nothing above this to change. Write steps, "play" and a pattern, or "spread" and a note, first.' };
      } else turn = apply(turn, change, context);
      if (turn.length > MAX_TURN_BARS + EPSILON) throw { line, message: `Keep a pattern to ${MAX_TURN_BARS} bars.` };
    }
    // The step a track takes: the finest that fits its length exactly
    const fits = (step) => step && whole(turn.length / step);
    let step = pattern.stepLine && fits(pattern.step) ? pattern.step
      : [...steps].sort((a, b) => a - b).find(fits);
    step ??= [steps.reduce((a, b) => (a && b ? commonStep(a, b) : null))].find(fits) ?? Math.min(...steps);
    if (pattern.swing) {
      swung = pattern.swingStep ?? step;
      if (isTriplet(swung)) throw { line: pattern.swingLine, message: NO_SWING };
      turn = swinging(turn, pattern.swing, swung, false);
    }
    return { turn: settled(turn), step, steps: tidy(turn.length * stepsPerBar(step)), made: true };
  }

  for (const pattern of patterns.values()) finish(pattern, pattern.line);
}

/**
 * One time round as events of a loop's part: `scale` part steps to a bar,
 * from the part's step `cursor`.
 */
export function turnEvents(turn, n, seed, cursor, scale) {
  return turn.at(n, seed).map(({ slot, swing, follow, ...e }) => ({
    ...e,
    // (the line it is on now: a module's lines move after it is read)
    line: e.hit.line,
    start: tidy(cursor + e.start * scale),
    duration: tidy(e.duration * scale),
    ...(swing && { swing: { swing: swing.swing, unit: swing.unit * scale, from: cursor } }),
    ...(follow && { follow: lengthened(follow, scale) }),
  })).sort((a, b) => a.start - b.start);
}

/** The lfos a part's patterns follow, by name */
export const followsOf = (part) => [...new Set((part.turns ?? []).flatMap(t => t.turn.follows))];

/**
 * The events a part of a loop plays on its nth repeat. `waves` is what its
 * notes read as they follow an lfo: { reading, tempo, from } (follow.js)
 */
export function eventsAt(part, n, seed, waves = {}) {
  if (!part.turns?.length) return part.events;
  return [
    ...part.events.filter(e => !e.turn),
    ...part.turns.flatMap(t => turnEvents(t.turn, n * t.of() + t.nth, seed, t.cursor, t.scale)
      .map(e => followed(e, (n * part.length + e.start) * part.step, waves))),
  ].sort((a, b) => a.start - b.start);
}
