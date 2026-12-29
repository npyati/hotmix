/**
 * A kit: several sounds, one on each note from c2 up (pads 1 to 16 on most
 * controllers), written as `note` sections. Each plays as it was recorded:
 * its root is its own note, it starts at once, and a short tap lets it ring.
 */
import { midiToNoteName } from './engine/engine.js';
import { fileValue, sampleNameFor } from './engine/samples.js';

export const KIT_SIZE = 16;
const FIRST = 36; // c2

/** The next `count` notes from c2 up that `taken` doesn't have */
export function kitNotes(count, taken = () => false) {
  const notes = [];
  for (let midi = FIRST; midi < 128 && notes.length < count; midi++) {
    const name = midiToNoteName(midi);
    if (!taken(name)) notes.push(name);
  }
  return notes;
}

/**
 * The lines of a kit. `sounds`: [{ name, id, seconds }]. `alone`: nothing
 * else in the document sounds, so a note can hold its sample; otherwise each
 * sound is an instrument, which the document's oscillators don't join.
 * `chords` and `arps`: the document plays them, so the kit's notes opt out.
 */
export function kitLines(sounds, { takenName = () => false, takenNote = () => false, alone = true, chords = false, arps = false } = {}) {
  const used = new Set();
  const notes = kitNotes(Math.min(sounds.length, KIT_SIZE), takenNote);
  const lines = [];
  notes.forEach((note, i) => {
    const { name: file, id, seconds } = sounds[i];
    const name = sampleNameFor(file, n => used.has(n) || takenName(n));
    used.add(name);
    const sample = [
      `file ${fileValue(file, id)}`,
      `root ${note}`,
      'volume 70',
      'attack 0',
      `release ${Math.max(100, Math.min(10000, Math.ceil(seconds * 100) * 10))}`,
      ...(arps ? ['arp off'] : []),
    ];
    const heading = [`note ${note}`, ...(chords ? ['  chord none'] : [])];
    if (lines.length) lines.push('');
    if (alone) {
      lines.push(...heading, `  sample ${name}`, ...sample.map(l => `    ${l}`));
    } else {
      lines.push(...heading, `  instrument ${name}`, '', `instrument ${name}`, '  sample', ...sample.map(l => `    ${l}`));
    }
  });
  return { lines, notes };
}
