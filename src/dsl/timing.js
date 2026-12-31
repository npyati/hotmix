/**
 * Steps and swing: what the length of a step can be, how it is written,
 * and where a swung step falls. Shared by loops, patterns, the player and
 * the sequencer.
 *
 * Every position in a score is counted on the plain grid. Swing bends time
 * only as notes are booked (`swung`), and what is played back into the
 * score is unbent first (`unswung`), so the text never holds swung times.
 */

/** The notes of an octave, as the text writes them */
export const NOTE_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];

// (here, not in pattern.js: files that load before it use this as they load)
export const MAX_PATTERN_STEPS = 64;

export const STEP_HELP = '1/1, 1/2, 1/4, 1/8, 1/16 or 1/32, or a triplet from "1/2 triplet" to "1/32 triplet"';
const STEP = /^1\/(1|2|4|8|16|32)(\s+triplet)?$/;

/** '1/8' -> 0.125, '1/8 triplet' (three in the time of two) -> 1/12, else null */
export function readStepSize(text) {
  const m = STEP.exec(String(text).trim());
  if (!m || (m[2] && m[1] === '1')) return null;
  return m[2] ? 2 / (3 * Number(m[1])) : 1 / Number(m[1]);
}

/** How many of these steps make a bar: always whole */
export const stepsPerBar = (step) => Math.round(1 / step);

export const isTriplet = (step) => stepsPerBar(step) % 3 === 0;

/** A step as the text writes it: '1/8', '1/8 triplet' */
export function stepName(step) {
  const n = stepsPerBar(step);
  return n % 3 === 0 ? `1/${n * 2 / 3} triplet` : `1/${n}`;
}

/** The longest step that both of these are whole numbers of, or null */
export function commonStep(a, b) {
  const [x, y] = [stepsPerBar(a), stepsPerBar(b)];
  let [p, q] = [x, y];
  while (q) [p, q] = [q, p % q];
  return readStepSize(stepName(p / (x * y)));
}

// ---------------------------------------------------------------------------
// Swing

export const SWING_HELP = 'swing from 50 (straight) to 75, e.g. "swing 60", or "swing 60 on 1/8" to say which steps';

/** 'swing 60 on 1/8' -> { swing: 60, swingStep: 0.125 | null }, else null */
export function readSwing(text) {
  const m = /^swing\s+(\d+(?:\.\d+)?)%?(?:\s+on\s+(\S+))?$/.exec(text);
  if (!m || Number(m[1]) < 50 || Number(m[1]) > 75) return null;
  const swingStep = m[2] ? readStepSize(m[2]) : null;
  return m[2] && !swingStep ? null : { swing: Number(m[1]), swingStep };
}

// Steps go in pairs, and the first of each takes `swing` percent of the
// pair's time. Both count in swing steps from the start of a pair.
function bend(x, swing) {
  const pair = Math.floor(x / 2 + 1e-9) * 2;
  const first = swing / 50;
  const r = x - pair;
  return pair + (r < 1 ? r * first : first + (r - 1) * (2 - first));
}

function unbend(x, swing) {
  const pair = Math.floor(x / 2 + 1e-9) * 2;
  const first = swing / 50;
  const r = x - pair;
  return pair + (r < first ? r / first : 1 + (r - first) / (2 - first));
}

/** Whether a part swings, and how long its swung steps are in its own steps */
export function swingOf(part) {
  if (!part.swing || part.swing === 50) return null;
  return { swing: part.swing, unit: (part.swingStep ?? part.step) / part.step };
}

/** Where a position on the grid (in steps) sounds */
export const swung = (at, s) => (s ? bend(at / s.unit, s.swing) * s.unit : at);
/** The position on the grid of something heard at `at` */
export const unswung = (at, s) => (s ? unbend(at / s.unit, s.swing) * s.unit : at);
