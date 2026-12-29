/**
 * Search, from inside the instrument (CL-125): one box that finds both
 * instruments and modules, saved in this browser, published on
 * hotmix.studio, or among the starters. An instrument opens, or opens as a
 * copy (with a `# from` line if it's published). A module can be used (a
 * `use` line at the top, the text stays short) or copied in (the block
 * itself, with a `# from` line). Flat and ruled, like Preferences.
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
let asking = 0;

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

/** What's saved here, by name: each instrument, then the modules in it */
export function localEntries(library) {
  const modules = localModules(library);
  return [...library.names()].sort((a, b) => a.localeCompare(b)).flatMap((name) => [
    { kind: 'instrument', name },
    ...modules.filter((m) => m.from === name).map((m) => ({ kind: 'module', ...m })),
  ]);
}

/**
 * A published text, to change: its `# from` line names the one it's copied
 * from, in place of any it had, so the family tree gets the right parent.
 * The site's "Copy to my instrument" does the same (home/worker/ids.js).
 */
export function copyOfPublished(text, id) {
  const lines = text.split('\n').filter((l) => !/^#\s*from\s+(?:https?:\/\/)?hotmix\.studio\/i\//i.test(l.trim()));
  lines.splice(/^# HOT MIX release \d+$/i.test(lines[0]?.trim() ?? '') ? 1 : 0, 0, `# from hotmix.studio/i/${id}`);
  return lines.join('\n');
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

export function setupSearchDialog(app) {
  deps = app;
}

export function closeSearchDialog({ restore = true } = {}) {
  if (!dialog) return;
  dialog.remove();
  dialog = null;
  document.removeEventListener('keydown', onKey);
  release?.({ restore });
  release = null;
}

function onKey(e) {
  if (e.key === 'Escape') closeSearchDialog();
}

const matches = (entry) => !query || `${entry.handle ? `${entry.handle}/` : ''}${entry.name} ${entry.from || ''} ${entry.description || ''} ${entry.kind}`.toLowerCase().includes(query.toLowerCase());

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

const heading = (text) => {
  const h = document.createElement('h3');
  h.textContent = text;
  return h;
};

/** Do it and close: the dialog's buttons */
const then = (run) => () => { closeSearchDialog(); run(); };

/** A published text by its id, or null after saying it couldn't be had */
async function published(id) {
  try {
    const text = await deps.textOf({ kind: 'id', id, ref: `hotmix.studio/i/${id}` });
    if (text) return text;
  } catch (e) { /* said below */ }
  deps.say("Can't reach hotmix.studio just now.");
  return null;
}

function hereRow(entry) {
  if (entry.kind === 'module') {
    return row(entry.name, `module in ${entry.from}`, [
      ['use', then(() => deps.insertUse(useLineFor(entry)))],
      ['copy', then(() => deps.insertCopy(moduleCopy(entry.text, entry.name, `${entry.from}.hot`)))],
    ]);
  }
  return row(entry.name, 'instrument', [
    ['open', then(() => deps.openSaved(entry.name))],
    ['copy', then(() => deps.copySaved(entry.name))],
  ]);
}

function publishedRow(entry) {
  if (entry.kind === 'module') {
    const uses = entry.uses === 1 ? 'used in 1' : `used in ${entry.uses}`;
    return row(`${entry.handle}/${entry.name}`, ['module', entry.description, uses].filter(Boolean).join(' · '), [
      ['use', then(() => deps.insertUse(useLineFor(entry)))],
      ['copy', then(async () => {
        const text = await published(entry.version);
        const copy = text && moduleCopy(text, entry.name, `${entry.handle}/${entry.name} ${entry.version}`);
        if (copy) deps.insertCopy(copy);
      })],
    ]);
  }
  const made = entry.made ? `${entry.made} made from it` : '';
  return row(entry.name, ['instrument', entry.description, `by ${entry.handle}`, made].filter(Boolean).join(' · '), [
    ['open', then(async () => {
      const text = await published(entry.version);
      if (text) deps.openPublished(entry, text);
    })],
    ['copy', then(async () => {
      const text = await published(entry.version);
      if (text) deps.openPublished(entry, copyOfPublished(text, entry.version));
    })],
  ]);
}

function render() {
  if (!dialog) return;
  const body = dialog.querySelector('.prefs-body');
  body.replaceChildren();

  body.appendChild(heading('Saved in this browser'));
  const mine = localEntries(deps.library()).filter(matches);
  if (!mine.length) body.appendChild(note(query ? 'Nothing by that name.' : 'Nothing yet: save an instrument and it is here, with any modules in it.'));
  for (const entry of mine) body.appendChild(hereRow(entry));

  body.appendChild(heading('On hotmix.studio'));
  if (community.state === 'loading' && !community.list.length) body.appendChild(note('Looking…'));
  else if (community.state === 'error') body.appendChild(note("Can't reach hotmix.studio just now."));
  else {
    // While the answer to the newest letters is on its way, what's here is
    // narrowed by them
    const theirs = community.state === 'loading' ? community.list.filter(matches) : community.list;
    if (!theirs.length) body.appendChild(note(community.state === 'loading' ? 'Looking…' : query ? 'Nothing by that name.' : 'Nothing published yet.'));
    for (const entry of theirs) body.appendChild(publishedRow(entry));
  }

  const starters = deps.starters().map((s) => ({ kind: 'instrument', ...s })).filter(matches);
  if (starters.length) body.appendChild(heading('Starters'));
  for (const s of starters) {
    body.appendChild(row(s.name, ['instrument', s.description].filter(Boolean).join(' · '), [['open', then(() => deps.openStarter(s.name))]]));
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
  // Only the newest question's answer counts: they can land out of order
  const asked = ++asking;
  deps.search(query).then(
    (list) => { if (asked === asking) { community = { state: 'ok', list }; render(); } },
    () => { if (asked === asking) { community = { state: 'error', list: [] }; render(); } },
  );
}

export function toggleSearchDialog() {
  if (dialog) {
    closeSearchDialog();
    return;
  }
  closeHelp();
  closeCheatsheet();
  closePreferences();

  dialog = document.createElement('div');
  dialog.id = 'search';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Search');

  const header = document.createElement('div');
  header.className = 'cheat-header';
  header.textContent = 'Search';
  const close = document.createElement('button');
  close.className = 'cheat-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Close search');
  close.addEventListener('click', () => closeSearchDialog());
  header.appendChild(close);

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'modules-search';
  search.placeholder = 'Find an instrument or a module';
  search.setAttribute('aria-label', 'Find an instrument or a module');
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
  release = holdFocus(dialog, () => closeSearchDialog({ restore: false }));
  search.focus();
}
