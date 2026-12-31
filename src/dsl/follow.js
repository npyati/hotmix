/**
 * `follow drift in pitch by 1 octave`: a pattern's notes read a slow wave as
 * they start, and its height moves their pitch, or sets their velocity or
 * length. The wave is an ordinary lfo section.
 *
 * It is read by where a note falls in the music: from its written step (swing
 * and `late` don't count), in bars since playing began, across repeats and
 * edits. So the same place always reads the same height, two parts following
 * one wave agree, and a loop only comes round to the same notes when the
 * wave does. The lfo's own `depth` isn't used: the line says how far.
 */
import { lfoShape } from '../engine/modulation.js';
import { resolveAttr, resolveNumeric } from '../engine/resolve.js';
import { currentKey, snapToKey } from './scales.js';
import { NOTE_NAMES } from './timing.js';

const FRESH = { bars: 0, seconds: 0 };
export const pitchName = (midi) => NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);

// (an lfo's `wave random` differs from another's of a different name)
const seedOf = (name) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1000, 0);

function readWave(store, name) {
  const lfo = store.getComponent?.(name);
  if (lfo?.type !== 'lfo') return null;
  const { rate, wave, phase } = lfo.attributes ?? {};
  const { sync } = rate?.value ?? {};
  return {
    wave: resolveAttr(store, wave).value || 'sine',
    phase: resolveNumeric(store, phase, null, 0) / 360,
    // One cycle in so many bars, or so many cycles a second
    ...(sync ? { bars: sync.bars } : { hz: Math.max(0, resolveNumeric(store, rate, null, 5)) }),
  };
}

/** What following needs from the document: the waves named, and master's key */
export function readingOf(store, names) {
  return {
    key: currentKey((scope, attr) => store.getTriggerAttribute(scope, attr)),
    waves: Object.fromEntries([...new Set(names)].map(name => [name, readWave(store, name)])),
  };
}

/** The wave's height, -1 to 1, so far into the music ({ bars, seconds }) */
export function heightAt(name, wave, { bars, seconds }) {
  if (!wave) return 0;
  // (a hair over, so a step on a cycle's edge falls after it, however it was added up)
  const cycles = (wave.bars ? bars / wave.bars : seconds * wave.hz) + wave.phase + 1e-9;
  return lfoShape(wave.wave, cycles, seedOf(name));
}

/**
 * An event of a part as it plays: its `follow` lines read `bars` after the
 * point `from`, which is where the part's first time round began.
 */
export function followed(event, bars, { reading, tempo = 100, from = FRESH }) {
  if (!event.follow || !reading) return event;
  const at = { bars: from.bars + bars, seconds: from.seconds + bars * 240 / tempo };
  const read = { ...event };
  let moved = 0, pitched = false;
  for (const { lfo, what, by, low, high } of event.follow) {
    const height = heightAt(lfo, reading.waves[lfo], at);
    if (what === 'pitch') {
      moved += height * by;
      pitched = true;
      continue;
    }
    const value = low + (height + 1) / 2 * (high - low);
    if (what === 'velocity') read.velocity = Math.max(1, Math.min(127, Math.round(value)));
    else read.duration = value;
  }
  if (pitched) {
    const midi = Math.max(0, Math.min(127, Math.round(event.midi + moved)));
    read.midi = snapToKey(midi, reading.key);
    if (read.midi > 127) read.midi -= 12;
    read.pitch = pitchName(read.midi);
    // (its chord's other notes stay in the key too: loop-player.js, pitches)
    if (reading.key) read.inKey = reading.key;
  }
  return read;
}
