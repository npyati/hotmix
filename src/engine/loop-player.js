import { midiToFrequency, midiToNoteName } from './engine.js';
import { resolveChord, voiceChord } from './voicing.js';
import { outputOf } from '../dsl/output.js';
import { sameGroup } from '../dsl/loop.js';
import { eventsAt, followsOf, heldLock, roll } from '../dsl/pattern-turns.js';
import { readingOf } from '../dsl/follow.js';
import { snapToKey } from '../dsl/scales.js';
import { swingOf, swung, unswung } from '../dsl/timing.js';

// The score supplies the harmony: a bare pitch is one note, a named chord
// is spaced by master's voicing (and voice leading, chord to chord along
// the track). The written octave stays: leading is pulled back toward it.
// Keyboard modifiers, arpeggios and automatic bass belong to live playing.
function pitches(event, table, shape = null, previous = null) {
  if (event.midi == null) return [];
  let { intervals } = resolveChord(event.chord, table);
  // (a note that follows a wave in a key: its whole chord stays in it)
  if (event.inKey) intervals = [...new Set(intervals.map(n => snapToKey(event.midi + n, event.inKey) - event.midi))];
  if (!shape || intervals.length < 2) return intervals.map(n => event.midi + n);
  const written = intervals.reduce((sum, n) => sum + event.midi + n, 0) / intervals.length;
  return voiceChord(event.midi, intervals, {
    voicing: shape.voicing,
    leading: shape.leading,
    previous,
    register: shape.leading ? written : null,
  });
}

// Master's chord spacing, read when a cycle is compiled
function shapeOf(engine) {
  const master = attr => engine.store.getTriggerAttribute('master', attr);
  return { voicing: master('voicing') || 'close', leading: master('leading') === 'on' };
}

// With voice leading, each chord follows the one before it; a loop's first
// chord follows its last, so every repeat sounds the same
function voiced(events, table, shape) {
  const run = (previous) => events.map(event => {
    const notes = pitches(event, table, shape, previous);
    if (notes.length > 1) previous = notes;
    return notes;
  });
  if (!shape.leading) return run(null);
  const first = run(null);
  return run(first.findLast(notes => notes.length > 1) ?? null);
}

function velocityOf(loop) {
  return Math.round((loop.volume ?? 100) * 127 / 100);
}

// Where a written note actually sounds. "quantize" pulls the offset and any
// fractional length toward the grid: 0 plays the text as written, 100 on
// the grid. The text keeps every offset, so the dial can be turned back.
export function timing(event, quantize = 0, length = Infinity) {
  const pull = 1 - quantize / 100;
  const whole = Math.max(1, Math.round(event.duration));
  let start = event.start + (event.late ?? 0) * pull;
  // A note played just before the downbeat belongs to the end of the loop.
  if (start < 0) start += length;
  if (start >= length) start -= length;
  return { start, duration: event.duration + (whole - event.duration) * (1 - pull) };
}

export function noteVelocity(event, loop) {
  const level = velocityOf(loop);
  if (!level || event.velocity == null) return level;
  return Math.max(1, Math.round(event.velocity * level / 127));
}

/** A part's notes, or one repeat's of them, as attacks in time order */
function attacksOf(loop, events, table, shape) {
  // Resolve ties before submitting any releases to Web Audio. Only adjacent
  // children of the same parent share tones. Repeated top-level notes attack.
  const attacks = [];
  let previous;
  let held = new Map();
  const chords = voiced(events, table, shape);
  for (const [index, event] of events.entries()) {
    const tied = sameGroup(event, previous);
    const current = new Map();
    const notes = [];
    const { start, duration } = timing(event, loop.quantize, loop.length);
    for (const midi of chords[index]) {
      const old = tied && held.get(midi);
      const tone = old && old.end === start ? old : { midi };
      if (tone !== old) notes.push(tone);
      tone.end = start + duration;
      current.set(midi, tone);
    }
    // Ties keep their original level; new attacks balance against the
    // whole voicing, notes already held included, as the keyboard does.
    const attack = { start, root: event.midi, notes, velocity: noteVelocity(event, loop), chordSize: chords[index].length };
    // A pattern step (src/dsl/pattern.js): how often it plays, its own
    // values, and a slide into the next step
    if (event.chance != null) attack.chance = event.chance / 100;
    const lock = heldLock(event);
    if (lock) attack.lock = lock;
    if (event.layer) attack.layer = event.layer;
    if (event.swing) attack.swing = event.swing;
    if (event.slide) attack.slide = (event.glide ?? 60) / 1000;
    attacks.push(attack);
    held = current;
    previous = event;
  }
  // Rendering walks attacks in time order; notes placed with "at" or
  // nudged by "late" can be written out of order.
  return attacks.sort((a, b) => a.start - b.start);
}

function compileCycle(loop, tempo, origin, table, patch, shape = { voicing: 'close', leading: false }, store = null) {
  const seconds = 240 / tempo * loop.step;
  const period = seconds * loop.length;
  if (!(period > 0) || !Number.isFinite(period)) throw new RangeError('Invalid loop duration');
  const attacks = attacksOf(loop, loop.events, table, shape);
  slides(attacks, attacks, loop.length);
  // The waves its notes follow, and the key they stay in
  const follows = followsOf(loop);
  const reading = follows.length && store ? readingOf(store, follows) : undefined;
  // Ignore changes to comments, source line numbers and other editor metadata.
  const velocity = velocityOf(loop);
  const swing = swingOf(loop);
  const key = JSON.stringify([tempo, loop.step, loop.length, velocity, loop.instrument, loop.into, loop.sends?.map(s => [s.name, s.amount]), shape, attacks, swing, loop.seed,
    loop.turns?.map(t => [t.turn.key(), t.nth, t.of(), t.cursor, t.scale]), reading]);
  const seed = loop.seed == null ? Math.floor(Math.random() * 4294967296)
    : seedFor(loop.seed, `${loop.name}.${loop.phraseName ?? ''}`);
  const repeat = loop.turns?.length ? repeats(loop, seed, table, shape, { reading, tempo }) : null;
  // Whether a step can sound after its repeat has ended
  const over = !!swing || !!repeat || attacks.some(a => a.swing);
  return { loop, tempo, origin, from: START, seconds, period, attacks, velocity, patch, key, seed, swing, repeat, over };
}

// How far into the music a plan begins, for the waves its notes follow
const START = { bars: 0, seconds: 0 };
const into = (plan, at) => {
  const seconds = Math.max(0, at - plan.origin);
  return { bars: plan.from.bars + seconds * plan.tempo / 240, seconds: plan.from.seconds + seconds };
};

/** A written seed, made different for each track so they don't roll alike */
function seedFor(seed, name) {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * When a position in a cycle sounds, in steps from the plan's origin. A
 * track's swing counts from that origin, not from each repeat, so a part
 * of an odd length still swings on the beat; a pattern's own counts from
 * where the pattern starts.
 */
function soundsAt(plan, cycle, at, own) {
  const start = cycle * plan.loop.length;
  return own ? start + own.from + swung(at - own.from, own) : swung(start + at, plan.swing);
}

/**
 * For a part whose patterns differ from one repeat to the next: each
 * repeat's own notes, worked out as it comes up. `repeat(n, from)` returns
 * { attacks, loop }, the loop holding that repeat's events for the strip.
 * `from` is how far into the music the first repeat began.
 */
function repeats(loop, seed, table, shape, waves) {
  const known = new Map();
  let began = null;
  return (n, from) => {
    if (began?.bars !== from.bars || began.seconds !== from.seconds) known.clear();
    began = from;
    let it = known.get(n);
    if (it) return it;
    const eventsOf = (n) => eventsAt(loop, n, seed, { ...waves, from });
    const notes = (n) => attacksOf(loop, eventsOf(n), table, shape);
    const events = eventsOf(n);
    const attacks = attacksOf(loop, events, table, shape);
    slides(attacks, notes(n + 1), loop.length);
    // The last repeat's last step may slide into the first of this one
    if (n > 0) slides(notes(n - 1), attacks, loop.length);
    if (known.size > 8) known.delete(known.keys().next().value);
    known.set(n, it = { attacks, loop: { ...loop, events } });
    return it;
  };
}

// The first attack from `from` on in the same layer as this one
const nextIn = (attacks, { layer }, from = 0) => attacks.find((a, i) => i >= from && a.layer === layer);

// Whether an attack slides into `next`, which starts at step `at`. A chord
// of another size starts afresh.
const slidesInto = (attack, next, at) => !!attack.slide && !!next && next !== attack
  && attack.notes.length > 0 && next.notes.length === attack.notes.length && at > attack.start;

/**
 * A step that slides (a 303's slide) holds its notes into the next step,
 * and they glide to its pitches there instead of that step starting
 * again. Tones pair up in order. A slide into a slide keeps going, for as
 * long as the steps do, and the last step slides into the first of the
 * next repeat (`after`). When every step slides, there is no end to hold
 * out for: the first step starts again on each repeat.
 *
 * Marks each step slid into with `slidFrom`, the index of the step before.
 */
function slides(attacks, after, length) {
  // Where each attack slides within its own repeat
  const linksOf = (list) => list.map((attack, i) => {
    const next = nextIn(list, attack, i + 1);
    return next && slidesInto(attack, next, next.start) ? next : null;
  });
  const within = linksOf(attacks);
  const beyond = after === attacks ? within : linksOf(after);
  // The steps attack `i` slides through, one after another
  const run = (list, links, i) => {
    const steps = [];
    for (let next = links[i]; next; next = links[list.indexOf(next)]) steps.push(next);
    return steps;
  };
  const runs = attacks.map((attack, i) => {
    const steps = run(attacks, within, i).map(step => ({ step, at: step.start }));
    const last = steps.at(-1)?.step ?? attack;
    if (nextIn(attacks, last, attacks.indexOf(last) + 1)) return steps;
    const first = nextIn(after, last);
    if (!first || !slidesInto(last, first, first.start + length)) return steps;
    const more = [first, ...run(after, beyond, after.indexOf(first))];
    // (the next repeat slides to its own end: nowhere to stop)
    const end = more.at(-1);
    if (end.slide && !nextIn(after, end, after.indexOf(end) + 1)) return steps;
    first.slidInto = 'repeat';
    first.slidFrom = attacks.indexOf(last);
    return [...steps, ...more.map(step => ({ step, at: step.start + length }))];
  });
  within.forEach((next, i) => {
    if (next) Object.assign(next, { slidInto: 'always', slidFrom: i });
  });
  // Every length first: a run reads the lengths as written
  const held = attacks.map((attack, i) => attack.notes.map((tone, k) => ({
    end: Math.max(tone.end, ...runs[i].map(({ step, at }) => at + step.notes[k].end - step.start)),
    glides: runs[i].map(({ step, at }, n) => ({ at, midi: step.notes[k].midi, time: (n ? runs[i][n - 1].step : attack).slide })),
  })));
  attacks.forEach((attack, i) => {
    if (runs[i].length) attack.notes.forEach((tone, k) => Object.assign(tone, held[i][k]));
  });
}

/**
 * Whether a step sounds on this repeat: a slide reached it, or its chance
 * came up. A step whose slider stayed silent starts by itself.
 */
function sounds(plan, cycle, index) {
  const attack = attacksIn(plan, cycle)[index];
  return slidTo(plan, cycle, attack)
    || attack.chance == null || roll(plan.seed ?? 0, cycle, index) < attack.chance;
}

/** Whether the step before is already sounding this one */
function slidTo(plan, cycle, attack) {
  if (!attack.slidInto) return false;
  const from = attack.slidInto === 'repeat' ? cycle - 1 : cycle;
  return from >= 0 && sounds(plan, from, attack.slidFrom);
}

const attacksIn = (plan, cycle) => (plan.repeat ? plan.repeat(cycle, plan.from).attacks : plan.attacks);

// The phrase owns its notes. The enclosing track owns its sound, level and
// step size. Compile each distinct phrase once, regardless of song length.
function compile(track, tempo, origin, engine, arranged) {
  // (its into and send lines go with every note: CL-60)
  const patch = engine.instrumentFor(track.instrument, track);
  const shape = shapeOf(engine);
  // Where the notes go: the synth, a MIDI device, or both (CL-63)
  const output = outputOf(track, engine.store);
  if (!track.phrases) return withOutput(compileCycle(track, tempo, origin, engine.chordTable, patch, shape, engine.store), output);
  const phrases = new Map();
  for (const { name, length, events, turns } of track.phrases) {
    if (!length) continue;
    const loop = { ...track, phraseName: name, length, events, turns };
    const cycle = withOutput(compileCycle(loop, tempo, origin, engine.chordTable, patch, shape, engine.store), output);
    if (!arranged) return cycle;
    phrases.set(name, cycle);
  }
  const key = JSON.stringify([...phrases.keys()].sort().map(name => [name, phrases.get(name).key]));
  return { tempo, origin, from: START, phrases, key };
}

// A change of output is a change of plan, like a change of notes
function withOutput(cycle, output) {
  if (!output) return cycle;
  cycle.output = output;
  cycle.key += JSON.stringify(output);
  return cycle;
}

// A named phrase starts on its entrance. A queued edit within that span
// picks up on the previous version's next wrap. Plain tracks have one clock
// from the beginning of the song and continue counting through gaps.
function cycleFor(plan, span) {
  if (!plan.phrases) return plan;
  const cycle = span && plan.phrases.get(span.phrase);
  if (!cycle) return undefined;
  const origin = Math.max(plan.origin, span.start);
  return { ...cycle, origin, from: into(plan, origin) };
}

// Adjacent bars can differ by a few ulps when calculated from different
// subdivisions (e.g. three pulse steps versus a bar of sixteenths).
const EPSILON = 1e-9;

function cycleAt(plan, now) {
  return Math.floor((now - plan.origin + EPSILON) / plan.period);
}

export class LoopPlayer {
  constructor(engine) {
    this.engine = engine;
    this.clock = engine.audioContext;
    this.transport = engine.transport;
    this._current = null;
    this._next = null;
    this._wake = null;
    this._voices = new Set();
    this._preview = new Set();
    this._muted = false;
  }

  get running() { return this._current !== null; }

  get pending() {
    const now = this.clock.currentTime;
    this._advance(now);
    return this._next !== null || this._current?.origin > now + EPSILON;
  }

  // The transport runs ahead of the sound. UI and edits follow the audible
  // cycle, even when several short cycles already fit inside lookahead.
  _advance(now) {
    if (this._next && now + EPSILON >= this._next.origin) {
      // A stalled tab can miss the entire lookahead window. Retire old
      // sustains even if the first attacks of the new plan were skipped.
      if (this._until <= this._next.origin + EPSILON) this._trimSustains();
      this._current = this._next;
      this._current.undoReleases = null;
      this._next = null;
    }
  }

  // A coordinated downbeat can interrupt a long note. Keep the existing
  // oscillators alive if the tempo change is withdrawn during lookahead.
  _trimSustains() {
    const at = this._next.origin;
    for (const id of this._voices) {
      const voice = this.engine.voices.get(id);
      if (voice && voice.startTime < at - EPSILON && voice.releaseAt > at + EPSILON) {
        const undo = voice.bookEarlierRelease(at);
        if (undo) (this._next.undoReleases ??= []).push(undo);
      }
    }
  }

  _nextSpan(now) {
    while (this._spans[this._spanIndex]?.end <= now + EPSILON) this._spanIndex++;
    return this._spans[this._spanIndex];
  }

  position(now = this.clock.currentTime) {
    if (!this.running) return null;
    this._advance(now);
    const span = this._current.phrases && this._nextSpan(now);
    const cycle = cycleFor(this._current, span);
    if (!cycle) return null;
    const { tempo, origin, seconds } = cycle;
    let { loop } = cycle;
    if (origin > now + EPSILON) return null;
    // (on the plain grid, as the strip draws it)
    const elapsed = unswung(Math.max(0, now - origin) / seconds, cycle.swing);
    const nearest = Math.round(elapsed);
    const at = Math.abs(elapsed - nearest) < 1e-8 ? nearest : elapsed;
    const step = at % loop.length;
    if (cycle.repeat) loop = cycle.repeat(Math.floor(at / loop.length), cycle.from).loop;
    // The latest note to have started; with "at", text order isn't time order.
    let event;
    for (const e of loop.events) if (e.start <= step && !(event && event.start > e.start)) event = e;
    return { loop, step, event, tempo };
  }

  // `into` is how far into the music `origin` is, when others began before
  start(loop, tempo = 100, origin = this.clock.currentTime, spans = null, from = null, into = START) {
    this.stop();
    if (!loop?.length && !(spans && loop?.phrases)) return;
    this.engine._resumeIfNeeded(); // The first event may be a rest.
    this._spans = spans;
    this._spanIndex = 0;
    // Started partway in (a jump to a song row): nothing before `from`
    this._floor = from;
    this._current = { ...compile(loop, tempo, origin, this.engine, spans), from: into };
    this._fill(from ?? origin);
  }

  /** How far into the music `at` is: { bars, seconds } since playing began */
  into(at) { return this.running ? into(this._current, at) : START; }

  nextWrap(now = this.clock.currentTime) {
    this._advance(now);
    const span = this._current.phrases && this._nextSpan(now);
    if (span && span.start > now + EPSILON) return span.start;
    const cycle = cycleFor(this._current, span);
    if (!cycle) return span?.end ?? now;
    const wrap = cycle.origin + (cycleAt(cycle, now) + 1) * cycle.period;
    return Math.min(wrap, span?.end ?? Infinity);
  }

  // Replace the pending cycle, or cancel it by queuing the current score again.
  // A shared tempo change can override the natural end of this track.
  queue(loop, tempo, { at, now = this.clock.currentTime } = {}) {
    if (!this.running) return;
    if (loop && !loop.length && !(this._spans && loop.phrases)) return this.stop();
    this._advance(now);
    const boundary = at ?? this.nextWrap(now);
    const plan = this._current;
    const previous = this._next;
    const edit = loop && compile(loop, tempo ?? plan.tempo, boundary, this.engine, this._spans);
    // (the waves its notes follow carry on through an edit)
    if (edit) edit.from = into(plan, boundary);
    if (!edit || edit.key === plan.key) {
      if (edit) this._current = { ...edit, origin: plan.origin, from: plan.from };
      if (!previous) return;
      this._next = null;
    } else {
      if (boundary === previous?.origin) {
        if (edit.key === previous.key) {
          this._next = { ...edit, undoReleases: previous.undoReleases };
          return;
        }
        edit.undoReleases = previous.undoReleases;
      }
      this._next = edit;
    }

    // Edits in the last few milliseconds can replace already booked attacks.
    // Rewind from the earlier boundary if a tempo change moves the switch.
    const from = Math.min(previous?.origin ?? Infinity, this._next?.origin ?? Infinity);
    this._silence(this._voices, from);
    this.transport.cancel(this._wake);
    if (previous?.origin !== this._next?.origin) {
      for (const undo of previous?.undoReleases ?? []) undo();
    }
    this._fill(Math.max(now - 0.003, Math.min(this._until, from)));
  }

  setMuted(muted) {
    if (this._muted === muted) return;
    this._muted = muted;
    if (!this.running) return;
    if (muted) {
      this.transport.cancel(this._wake);
      this._wake = null;
      this._silence(this._voices);
      if (this._next) this._next.undoReleases = null;
    } else {
      // Rejoin at the current step, including the remainder of held notes.
      this._fill(this.clock.currentTime, true);
    }
  }

  stop({ letRing = false } = {}) {
    if (this._wake) this.transport.cancel(this._wake);
    this._wake = this._current = this._next = null;
    this._spans = null;
    this._floor = null;
    if (letRing) this._voices.clear();
    else this._silence(this._voices);
    this.stopAudition();
  }

  audition(loop, event, tempo = 100) {
    if (this.running) return;
    this.stopAudition();
    if (event?.midi == null) return;
    const when = this.clock.currentTime;
    const duration = Math.min(0.6, event.duration * loop.step * 240 / tempo);
    const patch = this.engine.instrumentFor(loop.instrument, loop);
    const output = outputOf(loop, this.engine.store);
    const notes = pitches(event, this.engine.chordTable, shapeOf(this.engine));
    for (const midi of notes) {
      this._sound(this._preview, event.midi, midi, when, when + duration, noteVelocity(event, loop), patch, output, { chordSize: notes.length, named: !!loop.instrument });
    }
  }

  stopAudition() { this._silence(this._preview); }

  _silence(ids, from = -Infinity) {
    this.engine.midiOut?.cut(ids, from);
    const now = this.clock.currentTime;
    for (const id of ids) {
      const voice = this.engine.voices.get(id);
      if (voice && voice.startTime < from - EPSILON) continue;
      if (voice) {
        voice.stop(now);
        // Like voice stealing in AudioEngine, free the slot immediately.
        // Otherwise replacing pending notes can exhaust polyphony before
        // Web Audio delivers their onended callbacks and steal a live key.
        this.engine.voices.delete(id);
      }
      ids.delete(id);
    }
  }

  _sound(ids, root, midi, when, end, velocity, patch, output = null, { lock = null, glides = null, chordSize = 1, named = false } = {}) {
    if (!velocity) return;
    // `output midi`: the note goes to the device; without synth, only there
    if (output?.midi) this.engine.midiOut?.note(ids, output, midi, velocity, when, end);
    if (output && !output.synth) return;
    const name = midiToNoteName(root);
    // A track that names no instrument plays a note as the keyboard does:
    // with the instrument that note's own section names, if it does
    if (!named) {
      const own = this.engine.noteInstrument(name);
      if (own) patch = { ...this.engine.instrumentFor(own), routing: patch?.routing ?? null };
    }
    for (const playGroup of this.engine._playGroups(name, null, patch)) {
      const id = this.engine.voiceOn(name, midiToFrequency(midi), {
        when, velocity, patch, playGroup, chordSize, isSynthetic: (midi - root) % 12 !== 0, lock,
      });
      // A slide: the same note glides to the next step's pitch
      for (const glide of glides ?? []) {
        this.engine.voices.get(id)?.glideTo(midiToFrequency(glide.midi), glide.when, glide.time);
      }
      this.engine.voiceOff(id, { when: end });
      ids.add(id);
    }
  }

  // Book each half-open window exactly once. One transport callback keeps
  // the window moving without allocating a queue for the whole composition.
  _fill(from, restore = false) {
    if (this._muted) return;
    const now = this.clock.currentTime;
    this._advance(now);
    for (const id of this._voices) {
      if (!this.engine.voices.has(id)) this._voices.delete(id);
    }
    const scheduled = this._until;
    this._until = now + this.transport.lookahead;
    // Advance with the audible clock, so late edits can still replace
    // attacks already scheduled in the lookahead window.
    const spans = this._spans;
    if (spans) {
      const span = this._nextSpan(now);
      if (!span) {
        this._wake = null;
        return;
      }
      // If a stalled tab missed the entrance, recover only the notes
      // still ringing there. An entrance already booked must never repeat.
      if (from == null && span.start >= scheduled - EPSILON && span.start < now) {
        from = now;
        restore = true;
      }
    }
    from ??= Math.max(scheduled, now - 0.003);
    if (this._floor != null) from = Math.max(from, this._floor);
    const boundary = this._next?.origin ?? Infinity;
    this._render(this._current, from, Math.min(boundary, this._until), restore);
    if (boundary < this._until - EPSILON) {
      if (from <= boundary + EPSILON) this._trimSustains();
      this._render(this._next, Math.max(from, boundary), this._until);
    }
    if (spans && this._until >= spans.at(-1).end - EPSILON) {
      this._wake = null;
      return;
    }
    const next = spans ? Math.max(this._until, spans[this._spanIndex].start) : this._until;
    const wake = this.transport.schedule(next, () => {
      if (this._wake === wake) this._fill();
    });
    this._wake = wake;
  }

  _render(plan, from, until, restore = false) {
    if (!this._spans) return this._renderNotes(plan, from, until, restore);
    // A part entering halfway through a note plays just its remainder.
    // Cap each release at the exit, even if that exit is many bars away.
    for (let i = this._spanIndex; i < this._spans.length; i++) {
      const span = this._spans[i];
      const { start, end } = span;
      if (start >= until - EPSILON) break;
      if (end <= from + EPSILON) continue;
      const cycle = cycleFor(plan, span);
      if (cycle) this._renderNotes(cycle, Math.max(from, start), Math.min(until, end), restore || start >= from - EPSILON, end);
    }
  }

  _renderNotes(plan, from, until, restore, exit = Infinity) {
    const { origin, seconds, period, patch, output } = plan;
    const time = (cycle, at, own) => origin + soundsAt(plan, cycle, at, own) * seconds;
    // Jump over a stalled tab's missed cycles. Derive every timestamp from
    // the same origin so neither stalls nor rounding can shift the grid.
    // A swung last step can sound just after its cycle's end: look back one.
    const first = Math.max(0, cycleAt(plan, from));
    for (let cycle = plan.over ? Math.max(0, first - 1) : first; ; cycle++) {
      const at = origin + cycle * period;
      if (at >= until - EPSILON) return;
      const attacks = attacksIn(plan, cycle);
      for (const [index, attack] of attacks.entries()) {
        const when = time(cycle, attack.start, attack.swing);
        if ((!restore || cycle < first) && when < from - EPSILON) continue;
        // (steps that swing differently aren't in time order)
        if (when >= until - EPSILON) continue;
        // A step slid into is already sounding, as the step before it
        if (slidTo(plan, cycle, attack) || !sounds(plan, cycle, index)) continue;
        for (const { midi, end, glides } of attack.notes) {
          const release = Math.min(time(cycle, end, attack.swing), exit);
          if (release > from + EPSILON) {
            this._sound(this._voices, attack.root, midi, restore ? Math.max(when, from) : when, release, attack.velocity, patch, output, {
              lock: attack.lock ?? null,
              chordSize: attack.chordSize,
              named: !!plan.loop.instrument,
              glides: glides?.map(g => ({ ...g, when: time(cycle, g.at, attack.swing) })).filter(g => g.when < release),
            });
          }
        }
      }
    }
  }
}
