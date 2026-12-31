/**
 * The commands page and the keyboard map, written from what the app uses:
 * the palette's "New ..." commands come from buildCommands (the schemas),
 * the starters from PRESETS, the shortcuts from the cheatsheet's KEYS.
 * The app's own commands are defined inside src/app.js, so they are
 * listed here by hand; test/docs.test.js fails if the two lists differ.
 */
import { buildCommands } from '../src/editor/palette.js';
import { PRESETS } from '../src/presets.js';
import { KEYS } from '../src/ui/cheatsheet.js';
import { CONTROLLERS } from '../src/controllers/index.js';

// Every command src/app.js adds to the palette, by group, as named there
export const APP_COMMANDS = [
  ['saving and sharing', [
    ['Save Instrument', 'Keep this document in your library in this browser, under its name line (asking for a name if it has none).'],
    ['Save Instrument As…', 'Keep a copy under a new name.'],
    ['Rename Instrument…', 'Rewrite the name line at the top; a saved instrument moves to the new name.'],
    ['Save to File', 'Download this instrument as a .hot file (plain text), named after its name line. Cmd/Ctrl + S, or save in the top bar.'],
    ['Save with Sounds', 'Download a .hotz file: this instrument and the sound files it uses, together, so whoever opens it hears it at once. A .hot file is the text alone.'],
    ['Open File…', 'Open a .hot (or older .mix), .hotz, .txt or DX7 .syx file, or a .zip of sounds. Cmd/Ctrl + O, or open in the file menu. You can also drop one on the page.'],
    ['Rewind…', 'Go back to an earlier state of your instrument, from this session or an earlier one.'],
    ['Open DX7 Patch…', 'Open a DX7 voice or bank (.syx, from Dexed or the M-VAVE FM-1) as oscillators driving each other. You can also drop one on the page. See <a href="./oscillators.html#dx7">opening a DX7 patch</a>.'],
    ['Copy Share Link', 'Copy a link that opens this exact instrument.'],
    ['Publish', 'Publish this instrument at hotmix.studio/i for anyone to play and copy. Opens a new tab; publish in the top bar does the same.'],
    ['Reset to Seed Document', 'Go back to the starting document. Your current one is kept in the library.'],
  ]],
  ['remixing', [
    ['Take Pieces From a File…', 'Open another instrument beside yours and take sections from it.'],
    ['Take Pieces From a Link…', 'Paste a share link and take sections from it.'],
    ['Take Pieces From a Saved Instrument…', 'Take sections from one of your saved instruments.'],
  ]],
  ['loops', [
    ['New Loop', 'Add a loop, or find the one already in the document.'],
    ['Play or Stop Loop', 'Space does the same with the keyboard focused.'],
  ]],
  ['recording', [
    ['Start Recording', 'Record everything HOT MIX plays. The top bar shows the time.'],
    ['Stop Recording & Download', 'Stop and download a compressed audio file.'],
    ['Stop Recording & Download WAV', 'Stop and download full-quality WAV.'],
  ]],
  ['playing', [
    ['Connect MIDI', 'Play from a MIDI keyboard or controller. The browser asks first.'],
    ['Controller', 'Draw your MIDI controller. Click a knob, pad or key to map it.'],
    ['Play Mode', 'The whole window for playing: the controller drawing and the document\'s knobs, pads and keys, with the text hidden. Esc leaves.'],
  ]],
  ['the editor', [
    ['Format Document', 'Tidy indents, spacing and blank lines. Shift + Alt + F.'],
    ['Increase Text Size', 'Larger editor text. Cmd/Ctrl + =.'],
    ['Decrease Text Size', 'Smaller editor text. Cmd/Ctrl + −.'],
    ['Increase Line Spacing', 'More space between lines. Cmd/Ctrl + ].'],
    ['Decrease Line Spacing', 'Less space between lines. Cmd/Ctrl + [.'],
    ['Toggle Top Bar', 'Show or hide the bar along the top.'],
    ['Steady Note', 'Keep a note sounding while you change the sound; run it again to stop. The steady button by the keyboard does the same. See <a href="./keyboard.html#steady">a steady note</a>.'],
    ['Night', 'Light ink on dark paper, or back to day. Also in the view menu.'],
    ['Spread', 'The whole document in columns by type: variables, sound, motion, filters, effects, sections. Click a block to go to it. Cmd/Ctrl + \\; Esc closes.'],
    ['Search', 'Find an instrument or a module, saved in this browser, published on hotmix.studio, or among the starters. Open an instrument or take a copy of it; use a module (one line at the top, pinned to its version) or copy the block in.'],
    ['Samples', 'The sample packs kept in this browser: find a sound, hear it, add it, or tick up to 16 and add them as a kit. See <a href="./oscillators.html#packs">sample packs</a>.'],
    ['Load Sample Pack…', 'Keep a zip of sounds in this browser to pick from. You can also drop one on the page.'],
    ['Load Sample Folder…', 'Keep a folder of sounds in this browser to pick from. You can also drop one on the page.'],
    ['Preferences', 'Your own settings, kept in this browser: night, keyboard octave, MIDI inputs and learned pads, autosave, text size.'],
  ]],
  ['help', [
    ['Help', 'What HOT MIX is and where to start.'],
    ['Syntax Cheatsheet', 'Every component and section on one sheet, with the shortcuts.'],
  ]],
];

// The playing keyboard: four rows, chromatic from C3 on Z (src/app.js keyToNote)
export const KEY_ROWS = ['zxcvbnm,./', 'asdfghjkl;', 'qwertyuiop', '1234567890'];
const NOTE_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
export function keyNotes() {
  const map = {};
  KEY_ROWS.join('').split('').forEach((key, i) => { map[key] = 48 + i; });
  return map;
}
const noteName = (midi) => `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;

const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// An address for a command (#cmd-save-to-file) or a group of them. Never
// the bare name: the app's stylesheet, loaded here too, has #help and #samples
export const slug = (text) => text.replace(/<[^>]+>|&\w+;/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// A row that names a command has its own anchor, so search can land on it
function table(rows, head, cell = esc) {
  return `<table class="docs-table"><thead><tr><th>${head[0]}</th><th>${head[1]}</th></tr></thead><tbody>${
    rows.map(([a, b]) => `<tr${a.startsWith('<strong>') ? ` id="cmd-${slug(a)}"` : ''}><td>${a}</td><td>${cell(b)}</td></tr>`).join('')}</tbody></table>`;
}

export function shortcutsHTML() {
  return table(KEYS.map(([keys, what]) => [`<kbd>${esc(keys)}</kbd>`, what]), ['keys', 'what they do']);
}

export function keyboardHTML() {
  const notes = keyNotes();
  // Bottom row first on screen is the lowest; show the top row first, like a keyboard
  const rows = [...KEY_ROWS].reverse().map((row, r) => `<div class="kb-row kb-row-${r}">${
    row.split('').map((key) => {
      const name = noteName(notes[key]);
      return `<span class="kb-key${name.includes('#') ? ' is-sharp' : ''}"><kbd>${esc(key.toUpperCase())}</kbd><small>${name}</small></span>`;
    }).join('')}</div>`).join('');
  return `<div class="kb-map" role="img" aria-label="Keyboard map: Z is C3, each key one semitone higher, rows continue from Z to slash, A to semicolon, Q to P, then 1 to 0">${rows}</div>`;
}

export function commandsHTML() {
  const fromSchemas = buildCommands([]);
  const groups = APP_COMMANDS.map(([title, rows]) =>
    `<h3 id="group-${slug(title)}">${title}</h3>${table(rows.map(([n, d]) => [`<strong>${esc(n)}</strong>`, d]), ['command', 'what it does'], (html) => html)}`).join(''); // written above, links and all
  const starters = table(PRESETS.map((p) => [`<strong>Open Starter: ${esc(p.name)}</strong>`, p.description || '']), ['command', 'what it opens']);
  const inserts = table(fromSchemas.map((c) => [`<strong>${esc(c.name)}</strong>`, c.description || '']), ['command', 'what it adds']);
  return `
    <h2 id="palette">The command palette</h2>
    <p>Type <kbd>/</kbd> on an empty line, or press <kbd>Cmd/Ctrl + P</kbd> anywhere. Type a few letters to narrow the list, then press <kbd>Enter</kbd>.</p>
    ${groups}
    <h3 id="starters">starters</h3>
    ${starters}
    <h3 id="library">your library</h3>
    ${table([
      ['<strong>Open Instrument: <em>name</em></strong>', 'One for each saved instrument. The current one is saved first.'],
      ['<strong>Delete Instrument: <em>name</em></strong>', 'Remove a saved instrument from the library. The open document stays.'],
    ], ['command', 'what it does'])}
    <h3 id="new">new sections</h3>
    <p>One for every component and section. Each writes the section with its defaults where the cursor is.</p>
    ${inserts}
    <h2 id="shortcuts">Keyboard shortcuts</h2>
    ${shortcutsHTML()}`;
}

/** The controllers HOT MIX can draw (src/controllers/index.js) */
export function controllersHTML() {
  return `<ul>${CONTROLLERS.map((c) => `<li><strong>${esc(c.maker)} ${esc(c.name)}</strong></li>`).join('')}
    <li>Any other device: a plain view with 25 keys, plus a knob or pad for each one you move.</li></ul>`;
}
