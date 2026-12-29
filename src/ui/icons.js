/**
 * Small line icons (CL-87, Nick Dec 23: "discreet colors and icons ... for
 * commands, for wave type"). Each is one path on a 16 by 16 grid, drawn
 * with a 1px stroke like the ruled hairlines, in currentColor, so an icon
 * is the colour of the text beside it. They mark what a thing is; they
 * are never decoration.
 */
import { COMPONENT_SCHEMAS, TRIGGER_SCHEMAS } from '../dsl/schemas.js';
import { componentGroup } from './kinds.js';

// One cycle of each wave, centred on the middle line
export const WAVE_PATHS = {
  sine: 'M1 8C3.3 1.3 5.7 1.3 8 8S12.7 14.7 15 8',
  triangle: 'M1 8L4.5 3L11.5 13L15 8',
  sawtooth: 'M1 12L8 4V12L15 4V12',
  down: 'M1 4L8 12V4L15 12V4',
  square: 'M1 12V4H8V12H15V4',
  pulse: 'M1 12V4H3.5V12H8V4H10.5V12H15',
  noise: 'M1 8L2.5 5L3.5 11L5 3L6.5 12L7.5 6L9 10L10 4L11.5 13L12.5 7L14 9L15 6',
  random: 'M1 10H4V5H7V12H10V7H13V9H15',
  harmonics: 'M3 13V3M6.5 13V6M10 13V8.5M13.5 13V10.5',
  shape: 'M1 11C2.5 4 4 4 5.5 9S9 3 10.5 6S13.5 12 15 5',
};

export const COMMAND_PATHS = {
  open: 'M1.5 4.5H6L7.5 6H14.5V13.5H1.5Z',
  save: 'M8 2V10M4.5 6.5L8 10L11.5 6.5M2 13.5H14',
  delete: 'M4 4L12 12M12 4L4 12',
  share: 'M9 2.5H13.5V7M13.5 2.5L7 9M11.5 9.5V13.5H2.5V4.5H6.5',
  play: 'M4.5 3L12.5 8L4.5 13Z',
  record: 'M8 3.5A4.5 4.5 0 1 1 7.99 3.5Z',
  stop: 'M4 4H12V12H4Z',
  view: 'M1.5 2.5H14.5V13.5H1.5ZM1.5 5.5H14.5M6 5.5V13.5',
  night: 'M10 2.5A5.5 5.5 0 1 0 13.5 10.5A4.5 4.5 0 0 1 10 2.5Z',
  text: 'M3 3.5H13M8 3.5V13',
  format: 'M2 4H14M2 8H10M2 12H12',
  help: 'M5.5 6A2.5 2.5 0 1 1 8 8.5V10.5M8 12V13.5',
  keys: 'M1.5 4.5H14.5V12.5H1.5ZM5 4.5V12.5M8 4.5V12.5M11 4.5V12.5',
  publish: 'M8 13.5V3M4 7L8 3L12 7M2 13.5H14',
  starters: 'M8 1.5L9.8 6.2H14.5L10.7 9.1L12.1 13.8L8 11L3.9 13.8L5.3 9.1L1.5 6.2H6.2Z',
  loop: 'M12.5 6A4.5 4.5 0 1 0 12.5 10M12.5 3V6H9.5',
  spread: 'M1.5 2.5H14.5V13.5H1.5ZM5.8 2.5V13.5M10.2 2.5V13.5',
  prefs: 'M2 4.5H14M2 11.5H14M5 2.5V6.5M11 9.5V13.5',
  commands: 'M2.5 4L6 8L2.5 12M8 12.5H13.5',
  docs: 'M3.5 1.5H10L12.5 4V14.5H3.5ZM6 7H10M6 10H10',
  claude: 'M8 1.5V14.5M1.5 8H14.5M3.4 3.4L12.6 12.6M12.6 3.4L3.4 12.6',
  menu: 'M2 4H14M2 8H14M2 12H14',
  reset: 'M3.5 8A4.5 4.5 0 1 0 5 4.6M5 1.5V4.6H1.9',
};

/** An icon's markup: an inline SVG, hidden from screen readers */
function svg(path) {
  return `<svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;
}

/** Which wave a `wave` value is: a named one, or harmonics / a drawn shape */
export function waveKind(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (v === 'saw') return 'sawtooth';
  if (WAVE_PATHS[v]) return v;
  const first = v.split(/\s+/, 1)[0];
  if (first === 'harmonics') return 'harmonics';
  if (first === 'shape') return 'shape';
  return null;
}

/** The icon for a wave value, or '' for one it doesn't know */
export function waveIcon(value) {
  const kind = waveKind(value);
  return kind ? svg(WAVE_PATHS[kind]) : '';
}

/** The icon for a command path name */
export function commandIconSvg(name) {
  return COMMAND_PATHS[name] ? svg(COMMAND_PATHS[name]) : '';
}

const SECTION_WORDS = new Set([...Object.keys(TRIGGER_SCHEMAS), 'loop', 'song', 'variable', 'instrument']);

// Name patterns, first match wins
const COMMAND_RULES = [
  [/^Stop Recording/, 'stop'],
  [/^Start Recording/, 'record'],
  [/^Play or Stop/, 'play'],
  [/^Delete/, 'delete'],
  [/^Save/, 'save'],
  [/^Open/, 'open'],
  [/Share/, 'share'],
  [/^Publish/, 'share'],
  [/^(Help|Syntax)/, 'help'],
  [/MIDI|^Controller/, 'keys'],
  [/^Night/, 'night'],
  [/Text Size|Line Spacing/, 'text'],
  [/^Format/, 'format'],
  [/^Reset/, 'reset'],
  [/^Toggle/, 'view'],
];

/**
 * What marks a palette command: { group } for one that adds a section
 * (the kind's colour, as a square like the colour dots), { icon } for the
 * rest, or null. A command's own `kind` wins over its name.
 */
export function commandKind(command) {
  if (command.kind) return COMMAND_PATHS[command.kind] ? { icon: command.kind } : { group: command.kind };
  const name = command.name || '';
  const made = /^New (\w+)$/.exec(name);
  if (made) {
    const word = made[1].toLowerCase();
    if (COMPONENT_SCHEMAS[word]) return { group: componentGroup(word) };
    if (SECTION_WORDS.has(word)) return { group: 'sections' };
  }
  for (const [pattern, icon] of COMMAND_RULES) if (pattern.test(name)) return { icon };
  return null;
}
