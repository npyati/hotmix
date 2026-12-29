import { CHORD_DEFINITIONS, SEMITONE, semitoneChord } from './chords.js';
import { noteNameToMidi } from '../engine/voicing.js';
import { patternEvents } from './pattern.js';
import { turnEvents } from './pattern-turns.js';
import { parseOutput } from './output.js';
import { readStepSize, readSwing, isTriplet, STEP_HELP, SWING_HELP } from './timing.js';

export const MAX_LOOP_STEPS = 1024;

/**
 * Whether two events are chords under one held note. Copies a repeat wrote
 * share a groupLine, and `group` (set in Parser._mapModuleLines) tells them apart.
 */
export const sameGroup = (a, b) => a?.groupLine != null && a.groupLine === b?.groupLine && a.group === b.group;
export const MAX_LOOP_TRACKS = 8;
const chords = new Map(CHORD_DEFINITIONS.map(c => [c.name, c.semitones]));
export const scoreIdentifier = /^[a-zA-Z_][\w-]*$/;

function phrase(name, line, step = 1/8) {
  return { name, line, endLine: line, step, stepLine: null, length: 0, events: [] };
}

// A space before a comment keeps accidentals like c#4 intact.
const code = line => line.replace(/(?:^|\s)#.*/, '').trim();

/** Read one block, keeping its score separate from the instrument store. */
export function parseLoop(lines, index, getIndent, { errors, sourceMap, patterns = new Map() }) {
  const header = code(lines[index]);
  const name = header.slice(4).trim();
  const line = index + 1;
  const loop = phrase(name, line);
  const error = (line, message) => errors.push({ line, message });

  if (getIndent(lines[index])) error(line, 'Start the loop at the left margin.');
  if (!scoreIdentifier.test(name)) error(line, 'Give the loop a name, e.g. "loop dusk".');

  // Collect significant lines so a held root can see its first chord even
  // across blank lines and comments. The next top-level section ends the loop.
  const rows = [];
  for (let i = index; i < lines.length; i++) {
    const text = code(lines[i]);
    if (!text) continue;
    const indent = getIndent(lines[i]);
    if (i > index && !indent) break;
    const attribute = text.split(/\s+/, 1)[0];
    sourceMap.set(i + 1, { kind: 'loop', name, line: i + 1, attribute });
    loop.endLine = i + 1;
    if (i > index) rows.push({ text, indent, line: i + 1, attribute });
  }

  if (!rows.some(row => row.attribute === 'track')) {
    readEvents(loop, rows, error, 'loop', patterns);
    checkSwing(loop, error);
    return loop;
  }

  // Each track starts at step zero. An inherited step has no stepLine of
  // its own, so changing it in the strip only writes to that track.
  loop.tracks = [];
  const names = new Set();
  const level = rows[0].indent;
  let i = 0;
  while (i < rows.length) {
    const row = rows[i++];
    if (row.attribute === 'step') {
      if (loop.tracks.length) error(row.line, 'Set the shared step before the first track, or indent it inside a track.');
      else readStep(loop, row, error, 'loop');
      continue;
    }
    if (row.attribute === 'swing' || row.attribute === 'seed') {
      if (loop.tracks.length) error(row.line, `Set the shared ${row.attribute} before the first track, or indent it inside a track.`);
      else readFeel(loop, row, error, 'loop');
      continue;
    }
    if (row.attribute !== 'track') {
      if (['phrase', 'note', 'rest', 'chord', 'volume', 'instrument', 'output', 'quantize', 'length', 'send', 'into', 'pattern'].includes(row.attribute)) {
        error(row.line, `Indent "${row.attribute}" inside a track.`);
      } else {
        error(row.line, 'Start a part with a track name, e.g. "track bass".');
      }
      continue;
    }
    if (row.indent !== level) error(row.line, 'Align each track with the other tracks and the shared step.');
    const name = row.text.slice(5).trim();
    if (!scoreIdentifier.test(name)) error(row.line, 'Give the track a name, e.g. "track bass".');
    else if (names.has(name)) error(row.line, `A track named "${name}" already exists. Give each track a different name.`);
    names.add(name);
    if (loop.tracks.length === MAX_LOOP_TRACKS) {
      error(row.line, `Use at most ${MAX_LOOP_TRACKS} tracks per loop.`);
      break;
    }
    const track = phrase(name, row.line, loop.step);
    sourceMap.get(row.line).track = name;
    const body = [];
    while (i < rows.length && rows[i].indent > level && rows[i].attribute !== 'track') {
      const child = rows[i++];
      sourceMap.get(child.line).track = name;
      body.push(child);
      track.endLine = child.line;
    }
    readTrack(track, body, error, sourceMap, patterns);
    checkSwing(track, error);
    loop.tracks.push(track);
  }
  shareFeel(loop, error);
  return loop;
}

// Swing and seed: `swing 60 on 1/8`, `seed 7`
function readFeel(part, { line, text, attribute }, error, kind) {
  if (part[`${attribute}Line`]) return error(line, `Set ${attribute} only once per ${kind}.`);
  part[`${attribute}Line`] = line;
  if (attribute === 'swing') {
    const read = readSwing(text);
    if (read) Object.assign(part, read);
    else error(line, `Set ${SWING_HELP}.`);
  } else {
    const match = /^seed\s+(\d{1,9})$/.exec(text);
    if (match) part.seed = Number(match[1]);
    else error(line, 'Set seed to a whole number, e.g. "seed 7". Another number is another roll of the dice.');
  }
}

function checkSwing(part, error) {
  if (!part.swing || !isTriplet(part.swingStep ?? part.step)) return;
  error(part.swingLine, 'Triplets have no second step to delay: swing goes with a plain step.');
  part.swing = null;
}

// The loop's swing and seed reach every track without its own. The swung
// steps are the loop's, if it says how long they are, or else those of its
// finest track, so slower tracks stay on the beat. Triplets don't swing.
function shareFeel(loop, error) {
  checkSwing(loop, error);
  const plain = loop.tracks.map(t => t.step).filter(step => !isTriplet(step));
  const swingStep = loop.swingStep ?? (loop.stepLine ? loop.step : Math.min(...plain, 1));
  for (const track of loop.tracks) {
    if (loop.swing && !track.swingLine && !isTriplet(track.step)) {
      Object.assign(track, { swing: loop.swing, swingStep, swingLine: loop.swingLine });
    }
    if (loop.seed != null && !track.seedLine) track.seed = loop.seed;
  }
}

// A track's own settings, read before its phrases
const TRACK_SETTINGS = ['step', 'swing', 'seed', 'volume', 'instrument', 'output', 'quantize', 'send', 'into'];

function readTrack(track, rows, error, sourceMap, patterns) {
  if (!rows.some(row => row.attribute === 'phrase')) return readEvents(track, rows, error, 'track', patterns);

  // Settings belong to the track. Resolve them once so even a step written
  // after the last phrase applies to every phrase on this track.
  const level = rows[0].indent;
  const names = new Set();
  track.phrases = [];
  // The track's own settings first: a pattern in a phrase is laid out on
  // the track's step
  const settings = rows.filter(row => row.indent === level && TRACK_SETTINGS.includes(row.attribute));
  readEvents(track, settings, error, 'track');
  let i = 0;
  while (i < rows.length) {
    const row = rows[i++];
    if (row.indent !== level) {
      error(row.line, 'Align each phrase and setting directly under the track.');
    } else if (row.attribute === 'phrase') {
      const name = row.text.slice(6).trim();
      if (!scoreIdentifier.test(name)) error(row.line, 'Give the phrase a name, e.g. "phrase verse".');
      else if (names.has(name)) error(row.line, `The track "${track.name}" already has a phrase named "${name}".`);
      names.add(name);
      sourceMap.get(row.line).phrase = name;
      const body = [];
      while (i < rows.length && rows[i].indent > level) {
        const child = rows[i++];
        sourceMap.get(child.line).phrase = name;
        body.push(child);
      }
      const part = { name, line: row.line, endLine: body.at(-1)?.line ?? row.line, length: 0, events: [], step: track.step };
      readEvents(part, body, error, 'phrase', patterns);
      track.phrases.push(part);
    } else if (TRACK_SETTINGS.includes(row.attribute)) {
      // (read above)
    } else if (row.attribute === 'length') {
      error(row.line, 'Set the length inside each phrase.');
    } else {
      error(row.line, 'Put all notes and rests inside a phrase when using named phrases.');
    }
  }
  for (const part of track.phrases) {
    part.step = track.step;
    if (part.lengthBars) {
      part.length = Math.min(MAX_LOOP_STEPS, Math.round(part.lengthBars / part.step));
      checkEnd(part, error, 'phrase');
    }
  }
  // A bare track reference plays its first phrase, including in free loops.
  if (track.phrases.length) {
    track.length = track.phrases[0].length;
    track.events = track.phrases[0].events;
    track.turns = track.phrases[0].turns;
  }
}

function readStep(part, { line, text }, error, kind) {
  const step = readStepSize(text.slice(4));
  if (part.stepLine !== null) error(line, `Set the step size only once per ${kind}.`);
  else if (!step) error(line, `Use a step of ${STEP_HELP}.`);
  else part.step = step;
  part.stepLine ??= line;
}

// A number of steps: whole or fractional, never zero or negative.
const stepCount = /^\d+(?:\.\d+)?$/;

// A note's options after its pitch, in any order: "chord minor for 2 at 5
// late 0.3 velocity 80". Returns null when a word or value is unknown.
// A chord can be semitones above the root, several numbers: "chord 0 7".
function noteOptions(words) {
  const options = {};
  for (let i = 0; i < words.length; i += 2) {
    const [word, value] = [words[i], words[i + 1]];
    if (!['chord', 'for', 'at', 'late', 'velocity'].includes(word) || value == null || word in options) return null;
    if (word === 'chord' && SEMITONE.test(value)) {
      let j = i + 1;
      while (j < words.length && SEMITONE.test(words[j])) j++;
      options.chord = words.slice(i + 1, j).join(' ');
      i = j - 2;
      continue;
    }
    options[word] = value;
  }
  return options;
}

/** The intervals of a chord written by name or as semitones, or null */
function chordIntervals(chord) {
  return chords.get(chord) ?? semitoneChord(chord.split(' '));
}

function readEvents(part, rows, error, kind, patterns = new Map()) {
  // Notes without "at" follow one another from the cursor. A note with "at"
  // starts on its own step and leaves the cursor where it was, so notes can
  // overlap. The part lasts until its last note ends, or its "length".
  let cursor = 0, end = 0, lengthLine = null;
  function add(line, root, chord = null, count = '1', groupLine = null, options = {}) {
    if (!stepCount.test(count) || !(Number(count) > 0)) {
      return error(line, 'Use a positive number of steps, e.g. "for 2" or "for 1.5".');
    }
    const duration = Number(count);
    let start = cursor;
    if (options.at != null) {
      if (!/^[1-9]\d*$/.test(options.at)) return error(line, 'Start a note on a whole step from 1, e.g. "at 5".');
      start = Number(options.at) - 1;
    }
    let late = null;
    if (options.late != null) {
      late = Number(options.late);
      if (!/^-?\d*\.?\d+$/.test(options.late) || !(Math.abs(late) < 1)) {
        return error(line, 'Use an offset smaller than one step, e.g. "late 0.3" or "late -0.2".');
      }
    }
    let velocity = null;
    if (options.velocity != null) {
      velocity = Number(options.velocity);
      if (!/^\d+$/.test(options.velocity) || velocity < 1 || velocity > 127) {
        return error(line, 'Set velocity to a whole number from 1 to 127.');
      }
    }
    if (start + duration > MAX_LOOP_STEPS) {
      return error(line, `Shorten this ${kind} to at most ${MAX_LOOP_STEPS} steps.`);
    }
    if (chord && !chordIntervals(chord)) {
      return error(line, SEMITONE.test(chord.split(' ')[0])
        ? `Write a chord as up to 8 semitones above the root, from -24 to 36, e.g. "chord 0 7".`
        : `Unknown chord "${chord}". Use a named chord such as "major7" or "minor", or semitones such as "chord 0 7".`);
    }
    const { midi, pitch } = root;
    if (chord && chordIntervals(chord).some(interval => midi + interval > 127 || midi + interval < 0)) {
      return error(line, 'This chord exceeds MIDI note 127. Lower the root.');
    }
    const event = { midi, pitch, chord, start, duration, line, groupLine };
    if (options.at != null) event.placed = true;
    if (late) event.late = late;
    if (velocity != null) event.velocity = velocity;
    part.events.push(event);
    if (options.at == null) cursor += duration;
    end = Math.max(end, start + duration);
    if (lengthLine === null) part.length = Math.ceil(Math.max(end, cursor) - 1e-9);
  }

  const level = rows[0]?.indent;
  let held = null;
  for (const [i, row] of rows.entries()) {
    const { line, text, indent, attribute } = row;
    if (attribute === 'phrase') {
      error(line, 'Indent each phrase directly under a track, e.g. "track keys" then "phrase verse".');
      continue;
    }
    if (kind === 'phrase' && ['step', 'swing', 'seed', 'instrument', 'output', 'volume', 'quantize', 'send', 'into'].includes(attribute)) {
      error(line, `Set "${attribute}" on the track, aligned with its phrase names.`);
      continue;
    }
    if (indent > level) {
      const match = /^chord\s+((?:-?\d+\s+)*-?\d+|\S+)(?:\s+for\s+(\S+))?$/.exec(text);
      if (!held || indent !== held.indent || !match) {
        error(line, 'Indent only chord changes under a bare note, e.g. "note g3" then "chord sus4 for 2".');
      } else {
        add(line, held, match[1], match[2], held.line);
      }
      continue;
    }
    held = null;
    if (indent < level) {
      error(line, 'Align settings, notes and rests at the same indentation.');
    } else if (attribute === 'step') {
      readStep(part, row, error, kind);
    } else if (attribute === 'swing' || attribute === 'seed') {
      readFeel(part, row, error, kind);
    } else if (attribute === 'instrument') {
      const name = text.slice(attribute.length).trim();
      if (kind !== 'track') error(line, 'Choose an instrument inside a track, or define one at the left margin.');
      else if (part.instrumentLine) error(line, 'Choose only one instrument per track.');
      else if (!scoreIdentifier.test(name)) error(line, 'Choose an instrument by name, e.g. "instrument tines".');
      else {
        part.instrument = name;
        part.instrumentLine = line;
      }
    } else if (attribute === 'into' || attribute === 'send') {
      // Routing (CL-60): the track goes into a mix, or sends a share of
      // itself to an effect or mix; the parser checks the names exist
      if (kind !== 'track') {
        error(line, `Use "${attribute}" inside a track.`);
      } else if (attribute === 'into') {
        const name = text.slice(4).trim();
        if (part.intoLine) error(line, 'Send a track into only one mix.');
        else if (!scoreIdentifier.test(name)) error(line, 'Name the mix the track goes into, e.g. "into drums".');
        else {
          part.into = name;
          part.intoLine = line;
        }
      } else {
        const words = text.slice(4).trim().split(/[\s,]+/).filter(Boolean);
        if (!words.length || words.length % 2) {
          error(line, 'Name an effect or mix and how much goes there, e.g. "send echo 30".');
        }
        for (let k = 0; k + 1 < words.length; k += 2) {
          const amount = Number(words[k + 1].replace(/%$/, ''));
          if (!scoreIdentifier.test(words[k]) || !Number.isFinite(amount) || amount < 0 || amount > 100) {
            error(line, 'Name an effect or mix and a share from 0 to 100, e.g. "send echo 30".');
            continue;
          }
          (part.sends ??= []).push({ name: words[k], amount, line });
        }
      }
    } else if (attribute === 'output') {
      // Where the track's notes go: the synth, MIDI or both (src/dsl/output.js)
      const out = parseOutput(text.slice(attribute.length));
      if (kind !== 'track') error(line, 'Choose an output inside a track, or on an instrument.');
      else if (part.outputLine) error(line, 'Choose only one output per track.');
      else if (out.error) error(line, `Write the output as ${out.error}.`);
      else {
        part.output = out;
        part.outputLine = line;
      }
    } else if (attribute === 'volume') {
      const match = /^volume\s+(\d+)$/.exec(text);
      if (kind !== 'track') error(line, 'Use volume inside a track or set it on master.');
      else if (part.volumeLine) error(line, 'Set volume only once per track.');
      else if (!match || Number(match[1]) > 100) error(line, 'Set track volume to a whole number from 0 to 100.');
      else {
        part.volume = Number(match[1]);
        part.volumeLine = line;
      }
    } else if (attribute === 'quantize') {
      // How much of the written timing to pull onto the grid: 0 plays it as
      // written, 100 on the grid. The offsets stay in the text either way.
      const match = /^quantize\s+(\d+)$/.exec(text);
      if (part.quantizeLine) error(line, `Set quantize only once per ${kind}.`);
      else if (!match || Number(match[1]) > 100) error(line, 'Set quantize to a whole number from 0 (as played) to 100 (on the grid).');
      else {
        part.quantize = Number(match[1]);
        part.quantizeLine = line;
      }
    } else if (attribute === 'length') {
      const match = /^length\s+([1-9]\d*)(?:\s+(bars?|steps?))?$/.exec(text);
      if (lengthLine !== null) error(line, `Set the length only once per ${kind}.`);
      else if (!match) error(line, 'Give the length in steps or bars, e.g. "length 16" or "length 2 bars".');
      else {
        lengthLine = line;
        part.lengthLine = line;
        part.lengthBars = match[2]?.startsWith('bar') ? Number(match[1]) : null;
        part.length = Number(match[1]);
      }
    } else if (attribute === 'pattern') {
      // `pattern acid acid fill`: the patterns' steps in a row, from here
      const names = text.split(/\s+/).slice(1);
      if (!names.length) error(line, 'Name the patterns to play, e.g. "pattern acid" or "pattern acid acid fill".');
      for (const name of names) {
        const pattern = patterns.get(name);
        if (!pattern) {
          error(line, `No pattern named "${name}". Write it at the left margin, e.g. "pattern ${name}", or name a variable whose value is a pattern.`);
          continue;
        }
        if (pattern.whole.turn.moves && !pattern.whole.turn.sounds) {
          error(line, `Pattern "${name}" moves settings and has no notes. Play it in a pattern that has some, e.g. "play ${name}".`);
          continue;
        }
        // A part with no step of its own and nothing in it yet takes the
        // pattern's; otherwise the pattern's steps are laid on the part's
        if (kind !== 'phrase' && part.stepLine === null && !part.events.length && cursor === 0) part.step = pattern.whole.step;
        const scale = pattern.whole.step / part.step;
        const span = pattern.whole.steps * scale;
        if (cursor + span > MAX_LOOP_STEPS) {
          error(line, `Shorten this ${kind} to at most ${MAX_LOOP_STEPS} steps.`);
          break;
        }
        if (pattern.whole.made) addTurn(part, pattern, cursor);
        else for (const event of patternEvents(pattern, cursor, scale)) {
          part.events.push(event);
          end = Math.max(end, event.start + event.duration);
        }
        cursor += span;
        end = Math.max(end, cursor);
        if (lengthLine === null) part.length = Math.ceil(Math.max(end, cursor) - 1e-9);
      }
    } else if (attribute === 'rest') {
      const match = /^rest(?:\s+for\s+(\S+))?$/.exec(text);
      if (match) add(line, { midi: null, pitch: null }, null, match[1]);
      else error(line, 'Write "rest" or "rest for 2".');
    } else if (attribute === 'note') {
      const words = text.split(/\s+/);
      const options = words.length > 1 ? noteOptions(words.slice(2)) : null;
      if (!options) {
        error(line, 'Give the note a pitch, e.g. "note c4" or "note c4 chord major7 for 4".');
        continue;
      }
      const pitch = words[1].toLowerCase();
      const midi = noteNameToMidi(pitch);
      if (midi === null || midi < 0 || midi > 127) {
        error(line, `Invalid pitch "${pitch}". Use a note with an octave from c-1 to g9 (MIDI 0–127).`);
      } else if (words.length === 2 && rows[i + 1]?.indent > level) {
        held = { midi, pitch, line, indent: rows[i + 1].indent };
      } else {
        add(line, { midi, pitch }, options.chord, options.for, null, options);
      }
    } else if (kind === 'phrase') {
      error(line, 'Write a note or rest inside a phrase. Indent chord changes under a note.');
    } else {
      error(line, kind === 'track' ? 'Expected instrument, output, step, swing, seed, volume, quantize, length, send, into, note, rest or pattern. Indent chord changes under a note.'
        : 'Expected step, swing, seed, quantize, length, track, note, rest or pattern. Indent chord changes under a note.');
    }
  }
  // A "length" in bars is counted once the step is known; notes past the
  // end of a set length can't sound.
  if (lengthLine !== null) {
    if (part.lengthBars && part.step) part.length = Math.round(part.lengthBars / part.step);
    if (part.length > MAX_LOOP_STEPS) {
      error(lengthLine, `Shorten this ${kind} to at most ${MAX_LOOP_STEPS} steps.`);
      part.length = MAX_LOOP_STEPS;
    }
    // A phrase's bars wait for its track's step; readTrack checks those.
    if (!part.lengthBars || kind !== 'phrase') checkEnd(part, error, kind);
  }
}

// A pattern made from others may play different notes each time round. The
// part keeps the first time's, for the strip, and asks for the rest as it
// plays (eventsAt). "every 4th time" counts each time the pattern comes up,
// so one named twice on the line counts twice a repeat.
function addTurn(part, pattern, cursor) {
  const { turn } = pattern.whole;
  const scale = 1 / part.step;
  const counts = part.turnCounts ??= new Map();
  const count = counts.get(turn) ?? { times: 0 };
  counts.set(turn, count);
  const nth = count.times++;
  const events = turnEvents(turn, nth, null, cursor, scale);
  if (turn.varies) {
    (part.turns ??= []).push({ turn, nth, of: () => count.times, cursor, scale });
    for (const event of events) event.turn = true;
  }
  part.events.push(...events);
}

function checkEnd(part, error, kind) {
  const over = part.events.find(e => e.start >= part.length);
  if (over) error(over.line, `This note starts after the end of the ${kind}. Lengthen it or move the note.`);
}
