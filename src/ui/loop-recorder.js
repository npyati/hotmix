import { CHORD_DEFINITIONS } from '../dsl/chords.js';
import { playedNote } from '../editor/loop-edits.js';
import { unswung } from '../dsl/timing.js';

// Recording in time. Notes are timed on the audio clock against the loop's
// first downbeat; each pass round the loop is written as one edit.

// Where a note played at `on` and let go at `off` falls in the loop: the
// nearest step, how far off it (-0.5 to 0.5 of a step), and its length. All
// on the plain grid: a swung part swings it again as it plays.
export function placeNote(on, off, { origin, seconds, length, swing = null }) {
  const [from, to] = [on, off].map(time => unswung((time - origin) / seconds, swing));
  const within = (from % length + length) % length;
  let step = Math.round(within);
  const late = within - step;
  if (step >= length) step -= length;
  return { step, late, duration: to - from };
}

const named = CHORD_DEFINITIONS.map(c => ({ name: c.name, key: c.semitones.join(' ') }));

// Notes pressed together (within 35 ms) that spell a named chord are written
// as one chord on the lowest note. Anything else stays one line per note.
export function chordOf(notes) {
  if (notes.length < 2 || notes.some(n => n.chord)) return null;
  const sorted = [...notes].sort((a, b) => a.midi - b.midi);
  const key = [...new Set(sorted.map(n => n.midi - sorted[0].midi))].join(' ');
  const match = named.find(c => c.key === key);
  return match ? { root: sorted[0], name: match.name } : null;
}

export function linesFor(notes, timing, window = 0.035) {
  const lines = [];
  const sorted = [...notes].sort((a, b) => a.on - b.on);
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].on - sorted[i].on <= window) j++;
    const group = sorted.slice(i, j);
    const chord = chordOf(group);
    const write = (note, chordName = note.chord, extra = {}) => {
      const placed = placeNote(note.on, note.off, timing);
      lines.push(playedNote({
        pitch: note.pitch, chord: chordName, ...placed, velocity: note.velocity, ...extra,
      }));
    };
    if (chord) {
      const off = Math.max(...group.map(n => n.off));
      const velocity = Math.max(...group.map(n => n.velocity ?? 0)) || null;
      write({ ...chord.root, off }, chord.name, { velocity });
    } else {
      for (const note of group) write(note);
    }
    i = j;
  }
  return lines;
}

// Holds the notes of a take until they're written. A note still held when a
// pass is written waits and goes with the next pass.
export function createTake({ origin, seconds, length, swing = null }) {
  const held = new Map();
  let done = [];
  return {
    origin, seconds, length,
    get period() { return seconds * length; },
    // Notes a little before the first downbeat belong to it.
    accepts: time => time >= origin - seconds / 2,
    press(id, note) { held.set(id, note); },
    release(id, time) {
      const note = held.get(id);
      if (!note) return;
      held.delete(id);
      done.push({ ...note, off: Math.max(time, note.on + 0.01) });
    },
    // Everything finished so far, as lines; with `all`, held notes end now.
    take(time, all = false) {
      if (all) for (const id of [...held.keys()]) this.release(id, time);
      const lines = linesFor(done, { origin, seconds, length, swing });
      done = [];
      return lines;
    },
  };
}
