/**
 * The phone's write bar (Nick, Dec 24: "On mobile web/write we need the ia
 * writer style controls that let us add elements"). A row along the bottom
 * of write mode, which sits on top of the on-screen keyboard (the page is
 * the height that's visible above it, src/ui/layout.js), as in the iPhone
 * app's write mode:
 *
 * - the keys a phone keyboard hides: indent, outdent, =, [ ], #
 * - then what can be written at the cursor, read the same way as the
 *   desktop palette (src/editor/palette-context.js): outside a block, each
 *   kind of section and component; in a block, the settings it hasn't
 *   written; after a setting's name, the values that fit.
 *
 * A tap writes it at the cursor. Buttons don't take focus, so the
 * keyboard stays up.
 */
import { paletteContext } from '../editor/palette-context.js';
import { kindGroups, writeItem } from './tray.js';

const INDENT = '  ';

/** The keys before the cursor's items: [label, aria-label, edit(view)] */
const KEYS = [
  ['⇥', 'Indent the line', (view) => indent(view, +1)],
  ['⇤', 'Outdent the line', (view) => indent(view, -1)],
  ['=', 'Equals', (view) => typeAt(view, ' = ')],
  ['[ ]', 'A range', (view) => typeAt(view, '[]', 1)],
  ['#', 'A comment', (view) => typeAt(view, '# ')],
];

function typeAt(view, text, back = 0) {
  const { from, to } = view.state.selection.main;
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length - back }, userEvent: 'input.type' });
  view.focus();
}

/** Indent (+1) or outdent (-1) the cursor's line by two spaces */
export function indentChange(lineText, lineFrom, dir) {
  if (dir > 0) return { from: lineFrom, insert: INDENT };
  const lead = /^ {1,2}/.exec(lineText);
  return lead ? { from: lineFrom, to: lineFrom + lead[0].length, insert: '' } : null;
}

function indent(view, dir) {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const change = indentChange(line.text, line.from, dir);
  if (change) view.dispatch({ changes: change, userEvent: dir > 0 ? 'input.indent' : 'delete.dedent' });
  view.focus();
}

/** What the bar offers at the cursor: [{ label, item }] (item for writeItem) */
export function barItems(text, head) {
  const ctx = paletteContext(text, head);
  const groups = ctx.kind === 'top' ? kindGroups() : (ctx.groups || []);
  const out = [];
  for (const g of groups) {
    for (const item of g.items) {
      if (['take', 'close-source'].includes(item.act.type)) continue;
      out.push({ label: item.label, item });
    }
  }
  return out;
}

/**
 * @param {HTMLElement} host - where the bar goes (write mode's pane)
 * @param {() => import('@codemirror/view').EditorView} getView
 * @returns {{ refresh(): void }} refresh when the text or the cursor changes
 */
export function initWriteBar(host, getView) {
  const bar = document.createElement('div');
  bar.className = 'write-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Write: keys, and what can be added at the cursor');
  const keys = document.createElement('div');
  keys.className = 'write-bar-keys';
  const items = document.createElement('div');
  items.className = 'write-bar-items';
  bar.append(keys, items);
  host.append(bar);

  // A press mustn't move focus off the text (the keyboard would fold away)
  bar.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });

  for (const [label, aria, edit] of KEYS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', aria);
    b.addEventListener('click', () => { const view = getView(); if (view) edit(view); });
    keys.append(b);
  }

  let offered = [];
  let shown = null;
  function update() {
    const view = getView();
    if (!view) return;
    offered = barItems(view.state.doc.toString(), view.state.selection.main.head);
    const key = offered.map(o => o.label).join('\n');
    if (key === shown) return;
    shown = key;
    items.replaceChildren(...offered.map(({ label }, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.dataset.i = String(i);
      return b;
    }));
    items.scrollLeft = 0;
  }
  items.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    const view = getView();
    const entry = b && offered[Number(b.dataset.i)];
    if (entry && view) writeItem(view, entry.item);
  });

  let timer = null;
  function refresh() {
    clearTimeout(timer);
    timer = setTimeout(update, 60);
  }
  update();
  return { refresh };
}
