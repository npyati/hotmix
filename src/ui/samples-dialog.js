/**
 * Sample packs, from inside the instrument: the packs kept in this browser
 * (src/engine/packs.js), their folders, and a line to search by name. A
 * sound can be heard, added as a sample, or ticked with others and added as
 * a kit, one on each note. Flat and ruled, like Modules.
 */
import { holdFocus } from './dialog.js';
import { fileOf, folderOf } from '../engine/packs.js';
import { KIT_SIZE } from '../kit.js';
import { closeHelp } from './help.js';
import { closeCheatsheet } from './cheatsheet.js';
import { closePreferences } from './preferences.js';
import { closeModulesDialog } from './modules-dialog.js';

/** Most sounds listed at once under one heading */
const MOST = 200;
/** A pack this small shows its sounds with its folders open */
const FEW = 40;

let dialog = null;
let release = null;
let deps = null;
let packs = [];
let state = 'loading';
let query = '';
let ticked = []; // [{ key, sound }], in the order ticked
const open = new Map(); // pack id or `id|folder` -> whether it's open
let editing = null; // { id, what: 'rename' | 'remove' }
let said = '';

export const sizeText = (bytes) => (bytes >= 1024 * 1024
  ? `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A pack's sounds by folder: [{ folder, sounds }], those at the top first */
export function byFolder(sounds) {
  const folders = new Map();
  for (const sound of sounds) {
    const folder = folderOf(sound.path);
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push(sound);
  }
  const order = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  return [...folders].sort(([a], [b]) => order(a, b))
    .map(([folder, list]) => ({ folder, sounds: list.sort((a, b) => order(a.path, b.path)) }));
}

/** The sounds whose path holds every word looked for */
export function matching(sounds, words) {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  return sounds.filter(s => wanted.every(w => s.path.toLowerCase().includes(w)));
}

export function setupSamplesDialog(app) {
  deps = app;
}

export function closeSamplesDialog({ restore = true } = {}) {
  if (!dialog) return;
  deps.quiet();
  dialog.remove();
  dialog = null;
  editing = null;
  document.removeEventListener('keydown', onKey);
  release?.({ restore });
  release = null;
}

function onKey(e) {
  if (e.key !== 'Escape') return;
  if (editing) { editing = null; draw(); } else closeSamplesDialog();
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(text, run, { label, disabled, id } = {}) {
  const b = element('button', '', text);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  if (disabled) b.disabled = true;
  b.dataset.id = id ?? label ?? text;
  b.addEventListener('click', run);
  return b;
}

function row(name, controls, className = '') {
  const line = element('div', `prefs-row ${className}`.trim());
  const right = element('span', 'prefs-controls');
  right.append(...controls);
  line.append(name, right);
  return line;
}

/** A name that opens and closes what's under it */
function opener(key, text, note, isOpen) {
  const b = element('button', 'samples-open');
  b.type = 'button';
  b.dataset.id = `open ${key}`;
  b.setAttribute('aria-expanded', String(isOpen));
  b.append(element('span', '', text), element('span', 'modules-note', ` ${note}`));
  b.addEventListener('click', () => { open.set(key, !isOpen); draw(); });
  return b;
}

function soundRow(pack, sound, inSearch) {
  const key = `${pack.id}|${sound.path}`;
  const at = ticked.findIndex(t => t.key === key);
  const file = fileOf(sound.path);
  const label = element('label', 'prefs-label samples-sound');
  const box = element('input');
  box.type = 'checkbox';
  box.checked = at >= 0;
  box.disabled = at < 0 && ticked.length >= KIT_SIZE;
  box.dataset.id = `tick ${key}`;
  box.addEventListener('change', () => {
    said = '';
    if (box.checked) ticked.push({ key, sound });
    else ticked = ticked.filter(t => t.key !== key);
    draw();
  });
  label.append(box, element('span', 'mono', file));
  const note = at >= 0 ? deps.kitNotes(ticked.length)[at] : inSearch ? [pack.name, folderOf(sound.path)].filter(Boolean).join(' / ') : '';
  if (note) label.append(element('span', 'modules-note', note));
  return row(label, [
    button('play', () => run(() => deps.play(sound)), { label: `Play ${file}`, id: `play ${key}` }),
    button('add', () => run(async () => { await deps.add(sound); closeSamplesDialog(); }), { label: `Add ${file}`, id: `add ${key}` }),
  ], 'samples-row');
}

function soundRows(pack, sounds, inSearch = false) {
  const rows = sounds.slice(0, MOST).map(s => soundRow(pack, s, inSearch));
  if (sounds.length > MOST) rows.push(element('p', 'modules-empty', `and ${sounds.length - MOST} more: search to find them`));
  return rows;
}

function packRows(pack) {
  const isOpen = open.get(pack.id) ?? packs.length === 1;
  const size = pack.sounds.reduce((sum, s) => sum + s.size, 0);
  const rows = [];
  if (editing?.id === pack.id && editing.what === 'rename') {
    const input = element('input', 'samples-name');
    input.value = pack.name;
    input.dataset.id = 'rename';
    input.setAttribute('aria-label', `New name for ${pack.name}`);
    const save = () => run(async () => { await deps.rename(pack.id, input.value); editing = null; await refresh(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    rows.push(row(input, [button('save', save), button('cancel', () => { editing = null; draw(); })], 'samples-pack'));
  } else if (editing?.id === pack.id) {
    rows.push(row(element('span', 'prefs-label', `Remove ${pack.name}? Documents that use its sounds keep them.`), [
      button('remove', () => run(async () => {
        await deps.remove(pack.id);
        ticked = ticked.filter(t => !t.key.startsWith(`${pack.id}|`));
        editing = null;
        await refresh();
      })),
      button('keep', () => { editing = null; draw(); }),
    ], 'samples-pack'));
  } else {
    rows.push(row(opener(pack.id, pack.name, `${plural(pack.sounds.length, 'sound')}, ${sizeText(size)}`, isOpen), [
      button('rename', () => { editing = { id: pack.id, what: 'rename' }; draw('rename'); }, { label: `Rename ${pack.name}` }),
      button('remove', () => { editing = { id: pack.id, what: 'remove' }; draw('keep'); }, { label: `Remove ${pack.name}` }),
    ], 'samples-pack'));
  }
  if (!isOpen) return rows;
  const folders = byFolder(pack.sounds);
  for (const { folder, sounds } of folders) {
    if (folder) {
      const key = `${pack.id}|${folder}`;
      const folderOpen = open.get(key) ?? (pack.sounds.length <= FEW || folders.length === 1);
      rows.push(row(opener(key, folder, String(sounds.length), folderOpen), [], 'samples-folder'));
      if (!folderOpen) continue;
    }
    rows.push(...soundRows(pack, sounds));
  }
  return rows;
}

// Something that can fail: say why, here
async function run(work) {
  said = '';
  try {
    await work();
  } catch (e) {
    said = e?.message || "that didn't work";
    draw();
  }
}

// (after the click that asked for it: what was clicked is replaced, and a
// click on something no longer here would count as one outside)
let drawing = null;
function draw(focusOn) {
  clearTimeout(drawing);
  drawing = setTimeout(() => render(focusOn), 0);
}

function render(focusOn) {
  if (!dialog) return;
  const focused = focusOn ?? (dialog.contains(document.activeElement) ? document.activeElement.dataset.id : undefined);
  const body = dialog.querySelector('.prefs-body');
  const top = body.scrollTop;
  const rows = [];
  if (state === 'loading') rows.push(element('p', 'modules-empty', 'Looking…'));
  else if (state === 'error') rows.push(element('p', 'modules-empty', "This browser isn't letting the page keep files, so packs can't be kept here."));
  else if (!packs.length) rows.push(element('p', 'modules-empty', 'No packs yet. Load a zip or a folder of sounds, or drop one on the page. Packs stay in this browser; nothing is uploaded.'));
  else if (query) {
    const found = packs.flatMap(pack => matching(pack.sounds, query).map(sound => ({ pack, sound })));
    if (!found.length) rows.push(element('p', 'modules-empty', 'No sound by that name.'));
    for (const { pack, sound } of found.slice(0, MOST)) rows.push(soundRow(pack, sound, true));
    if (found.length > MOST) rows.push(element('p', 'modules-empty', `and ${found.length - MOST} more: add a word to narrow them down`));
  } else for (const pack of packs) rows.push(...packRows(pack));
  body.replaceChildren(...rows);
  body.scrollTop = top;

  const foot = dialog.querySelector('.samples-foot');
  const notes = deps.kitNotes(ticked.length);
  const words = said || (ticked.length
    ? `${ticked.length} ticked: ${notes[0]}${notes.length > 1 ? ` to ${notes.at(-1)}` : ''}${ticked.length >= KIT_SIZE ? ' (a kit is full)' : ''}`
    : `Tick up to ${KIT_SIZE} sounds to add them as a kit, one on each note.`);
  const right = element('span', 'prefs-controls');
  if (ticked.length) {
    right.append(
      button('clear', () => { ticked = []; draw(); }),
      button('add as kit', () => run(async () => {
        await deps.addKit(ticked.map(t => t.sound));
        ticked = [];
        closeSamplesDialog();
      })),
    );
  }
  const status = element('span', 'modules-note', words);
  status.setAttribute('role', 'status');
  foot.replaceChildren(status, right);

  if (focused) {
    const again = [...dialog.querySelectorAll('[data-id]')].find(el => el.dataset.id === focused);
    if (again && again !== document.activeElement) again.focus({ preventScroll: true });
    if (focusOn === 'rename') again?.select?.();
  }
}

async function refresh() {
  try {
    packs = await deps.packs();
    state = 'ok';
  } catch (e) {
    packs = [];
    state = 'error';
  }
  draw();
}

/** Redraw if open: a pack was loaded (opened out, if `id` says which) */
export function refreshSamplesDialog(id) {
  if (id) { open.set(id, true); query = ''; }
  if (!dialog) return;
  if (id) dialog.querySelector('.modules-search').value = '';
  refresh();
}

/** Say how a load is going, if open */
export function sayInSamples(text) {
  said = text;
  if (dialog) draw();
}

export function openSamplesDialog() {
  if (!dialog) toggleSamplesDialog();
}

export function toggleSamplesDialog() {
  if (dialog) {
    closeSamplesDialog();
    return;
  }
  closeHelp();
  closeCheatsheet();
  closePreferences();
  closeModulesDialog();

  dialog = element('div');
  dialog.id = 'samples';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Samples');

  const header = element('div', 'cheat-header', 'Samples');
  const close = element('button', 'cheat-close', '✕');
  close.setAttribute('aria-label', 'Close samples');
  close.addEventListener('click', () => closeSamplesDialog());
  header.appendChild(close);

  const search = element('input', 'modules-search');
  search.type = 'search';
  search.placeholder = 'Find a sound by name';
  search.setAttribute('aria-label', 'Find a sound by name');
  search.value = query;
  search.dataset.id = 'search';
  search.addEventListener('input', () => { query = search.value.trim(); draw(); });

  const load = element('div', 'samples-load prefs-controls');
  load.append(button('load a zip', () => deps.loadZip()), button('load a folder', () => deps.loadFolder()));

  dialog.append(header, search, load, element('div', 'cheat-body prefs-body'), element('div', 'samples-foot'));
  document.body.appendChild(dialog);
  said = '';
  render();
  refresh();
  document.addEventListener('keydown', onKey);
  release = holdFocus(dialog, () => closeSamplesDialog({ restore: false }));
  search.focus();
}
