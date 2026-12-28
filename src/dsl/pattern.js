/**
 * Patterns and scenes (Nick, Dec 23), read as blocks apart from the
 * instrument store, like loops and songs.
 *
 * A pattern is a step sequencer: a row of steps (16 unless it says), each
 * written on its own numbered line as a note or left out as a rest. A step
 * can be accented, slide into the next one, play only some of the time,
 * last longer or shorter, and set any variable or setting for its own note
 * (a parameter lock):
 *
 *   pattern acid
 *     steps 16
 *     step 1/16
 *     1 c2 accent
 *     4 d#2 slide
 *     5 c3 brightness 6000 chance 50
 *
 * A pattern can also play others and change what they play, one line for
 * each idea (src/dsl/pattern-lines.js, src/dsl/pattern-turns.js):
 *
 *   pattern groove
 *     play kick
 *     play hats
 *       speed 2x
 *
 * Steps that name a value and no note move settings instead: each holds
 * until the next step that sets the same one, for the notes that start
 * meanwhile, in this pattern or the one that plays it:
 *
 *   pattern opening
 *     steps 6
 *     1 cutoff 400
 *     4 cutoff 3000
 *
 * A loop's track plays patterns in a row with "pattern acid acid fill".
 *
 * A scene sets many values at once; a pad or key recalls it ("scene verse"):
 *
 *   scene verse
 *     brightness 6000
 *     tone.resonance 4
 */
import { CHORD_DEFINITIONS, SEMITONE, semitoneChord } from './chords.js';
import { noteNameToMidi } from '../engine/voicing.js';
import { scoreIdentifier } from './loop.js';
import { isPatternLine, readPatternLine } from './pattern-lines.js';
import { readStepSize, readSwing, isTriplet, MAX_PATTERN_STEPS, STEP_HELP, SWING_HELP } from './timing.js';

export { MAX_PATTERN_STEPS };

export const DEFAULT_PATTERN_STEPS = 16;
export const DEFAULT_PATTERN_STEP = 1 / 16;
export const DEFAULT_PATTERN_GATE = 80;
export const DEFAULT_PATTERN_GLIDE = 60;
// An accent plays at full velocity, every other step a little under it
export const ACCENT_VELOCITY = 127;
export const STEP_VELOCITY = 100;

const chords = new Set(CHORD_DEFINITIONS.map(c => c.name));
const code = line => line.replace(/(?:^|\s)#.*/, '').trim();
const NUMBER = /^-?\d*\.?\d+$/;
const NAME = /^[a-zA-Z_][\w]*$/;
const SETTING = /^([a-zA-Z_]\w*)\.([a-zA-Z_]\w*)$/;

/**
 * One value a step or scene gives: a variable (`brightness 6000`) or a
 * component's setting (`tone.cutoff 6000`). Checked against the store in
 * the parser's second pass (checkValues).
 */
function valueWord(word, value, line) {
  const setting = SETTING.exec(word);
  if (setting) return { kind: 'setting', component: setting[1], attribute: setting[2], text: value, line };
  if (NAME.test(word)) return { kind: 'variable', name: word, text: value, line };
  return null;
}

function blockRows(lines, index, getIndent, sourceMap, node) {
  const rows = [];
  let endLine = index + 1;
  for (let i = index + 1; i < lines.length; i++) {
    const text = code(lines[i]);
    if (!text) continue;
    const indent = getIndent(lines[i]);
    if (!indent) break;
    endLine = i + 1;
    sourceMap.set(i + 1, { ...node, line: i + 1, attribute: text.split(/\s+/, 1)[0] });
    rows.push({ text, indent, line: i + 1 });
  }
  return { rows, endLine };
}

/** Read a `pattern <name>` block */
export function parsePattern(lines, index, getIndent, { errors, sourceMap }) {
  const line = index + 1;
  const name = code(lines[index]).slice('pattern'.length).trim();
  const error = (line, message) => errors.push({ line, message });
  const pattern = {
    name, line, endLine: line,
    steps: DEFAULT_PATTERN_STEPS, step: DEFAULT_PATTERN_STEP,
    gate: DEFAULT_PATTERN_GATE, glide: DEFAULT_PATTERN_GLIDE,
    hits: [],
    moves: [],
    changes: [],
  };
  if (getIndent(lines[index])) error(line, 'Start the pattern at the left margin.');
  if (!scoreIdentifier.test(name)) error(line, 'Give the pattern a name, e.g. "pattern acid".');
  sourceMap.set(line, { kind: 'pattern', name, line, attribute: 'pattern' });

  const { rows, endLine } = blockRows(lines, index, getIndent, sourceMap, { kind: 'pattern', name });
  pattern.endLine = endLine;
  const seen = { hits: new Map(), moves: new Map() };
  const once = new Set();
  const setting = (row, word, test, message, set) => {
    if (once.has(word)) return error(row.line, `Set "${word}" only once per pattern.`);
    once.add(word);
    const value = row.text.slice(word.length).trim();
    if (!test(value)) return error(row.line, message);
    set(value);
    pattern[`${word}Line`] = row.line;
  };
  const level = rows[0]?.indent;
  for (let i = 0; i < rows.length;) {
    const row = rows[i++];
    const words = row.text.split(/\s+/);
    const first = words[0];
    if (row.indent === level && isPatternLine(first)) {
      const { change, next } = readPatternLine(rows, i - 1, error);
      if (change) pattern.changes.push(change);
      i = next;
      continue;
    }
    if (row.indent !== level) {
      error(row.line, 'Align every line of the pattern at the same indentation.');
      continue;
    }
    if (first === 'steps') {
      setting(row, 'steps', v => /^\d+$/.test(v) && +v >= 1 && +v <= MAX_PATTERN_STEPS,
        `Give the number of steps, from 1 to ${MAX_PATTERN_STEPS}, e.g. "steps 16".`, v => { pattern.steps = Number(v); });
    } else if (first === 'step') {
      setting(row, 'step', v => readStepSize(v) !== null,
        `Use a step of ${STEP_HELP}.`, v => { pattern.step = readStepSize(v); });
    } else if (first === 'swing') {
      setting(row, 'swing', v => readSwing(`swing ${v}`) !== null,
        `Set ${SWING_HELP}.`, v => Object.assign(pattern, readSwing(`swing ${v}`)));
    } else if (first === 'gate') {
      setting(row, 'gate', v => /^\d+$/.test(v) && +v >= 1 && +v <= 100,
        'Set gate, how much of each step a note lasts, from 1 to 100.', v => { pattern.gate = Number(v); });
    } else if (first === 'glide') {
      setting(row, 'glide', v => /^\d+$/.test(v) && +v <= 2000,
        'Set glide, the time a slide takes, in milliseconds from 0 to 2000.', v => { pattern.glide = Number(v); });
    } else if (/^\d+$/.test(first)) {
      if (pattern.changes.length) {
        error(row.line, 'Write the pattern\'s own steps above the lines that play or change patterns.');
        continue;
      }
      const hit = readStep(words, row.line, error);
      if (!hit) continue;
      const kind = hit.moves ? 'moves' : 'hits';
      if (seen[kind].has(hit.index)) {
        error(row.line, `Step ${hit.index + 1} is already written on line ${seen[kind].get(hit.index)}.`);
        continue;
      }
      seen[kind].set(hit.index, row.line);
      pattern[kind].push(hit);
    } else {
      error(row.line, 'Write a step as its number and a note, e.g. "5 c3 accent", play another pattern, e.g. "play kick", or set steps, step, swing, gate or glide.');
    }
  }
  if (pattern.swingLine && !pattern.changes.length && isTriplet(pattern.swingStep ?? pattern.step)) {
    error(pattern.swingLine, 'Triplets have no second step to delay: swing goes with a plain step.');
    pattern.swing = null;
  }
  for (const hit of [...pattern.hits, ...pattern.moves]) {
    if (hit.index >= pattern.steps) {
      error(hit.line, `This pattern has ${pattern.steps} steps; write "steps ${hit.index + 1}" to reach step ${hit.index + 1}.`);
    }
  }
  for (const kind of ['hits', 'moves']) {
    pattern[kind] = pattern[kind].filter(h => h.index < pattern.steps).sort((a, b) => a.index - b.index);
  }
  return pattern;
}

/** `5 c3 accent slide chance 50 length 2 brightness 6000` */
export function readStep(words, line, error) {
  const index = Number(words[0]) - 1;
  if (index < 0) {
    error(line, 'Number the steps from 1.');
    return null;
  }
  const pitch = words[1]?.toLowerCase();
  if (!pitch) {
    error(line, `Give step ${index + 1} a note, e.g. "${index + 1} c3", or "${index + 1} rest".`);
    return null;
  }
  const moves = readMoves(words, line);
  if (moves) return { index, line, moves: true, values: moves };
  const hit = { index, line, midi: null, pitch: null, chord: null, accent: false, slide: false, values: [] };
  if (pitch !== 'rest') {
    const midi = noteNameToMidi(pitch);
    if (midi === null || midi < 0 || midi > 127) {
      error(line, `Invalid pitch "${words[1]}". Use a note with an octave, like c3 or f#2, or a setting and its value, like cutoff 400.`);
      return null;
    }
    hit.midi = midi;
    hit.pitch = pitch;
  }
  for (let i = 2; i < words.length; i++) {
    const word = words[i];
    if (word === 'accent' || word === 'slide') {
      hit[word] = true;
      continue;
    }
    const value = words[i + 1];
    if (value === undefined) {
      error(line, `"${word}" needs a value, e.g. "${word} 50".`);
      return null;
    }
    i++;
    if (word === 'chance') {
      if (!/^\d+$/.test(value) || +value < 1 || +value > 100) return error(line, 'Set chance, how often the step plays, from 1 to 100 (percent).'), null;
      hit.chance = Number(value);
    } else if (word === 'length') {
      if (!NUMBER.test(value) || !(+value > 0) || +value > MAX_PATTERN_STEPS) {
        return error(line, 'Set length in steps, e.g. "length 2" or "length 0.5".'), null;
      }
      hit.length = Number(value);
    } else if (word === 'velocity') {
      if (!/^\d+$/.test(value) || +value < 1 || +value > 127) return error(line, 'Set velocity to a whole number from 1 to 127.'), null;
      hit.velocity = Number(value);
    } else if (word === 'chord' && SEMITONE.test(value)) {
      // semitones above the root: "chord 0 7"
      let j = i;
      while (j + 1 < words.length && SEMITONE.test(words[j + 1])) j++;
      const intervals = semitoneChord(words.slice(i, j + 1));
      if (!intervals) return error(line, 'Write a chord as up to 8 semitones above the root, from -24 to 36, e.g. "chord 0 7".'), null;
      hit.chord = intervals.join(' ');
      i = j;
    } else if (word === 'chord') {
      if (!chords.has(value)) return error(line, `Unknown chord "${value}". Use a named chord such as "minor" or "major7", or semitones such as "chord 0 7".`), null;
      hit.chord = value;
    } else {
      const v = valueWord(word, value, line);
      if (!v) return error(line, `"${word}" isn't a step option or a variable: write accent, slide, chance, length, velocity, chord, a variable and its value, or a setting like tone.cutoff 6000.`), null;
      hit.values.push(v);
    }
  }
  if (hit.midi === null && (hit.accent || hit.slide || hit.chord)) {
    error(line, 'A rest plays nothing to accent, slide or voice; give the step a note.');
    return null;
  }
  return hit;
}

/** `1 cutoff 400 tone.resonance 8`: values and no note, or null if it isn't one */
function readMoves(words, line) {
  // (a step named like a pitch is a note, right or wrong)
  if (words[1] === 'rest' || /^[a-z][#b]?-?\d+$/i.test(words[1])) return null;
  if (words.length < 3 || words.length % 2 === 0 || ['accent', 'slide', 'chord'].includes(words[2])) return null;
  const values = [];
  for (let i = 1; i < words.length; i += 2) {
    if (['chance', 'length', 'velocity', 'chord', 'accent', 'slide'].includes(words[i])) return null;
    const v = valueWord(words[i], words[i + 1], line);
    if (!v) return null;
    values.push(v);
  }
  return values;
}

/** Every step that carries values, for checking them against the document */
export function stepsWithValues(pattern) {
  const spread = (changes) => changes.flatMap(c => [...(c.hits ?? []), ...spread(c.under)]);
  return [...pattern.hits, ...spread(pattern.changes)].filter(hit => hit.values.length);
}

/** Read a `scene <name>` block */
export function parseScene(lines, index, getIndent, { errors, sourceMap }) {
  const line = index + 1;
  const name = code(lines[index]).slice('scene'.length).trim();
  const error = (line, message) => errors.push({ line, message });
  const scene = { name, line, endLine: line, values: [] };
  if (getIndent(lines[index])) error(line, 'Start the scene at the left margin.');
  if (!scoreIdentifier.test(name)) error(line, 'Give the scene a name, e.g. "scene verse".');
  sourceMap.set(line, { kind: 'scene', name, line, attribute: 'scene' });
  const { rows, endLine } = blockRows(lines, index, getIndent, sourceMap, { kind: 'scene', name });
  scene.endLine = endLine;
  const named = new Map();
  for (const row of rows) {
    const words = row.text.split(/\s+/);
    const v = words.length === 2 ? valueWord(words[0], words[1], row.line) : null;
    if (!v) {
      error(row.line, 'Write a variable and its value (brightness 6000), or a setting and its value (tone.cutoff 6000).');
      continue;
    }
    const key = v.kind === 'variable' ? v.name : `${v.component}.${v.attribute}`;
    if (named.has(key)) {
      error(row.line, `"${key}" is already set on line ${named.get(key)}.`);
      continue;
    }
    named.set(key, row.line);
    scene.values.push(v);
  }
  if (!rows.length) error(line, 'Add the values the scene sets, e.g. "  brightness 6000".');
  return scene;
}

/**
 * Splice a pattern into a part of a loop: its notes as loop events from
 * `cursor`, `scale` part steps to each pattern step. Returns the events.
 */
export function patternEvents(pattern, cursor, scale) {
  const events = [];
  for (const hit of pattern.hits) {
    if (hit.midi === null) continue;
    const length = hit.length ?? pattern.gate / 100;
    const event = {
      midi: hit.midi, pitch: hit.pitch, chord: hit.chord,
      start: cursor + hit.index * scale,
      duration: length * scale,
      line: hit.line,
      groupLine: null,
      placed: true,
      pattern: pattern.name,
      velocity: hit.velocity ?? (hit.accent ? ACCENT_VELOCITY : STEP_VELOCITY),
    };
    if (hit.accent) event.accent = true;
    // (its own swing, from where the pattern starts; else its track's)
    if (pattern.swing) {
      event.swing = { swing: pattern.swing, unit: (pattern.swingStep ?? pattern.step) / pattern.step * scale, from: cursor };
    }
    if (hit.slide) {
      event.slide = true;
      event.glide = pattern.glide;
    }
    if (hit.chance != null && hit.chance < 100) event.chance = hit.chance;
    // Its locks are checked against the instrument after the whole
    // document is read (the parser's second pass sets hit.lock)
    event.hit = hit;
    events.push(event);
  }
  return events;
}
