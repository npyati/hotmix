/**
 * The Preferences dialog: every personal setting (src/prefs.js) in one
 * place, from the header's "prefs" link or the command palette. Nothing
 * here is the instrument's: the document never holds a preference.
 *
 * preferenceSections() describes what the dialog shows as plain data (and
 * is what the tests read); the dialog draws it and hands each choice to
 * the app's `choose(id, value)`, which applies it where it lives (night to
 * the look, the engine to the sound, a MIDI input to its binding...).
 */
import { holdFocus } from './dialog.js';
import { closeHelp } from './help.js';
import { closeCheatsheet } from './cheatsheet.js';
import { allPrefs, onPrefChange } from '../prefs.js';
import { OCTAVE_RANGE } from './octave.js';

const onOff = [{ value: true, label: 'on' }, { value: false, label: 'off' }];
const signed = (n) => `${n > 0 ? '+' : ''}${n}`;

const countOf = (value) => (Array.isArray(value) ? value.length : value && typeof value === 'object' ? Object.keys(value).length : 0);

/**
 * The dialog's sections: [{ title, rows }]. A row is
 * { id, label, kind: 'choice', options: [{ value, label }], value }
 * or { id, label, kind: 'step', value, text, min, max }
 * or { id, label, kind: 'forget', text }.
 * `devices`: the MIDI inputs connected now, by name.
 */
export function preferenceSections(prefs, { devices = [] } = {}) {
  const sections = [];

  sections.push({
    title: 'look',
    rows: [
      {
        id: 'night', label: 'night', kind: 'choice', value: prefs.night,
        options: [{ value: 'off', label: 'day' }, { value: 'on', label: 'night' }, { value: null, label: 'as the system' }],
      },
      { id: 'topbar', label: 'top bar', kind: 'choice', value: prefs.layout.topbar !== false, options: onOff },
      {
        id: 'sheet', label: 'panes', kind: 'choice', value: prefs.layout.sheet === 'ruled' ? 'ruled' : 'open',
        options: [{ value: 'open', label: 'one sheet' }, { value: 'ruled', label: 'ruled' }],
      },
      { id: 'fontSize', label: 'text size', kind: 'step', value: prefs.editor.fontSize, text: `${prefs.editor.fontSize} px`, min: 8, max: 32 },
      {
        id: 'lineHeight', label: 'line spacing', kind: 'step', value: prefs.editor.lineHeight,
        text: Number(prefs.editor.lineHeight).toFixed(1), min: 1, max: 3,
      },
    ],
  });

  const engines = [{ value: 'synth', label: 'synth' }, { value: 'classic', label: 'classic' }];
  if (prefs.engine === 'new') engines.splice(1, 0, { value: 'new', label: 'new' });
  sections.push({
    title: 'playing',
    rows: [
      { id: 'engine', label: 'engine', kind: 'choice', value: prefs.engine || 'synth', options: engines },
      {
        id: 'octave', label: 'keyboard octave', kind: 'step', value: prefs.octave,
        text: signed(prefs.octave), min: OCTAVE_RANGE.min, max: OCTAVE_RANGE.max,
      },
    ],
  });

  sections.push({
    title: 'document',
    rows: [{ id: 'autosave', label: 'keep in this browser', kind: 'choice', value: prefs.autosave !== false, options: onOff }],
  });

  // Every input connected now, and any turned off that isn't
  const off = new Set(prefs.midiOff);
  const names = [...new Set([...devices, ...prefs.midiOff])].sort((a, b) => a.localeCompare(b));
  const midi = names.map(name => ({
    id: `midi:${name}`, label: devices.includes(name) ? name : `${name} (not connected)`,
    kind: 'choice', value: !off.has(name), options: onOff,
  }));
  for (const [name, pads] of Object.entries(prefs.midiPads)) {
    const n = countOf(pads);
    if (n) midi.push({ id: `pads:${name}`, label: `${name} pads`, kind: 'forget', text: `${n} learned` });
  }
  for (const [name, rec] of Object.entries(prefs.midiKnobs || {})) {
    const n = (rec?.knobs?.length || 0) + (rec?.sliders?.length || 0);
    if (n) midi.push({ id: `knobs:${name}`, label: `${name} knobs`, kind: 'forget', text: `${n} learned` });
  }
  for (const [drawing, learned] of Object.entries(prefs.controllerLearned)) {
    const n = countOf(learned);
    if (n) midi.push({ id: `learned:${drawing}`, label: `${drawing} controls`, kind: 'forget', text: `${n} learned` });
  }
  sections.push({ title: 'MIDI', rows: midi.length ? midi : [{ id: 'midi-none', label: 'no inputs yet', kind: 'note' }] });

  return sections;
}

let dialog = null;
let release = null;
let unlisten = null;
let deps = null; // { choose(id, value), devices() }

function onKey(e) {
  if (e.key === 'Escape') closePreferences();
}

export function closePreferences({ restore = true } = {}) {
  if (!dialog) return;
  dialog.remove();
  dialog = null;
  document.removeEventListener('keydown', onKey);
  unlisten?.();
  unlisten = null;
  release?.({ restore });
  release = null;
}

function button(text, onClick, { pressed, disabled, label } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  if (disabled) b.disabled = true;
  if (label) b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

function render() {
  if (!dialog) return;
  const body = dialog.querySelector('.prefs-body');
  const focusedId = document.activeElement?.closest?.('.prefs-row')?.dataset.id;
  body.replaceChildren();
  for (const section of preferenceSections(allPrefs(), { devices: deps.devices() })) {
    const h = document.createElement('h3');
    h.textContent = section.title;
    body.appendChild(h);
    for (const row of section.rows) {
      const line = document.createElement('div');
      line.className = 'prefs-row';
      line.dataset.id = row.id;
      const name = document.createElement('span');
      name.className = 'prefs-label';
      name.textContent = row.label;
      line.appendChild(name);
      const controls = document.createElement('span');
      controls.className = 'prefs-controls';
      if (row.kind === 'choice') {
        controls.setAttribute('role', 'group');
        controls.setAttribute('aria-label', row.label);
        for (const option of row.options) {
          controls.appendChild(button(option.label, () => deps.choose(row.id, option.value), { pressed: option.value === row.value }));
        }
      } else if (row.kind === 'step') {
        controls.appendChild(button('−', () => deps.choose(row.id, -1), { disabled: row.value <= row.min, label: `${row.label} down` }));
        const value = document.createElement('span');
        value.className = 'prefs-value';
        value.textContent = row.text;
        controls.appendChild(value);
        controls.appendChild(button('+', () => deps.choose(row.id, 1), { disabled: row.value >= row.max, label: `${row.label} up` }));
      } else if (row.kind === 'forget') {
        const value = document.createElement('span');
        value.className = 'prefs-value';
        value.textContent = row.text;
        controls.appendChild(value);
        controls.appendChild(button('forget', () => deps.choose(row.id)));
      }
      line.appendChild(controls);
      body.appendChild(line);
    }
  }
  // Keep focus on the row that was just changed
  if (focusedId) {
    const row = [...body.querySelectorAll('.prefs-row')].find(r => r.dataset.id === focusedId);
    (row?.querySelector('[aria-pressed="true"]') || row?.querySelector('button:not([disabled])'))?.focus();
  }
}

/** Redraw if open (a MIDI device came or went) */
export function refreshPreferences() {
  setTimeout(render, 0);
}

export function setupPreferences(app) {
  deps = app;
}

export function togglePreferences() {
  if (dialog) {
    closePreferences();
    return;
  }
  // One dialog at a time
  closeHelp();
  closeCheatsheet();

  dialog = document.createElement('div');
  dialog.id = 'preferences';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Preferences');

  const header = document.createElement('div');
  header.className = 'cheat-header';
  header.textContent = 'Preferences';
  const close = document.createElement('button');
  close.className = 'cheat-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Close preferences');
  close.addEventListener('click', () => closePreferences());
  header.appendChild(close);

  const body = document.createElement('div');
  body.className = 'cheat-body prefs-body';
  dialog.append(header, body);
  document.body.appendChild(dialog);
  render();

  // Redrawn after the click that changed it has finished: drawn at once,
  // the clicked button would be gone and the click would count as outside
  let pending = null;
  unlisten = onPrefChange(() => {
    clearTimeout(pending);
    pending = setTimeout(render, 0);
  });
  document.addEventListener('keydown', onKey);
  release = holdFocus(dialog, () => closePreferences({ restore: false }));
}
