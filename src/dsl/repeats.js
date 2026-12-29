/**
 * Lists, and lines that repeat:
 *
 *   list kit = kick snare hat
 *
 *   for each drum in kit numbered spot from c2
 *     note spot
 *       sample drum
 *         file drum.wav
 *
 *   repeat 4 as n from 1 by 4      n is 1, 5, 9 and 13
 *     n c2 accent
 *
 * The lines under one are written out once for each word of the list, or
 * each number, before the parser reads anything (src/dsl/modules.js). The
 * word it gives stands for that word or number wherever it is a word by
 * itself, or a part of one joined with - _ or . (drum-beat, drum.wav).
 */
import { COMPONENT_SCHEMAS, TRIGGER_SCHEMAS } from './schemas.js';
import { isPatternWord } from './pattern-lines.js';
import { noteNameToMidi } from '../engine/voicing.js';

export const MAX_REPEATS = 128;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PITCH = /^[a-g]#?-?\d$/;
const NOTES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const COUNTING = String.raw`\s+(\S+)(?:\s+from\s+(\S+))?(?:\s+by\s+(\S+))?`;
const REPEAT = new RegExp(String.raw`^repeat\s+(\S+)(?:\s+times?)?(?:\s+as${COUNTING})?$`);
const FOR_EACH = new RegExp(String.raw`^for\s+each\s+(\S+)\s+in\s+(.+?)(?:\s+numbered${COUNTING})?$`);

const HELP = {
  repeat: 'Say how many times, and a word for the number if the lines need it, e.g. "repeat 4 as n" or "repeat 4 as n from 1 by 4".',
  for: 'Write a word, and the list it comes from, e.g. "for each drum in kit" or "for each drum in kit numbered n".',
};

let language = null;
/** Whether a word already means something, so can't stand for another */
function isTaken(word) {
  language ??= new Set([
    ...[COMPONENT_SCHEMAS, TRIGGER_SCHEMAS].flatMap(all => [...Object.keys(all), ...Object.values(all).flatMap(s => Object.keys(s.attributes ?? {}))]),
    ...('accent as at beat beats bar bars by chord device each for from in input late length list locked loop module modulation name note '
      + 'numbered octave octaves over pattern phrase repeat rest scene semitone semitones setting slide song steps time times track '
      + 'triplet use variable velocity').split(' '),
  ]);
  return language.has(word) || isPatternWord(word);
}

/** Whether a line repeats those under it (an envelope's `repeat on` doesn't) */
export const isRepeat = (text) => /^for(?:\s|$)/.test(text) || (/^repeat\s+\S/.test(text) && !/^repeat\s+(?:on|off)$/.test(text));

/** Read `list kit = kick snare hat`: { name, values } or { error } */
export function readList(text) {
  const m = /^list\s+(\S+)\s*=\s*(.+)$/.exec(text);
  if (!m || !NAME.test(m[1])) return { error: 'Write a list as its name and its words, e.g. "list kit = kick snare hat".' };
  const values = m[2].split(/[\s,]+/).filter(Boolean);
  if (values.length > MAX_REPEATS) return { error: `Keep a list to ${MAX_REPEATS} words.` };
  return { name: m[1], values };
}

// The numbers, or notes a semitone apart, that `from` and `by` count
function counted(times, from = '1', by = '1') {
  const step = Number(by);
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(by) || !step) return null;
  if (PITCH.test(from)) {
    const midi = Array.from({ length: times }, (_, i) => noteNameToMidi(from) + i * step);
    return midi.every(n => Number.isInteger(n) && n >= 0 && n <= 127) ? midi.map(n => NOTES[n % 12] + (Math.floor(n / 12) - 1)) : null;
  }
  if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(from)) return null;
  return Array.from({ length: times }, (_, i) => String(Math.round((Number(from) + i * step) * 1e6) / 1e6));
}

/**
 * Read a line that repeats: { times: [Map of word -> what it stands for] },
 * one for each time, or { error }. `find(name)` gives a list's words.
 */
export function readRepeat(text, find) {
  const word = text.startsWith('for') ? 'for' : 'repeat';
  const m = (word === 'for' ? FOR_EACH : REPEAT).exec(text);
  if (!m) return { error: HELP[word] };
  let values = null;
  if (word === 'for') {
    const words = m[2].split(/[\s,]+/).filter(Boolean);
    values = words.length === 1 ? find(words[0]) : words;
    if (!values) return { error: `No list named "${words[0]}". Write it at the left margin, e.g. "list ${words[0]} = kick snare hat".` };
  }
  const count = values ? values.length : Number(m[1]);
  if (!(Number.isInteger(count) && count >= 1 && count <= MAX_REPEATS)) return { error: `Repeat from 1 to ${MAX_REPEATS} times. ${HELP[word]}` };
  const [counter, from, by] = values ? m.slice(3) : m.slice(2);
  const names = [values && m[1], counter].filter(Boolean);
  for (const name of names) {
    if (!NAME.test(name)) return { error: `"${name}" can't stand for something else: use a word, e.g. "${name === m[1] ? 'drum' : 'n'}".` };
    if (isTaken(name)) return { error: `"${name}" already means something here. Use another word, e.g. "${values && name === m[1] ? 'drum' : 'n'}".` };
  }
  if (names[0] && names[0] === names[1]) return { error: 'Use two different words, one for the list and one for the number.' };
  const numbers = counter ? counted(count, from, by) : null;
  if (counter && !numbers) return { error: 'Count from a number or a note, and by a number, e.g. "from 1 by 4" or "from c2".' };
  return {
    times: Array.from({ length: count }, (_, i) => new Map([
      ...(values ? [[m[1], values[i]]] : []),
      ...(counter ? [[counter, numbers[i]]] : []),
    ])),
  };
}

/** A line with its words standing for this time's */
export function saidWith(text, words) {
  if (!words.size) return text;
  return text.replace(new RegExp(`(?<![A-Za-z0-9#])(?:${[...words.keys()].join('|')})(?![A-Za-z0-9#])`, 'g'), word => words.get(word));
}
