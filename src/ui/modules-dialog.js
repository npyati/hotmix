/**
 * Modules, from inside the instrument (CL-120): a list to search by name,
 * of the modules in instruments saved in this browser and those published
 * on hotmix.studio. Each can be used (a `use` line at the top, the text
 * stays short) or copied in (the block itself, with a `# from` line).
 * Flat and ruled, like Preferences.
 */
import { holdFocus } from './dialog.js';
import { readModules, moduleCopy } from '../dsl/modules.js';
import { closeHelp } from './help.js';
import { closeCheatsheet } from './cheatsheet.js';
import { closePreferences } from './preferences.js';

let dialog = null;
let release = null;
let deps = null;
let query = '';
let community = { state: 'idle', list: [] };
let searchTimer = null;

/**
 * Modules in the saved instruments: [{ name, ref, from, text }]. `ref` is
 * what a use line says (tape-echo.hot names the instrument it's in).
 */
export function localModules(library) {
  const out = [];
  for (const instrument of library.names()) {
    const text = library.get(instrument);
    if (typeof text !== 'string') continue;
    for (const name of readModules(text).modules.keys()) {
      out.push({ name, ref: `${instrument}.hot`, from: instrument, text });
    }
  }
  return out;
}

/** The use line for a module: where it goes, and the line */
export function useLineFor(entry) {
  return entry.version ? `use ${entry.handle}/${entry.name} ${entry.version}` : `use ${entry.ref}`;
}

/**
 * Where a use line goes in a document: after the name line and any
 * comment lines and use lines at the top. Returns { line, text } for the
 * text to insert before line `line` (1-based), or null when it's there.
 */
export function useInsertion(doc, useLine) {
  const lines = doc.split('\n');
  if (lines.some((l) => l.trim() === useLine)) return null;
  let i = 0;
  while (i < lines.length && (/^(name|use)(\s|$)/.test(lines[i]) || /^#/.test(lines[i]))) i++;
  return { line: i + 1, text: useLine };
}

export function setupModulesDialog(app) {
  deps = app;
}

export function closeModulesDialog({ restore = true } = {}) {
  if (!dialog) return;
  dialog.remove();
  dialog = null;
  document.removeEventListener('keydown', onKey);
  release?.({ restore });
  release = null;
}

function onKey(e) {
  if (e.key === 'Escape') closeModulesDialog();
}

const matches = (entry) => !query || `${entry.handle ? `${entry.handle}/` : ''}${entry.name} ${entry.from || ''} ${entry.description || ''}`.toLowerCase().includes(query.toLowerCase());

function row(label, note, actions) {
  const line = document.createElement('div');
  line.className = 'prefs-row modules-row';
  const name = document.createElement('span');
  name.className = 'prefs-label';
  const strong = document.createElement('span');
  strong.className = 'mono';
  strong.textContent = label;
  name.appendChild(strong);
  if (note) {
    const small = document.createElement('span');
    small.className = 'modules-note';
    small.textContent = ` ${note}`;
    name.appendChild(small);
  }
  const controls = document.createElement('span');
  controls.className = 'prefs-controls';
  for (const [text, run] of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', run);
    controls.appendChild(b);
  }
  line.append(name, controls);
  return line;
}

function render() {
  if (!dialog) return;
  const body = dialog.querySelector('.prefs-body');
  body.replaceChildren();

  const mine = localModules(deps.library()).filter(matches);
  const h1 = document.createElement('h3');
  h1.textContent = 'Saved in this browser';
  body.appendChild(h1);
  if (!mine.length) body.appendChild(note(query ? 'None by that name.' : 'None yet: a module starts with a "module" line in any saved instrument.'));
  for (const m of mine) {
    body.appendChild(row(m.name, `in ${m.from}`, [
      ['use', () => { deps.insertUse(useLineFor(m)); closeModulesDialog(); }],
      ['copy', () => { deps.insertCopy(moduleCopy(m.text, m.name, `${m.from}.hot`)); closeModulesDialog(); }],
    ]));
  }

  const h2 = document.createElement('h3');
  h2.textContent = 'On hotmix.studio';
  body.appendChild(h2);
  if (community.state === 'loading') body.appendChild(note('Looking…'));
  else if (community.state === 'error') body.appendChild(note("Can't reach hotmix.studio just now."));
  else {
    const theirs = community.list.filter(matches);
    if (!theirs.length) body.appendChild(note(query ? 'None by that name.' : 'No modules published yet.'));
    for (const m of theirs) {
      const uses = m.uses === 1 ? 'used in 1' : `used in ${m.uses}`;
      body.appendChild(row(`${m.handle}/${m.name}`, [m.description, uses].filter(Boolean).join(' · '), [
        ['use', () => { deps.insertUse(useLineFor(m)); closeModulesDialog(); }],
        ['copy', async () => {
          const text = await deps.moduleText({ kind: 'community', ref: `${m.handle}/${m.name}`, handle: m.handle, name: m.name, version: m.version });
          const copy = text && moduleCopy(text, m.name, `${m.handle}/${m.name} ${m.version}`);
          if (copy) deps.insertCopy(copy);
          closeModulesDialog();
        }],
      ]));
    }
  }
}

function note(text) {
  const p = document.createElement('p');
  p.className = 'modules-empty';
  p.textContent = text;
  return p;
}

function searchCommunity() {
  community = { state: 'loading', list: community.list };
  render();
  deps.search(query).then(
    (list) => { community = { state: 'ok', list }; render(); },
    () => { community = { state: 'error', list: [] }; render(); },
  );
}

export function toggleModulesDialog() {
  if (dialog) {
    closeModulesDialog();
    return;
  }
  closeHelp();
  closeCheatsheet();
  closePreferences();

  dialog = document.createElement('div');
  dialog.id = 'modules';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Modules');

  const header = document.createElement('div');
  header.className = 'cheat-header';
  header.textContent = 'Modules';
  const close = document.createElement('button');
  close.className = 'cheat-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Close modules');
  close.addEventListener('click', () => closeModulesDialog());
  header.appendChild(close);

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'modules-search';
  search.placeholder = 'Find a module by name';
  search.setAttribute('aria-label', 'Find a module by name');
  search.value = query;
  search.addEventListener('input', () => {
    query = search.value.trim();
    render();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(searchCommunity, 250);
  });

  const body = document.createElement('div');
  body.className = 'cheat-body prefs-body';
  dialog.append(header, search, body);
  document.body.appendChild(dialog);
  render();
  searchCommunity();
  document.addEventListener('keydown', onKey);
  release = holdFocus(dialog, () => closeModulesDialog({ restore: false }));
  search.focus();
}
