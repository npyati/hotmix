/**
 * The lines that make a pattern from others, one idea each, in words:
 * `play kick`, `speed 2x`, `up 1 octave`, `every 4th time`. Short forms are
 * read too (`speed 2`, `every 4`); Format Document writes them in full.
 */
import { MAX_PATTERN_STEPS, readSwing, SWING_HELP } from './timing.js';
import { scoreIdentifier } from './loop.js';
import { readStep } from './pattern.js';

const NUMBER = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
export const MIN_SPEED = 0.125;
export const MAX_SPEED = 8;

// `follow drift in pitch by 1 octave`, `... in velocity from 40 to 120`,
// `... in length from 0.5 to 3 steps`
function follow(text) {
  const m = /^follow\s+(\S+)\s+in\s+(pitch|velocity|length)\s+(.+)$/.exec(text);
  if (!m || !/^[a-zA-Z_]\w*$/.test(m[1])) return null;
  const [, lfo, what, far] = m;
  const say = (full) => `follow ${lfo} in ${what} ${full}`;
  if (what === 'pitch') {
    const up = moved(1)(far.replace(/^(?:by\s+)?/, 'up '));
    return up && { lfo, what, by: up.semitones, full: say(up.full.replace('up', 'by')) };
  }
  const range = new RegExp(`^(?:from\\s+)?${NUMBER}\\s+to\\s+${NUMBER}(?:\\s+(steps?))?$`).exec(far);
  if (!range) return null;
  const [low, high] = [Number(range[1]), Number(range[2])];
  if (what === 'length') {
    if (!(low > 0) || !(high > 0) || Math.max(low, high) > MAX_PATTERN_STEPS) return null;
    return { lfo, what, low, high, full: say(`from ${range[1]} to ${range[2]} steps`) };
  }
  if (range[3] || [low, high].some(v => !Number.isInteger(v) || v < 1 || v > 127)) return null;
  return { lfo, what, low, high, full: say(`from ${low} to ${high}`) };
}

const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');

const named = (word) => (text) => {
  const name = text.slice(word.length).trim();
  return scoreIdentifier.test(name) ? { word, name, full: `${word} ${name}` } : null;
};

const moved = (sign) => (text) => {
  const m = /^(up|down)\s+(\d+)(?:\s+(semitones?|octaves?))?$/.exec(text);
  if (!m || !Number(m[2])) return null;
  const octaves = m[3]?.startsWith('octave');
  const unit = (octaves ? 'octave' : 'semitone') + (Number(m[2]) === 1 ? '' : 's');
  return { word: 'up', semitones: sign * Number(m[2]) * (octaves ? 12 : 1), full: `${m[1]} ${m[2]} ${unit}` };
};

const shifted = (sign) => (text) => {
  const m = new RegExp(String.raw`^(late|early)\s+(?:by\s+)?(?:(half\s+a|a)\s+step|${NUMBER}(?:\s+steps?)?)$`).exec(text);
  if (!m) return null;
  const steps = m[2] ? (m[2] === 'a' ? 1 : 0.5) : Number(m[3]);
  if (!(steps > 0)) return null;
  const amount = steps === 0.5 ? 'half a step' : steps === 1 ? '1 step' : `${m[3]} steps`;
  return { word: 'late', steps: sign * steps, full: `${m[1]} by ${amount}` };
};

const LINES = {
  play: { read: named('play'), under: true, help: 'Name the pattern to play, e.g. "play kick", one on each line.' },
  then: { read: named('then'), under: true, help: 'Name the pattern to play next, e.g. "then fill", one on each line.' },
  spread: {
    read: (text) => {
      const m = /^spread\s+(\S+)\s+(\d+)(?:\s+times?)?\s+over\s+(\d+)(?:\s+steps?)?(?:\s+(.+))?$/.exec(text);
      if (!m) return null;
      const [times, over] = [Number(m[2]), Number(m[3])];
      if (times < 1 || over > MAX_PATTERN_STEPS || times > over) return null;
      const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
      return {
        times, over, note: `${m[1]} ${m[4] ?? ''}`.trim(),
        full: `spread ${m[1]} ${plural(times, 'time')} over ${plural(over, 'step')}${m[4] ? ` ${m[4]}` : ''}`,
      };
    },
    under: true,
    help: `Say which note, how many times and over how many steps, e.g. "spread c2 3 times over 8 steps": no more times than steps, and up to ${MAX_PATTERN_STEPS} steps.`,
  },
  speed: {
    read: (text) => {
      const m = new RegExp(`^speed\\s+${NUMBER}x?$`).exec(text);
      const times = Number(m?.[1]);
      return times >= MIN_SPEED && times <= MAX_SPEED ? { times, full: `speed ${m[1]}x` } : null;
    },
    help: `Set speed from ${MIN_SPEED}x to ${MAX_SPEED}x: "speed 2x" is twice as fast, "speed 0.5x" half.`,
  },
  reverse: { read: (text) => (text === 'reverse' ? {} : null), help: 'Write "reverse" by itself.' },
  up: { read: moved(1), help: 'Say how far up, e.g. "up 7 semitones" or "up 1 octave".' },
  down: { read: moved(-1), help: 'Say how far down, e.g. "down 7 semitones" or "down 1 octave".' },
  late: { read: shifted(1), help: 'Say how late, e.g. "late by half a step" or "late by 0.25 steps".' },
  early: { read: shifted(-1), help: 'Say how early, e.g. "early by half a step" or "early by 0.25 steps".' },
  start: {
    read: (text) => {
      const m = /^start\s+(?:from\s+)?(?:step\s+)?([1-9]\d*)$/.exec(text);
      return m && { step: Number(m[1]), full: `start from step ${m[1]}` };
    },
    help: 'Say which step comes first, e.g. "start from step 4".',
  },
  follow: {
    read: follow,
    help: 'Say which lfo, what it moves and how far: "follow drift in pitch by 1 octave", '
      + '"follow drift in velocity from 40 to 120" (1 to 127) or "follow drift in length from 0.5 to 3 steps".',
  },
  chance: {
    read: (text) => {
      const m = /^chance\s+(\d+)%?$/.exec(text);
      return m && +m[1] >= 1 && +m[1] <= 100 ? { chance: Number(m[1]) } : null;
    },
    help: 'Set chance, how often each note plays, from 1 to 100 (percent).',
  },
  every: {
    read: (text) => {
      const m = /^every\s+(?:(\d+)(?:st|nd|rd|th)?|other)(?:\s+times?)?$/.exec(text);
      const times = m && (m[1] ? Number(m[1]) : 2);
      return times >= 2 && times <= 64 ? { times, full: m[1] ? `every ${ordinal(times)} time` : 'every other time' } : null;
    },
    under: true,
    help: 'Say which times, from "every 2nd time" to "every 64th time", with the lines it applies to indented under it.',
  },
  sometimes: {
    read: (text) => {
      const m = /^sometimes\s+(\d+)%?$/.exec(text);
      return m && +m[1] >= 1 && +m[1] <= 100 ? { percent: Number(m[1]), full: `sometimes ${m[1]}%` } : null;
    },
    under: true,
    help: 'Say how often, e.g. "sometimes 30%", with the lines it applies to indented under it.',
  },
};

// (a pattern's own swing is one of its settings; under a line it is that line's)
const SWING = { read: (text) => { const s = readSwing(text); return s && { ...s }; }, help: `Set ${SWING_HELP}.` };

export const isPatternLine = (word) => Object.hasOwn(LINES, word);
export const holdsLines = (word) => !!LINES[word]?.under;

// A pattern's settings, which its lines start with too
const SETTINGS = ['steps', 'step', 'swing', 'gate', 'glide'];
/** Whether a line of a pattern can start with this word */
export const isPatternWord = (word) => isPatternLine(word) || SETTINGS.includes(word) || /^\d+$/.test(word);
/** Whether a line can go only at a pattern's own level, or also under `word` */
export function fitsUnder(first, word) {
  if (word !== 'play' && word !== 'then' && word !== 'spread' && word !== 'every' && word !== 'sometimes') return true;
  if (first === 'then' || (isPatternWord(first) && !isPatternLine(first) && first !== 'swing')) return false;
  return word === 'every' || word === 'sometimes' || (first !== 'play' && first !== 'spread');
}
/** Whether a line can only be a pattern's, going by how it reads */
export function readsAsPatternLine(text) {
  const word = text.split(/\s+/, 1)[0];
  return /^\d+$/.test(word) || (isPatternLine(word) && !!LINES[word].read(text));
}

/** A pattern line with its short form written out; any other text as it is */
export function fullPatternLine(text) {
  const word = text.split(/\s+/, 1)[0];
  return (isPatternLine(word) && LINES[word].read(text)?.full) || text;
}

/**
 * Read rows[i] and the rows indented under it. `within` is the word of the
 * line it is under. Returns { change, next }: the change, or null after an
 * error, and the index of the row after it.
 */
export function readPatternLine(rows, i, error, within = null) {
  const row = rows[i];
  const word = row.text.split(/\s+/, 1)[0];
  let next = i + 1;
  while (next < rows.length && rows[next].indent > row.indent) next++;
  const kind = word === 'swing' && within ? SWING : isPatternLine(word) ? LINES[word] : null;
  const fail = (message, line = row.line) => { error(line, message); return { change: null, next }; };
  if (!kind) {
    return fail(/^\d+$/.test(word) ? 'Write steps at the pattern\'s own level.'
      : `"${word}" can't go here. Under "${within}", write a change such as speed 2x, reverse, up 1 octave, late by half a step, chance 80 or every 4th time.`);
  }
  if (word === 'then' && within) return fail('Write "then" at the pattern\'s own level: it makes the pattern longer.');
  if ((word === 'play' || word === 'spread') && within && within !== 'every' && within !== 'sometimes') {
    return fail(`Write "${word}" at the pattern's own level, or under "every 4th time" or "sometimes 30%".`);
  }
  const read = kind.read(row.text);
  if (!read) return fail(kind.help);
  const change = { word, line: row.line, ...read, under: [] };
  if (word === 'spread') {
    // Its note takes what a step's does: accent, chance, chord, values
    const hit = readStep(['1', ...read.note.split(/\s+/)], row.line, error);
    if (!hit) return { change: null, next };
    if (hit.midi === null) return fail('Spread a note, e.g. "spread c2 3 times over 8 steps".');
    // As evenly as whole steps allow, the first on step 1
    change.hits = Array.from({ length: read.times }, (_, k) => ({ ...hit, index: Math.ceil(k * read.over / read.times) }));
  }
  if (next > i + 1 && !kind.under) return fail(`Nothing goes under "${word}". Put this line level with it.`, rows[i + 1].line);
  if (next === i + 1 && (word === 'every' || word === 'sometimes')) return fail(kind.help);
  const level = rows[i + 1]?.indent;
  for (let k = i + 1; k < next;) {
    if (rows[k].indent !== level) {
      error(rows[k].line, `Align the lines under "${word}".`);
      k++;
      continue;
    }
    const inner = readPatternLine(rows, k, error, word);
    if (inner.change) change.under.push(inner.change);
    k = inner.next;
  }
  return { change, next };
}
