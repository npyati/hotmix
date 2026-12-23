/**
 * Spread (Nick, Dec 20: "a way to temporarily give the whole space to the
 * document, in columns by type, so you can get a feel for what everything
 * is"). Everything below the header, the keyboard strip aside, becomes the
 * document's top-level blocks in columns: variables, sound, motion,
 * filters, effects, sections. Each block is shown as written, comments and
 * all. It only reads the text: clicking a block closes the spread and puts
 * the cursor on that block's header.
 *
 * The header's "spread" link, the command palette and Cmd/Ctrl-\ open and
 * close it; Esc closes it.
 */
import { COMPONENT_SCHEMAS, ComponentRole } from '../dsl/schemas.js';
import { topBlocks, masterSlot } from '../editor/component-drop.js';

export const SPREAD_COLUMNS = [
  { id: 'variables', title: 'variables' },
  { id: 'sound', title: 'sound' },
  { id: 'motion', title: 'motion' },
  { id: 'filters', title: 'filters' },
  { id: 'effects', title: 'effects' },
  { id: 'sections', title: 'sections' },
];

/** Which column a block goes in, by the first word of its header */
export function spreadColumnOf(keyword) {
  if (keyword === 'variable') return 'variables';
  if (keyword === 'instrument') return 'sound';
  const schema = COMPONENT_SCHEMAS[keyword];
  if (schema?.role === ComponentRole.SOURCE) return 'sound';
  if (schema?.role === ComponentRole.MODULATOR) return 'motion';
  if (schema?.role === ComponentRole.PROCESSOR) return masterSlot(keyword) === 'filter' ? 'filters' : 'effects';
  // master, play, bass, key, note, pad, cc, display, loop, song, and
  // anything the parser doesn't know yet
  return 'sections';
}

/**
 * The document's top-level blocks in columns: [{ id, title, blocks }],
 * empty columns left out. A block is { header, text }: the 0-based line of
 * its header, and its lines as written (the comments directly above it,
 * and those inside it, included).
 */
export function spreadColumns(docText) {
  const lines = docText.split('\n');
  const byColumn = new Map(SPREAD_COLUMNS.map(c => [c.id, []]));
  for (const block of topBlocks(lines)) {
    const keyword = lines[block.header].trim().split(/\s+/)[0];
    byColumn.get(spreadColumnOf(keyword)).push({
      header: block.header,
      text: lines.slice(block.start, block.end + 1).join('\n'),
    });
  }
  return SPREAD_COLUMNS
    .map(c => ({ ...c, blocks: byColumn.get(c.id) }))
    .filter(c => c.blocks.length);
}

let root = null;
let deps = null; // { getText(), goToLine(line) }

export function spreadOpen() {
  return !!root;
}

export function setupSpread(app) {
  deps = app;
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === '\\') {
      e.preventDefault();
      toggleSpread();
    } else if (e.key === 'Escape' && root && !document.querySelector('[role="dialog"], #command-modal:not(.hidden)')) {
      e.preventDefault();
      closeSpread();
    }
  }, true);
}

export function closeSpread({ focusEditor = true } = {}) {
  if (!root) return;
  root.remove();
  root = null;
  delete document.documentElement.dataset.spread;
  document.querySelector('.topbar-links [data-action="spread"]')?.setAttribute('aria-pressed', 'false');
  window.dispatchEvent(new Event('resize'));
  if (focusEditor) deps?.focus?.();
}

export function toggleSpread() {
  if (root) closeSpread();
  else openSpread();
}

export function openSpread() {
  if (root || !deps) return;
  root = document.createElement('section');
  root.id = 'spread';
  root.setAttribute('aria-label', 'The document, spread out by type');
  for (const column of spreadColumns(deps.getText())) {
    const col = document.createElement('div');
    col.className = 'spread-column';
    col.dataset.column = column.id;
    const h = document.createElement('h2');
    h.className = 'spread-title';
    h.textContent = column.title;
    const list = document.createElement('div');
    list.className = 'spread-blocks';
    for (const block of column.blocks) {
      const pre = document.createElement('pre');
      pre.className = 'spread-block';
      pre.tabIndex = 0;
      // A line by itself, so a long one wraps under its own indent
      for (const text of block.text.split('\n')) {
        const line = document.createElement('span');
        line.className = 'spread-line';
        const indent = text.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length;
        line.style.paddingLeft = `${indent + 2}ch`;
        line.textContent = text.trimStart() || ' ';
        pre.appendChild(line);
      }
      pre.title = 'Go to this in the document';
      const go = () => {
        closeSpread({ focusEditor: false });
        deps.goToLine(block.header);
      };
      pre.addEventListener('click', go);
      pre.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); go(); }
      });
      list.appendChild(pre);
    }
    col.append(h, list);
    root.appendChild(col);
  }
  if (!root.children.length) {
    const empty = document.createElement('p');
    empty.className = 'spread-empty';
    empty.textContent = 'nothing written yet';
    root.appendChild(empty);
  }
  // Right under the header: everything below it but the keyboard strip gives way
  const header = document.querySelector('.topbar');
  if (header) header.after(root);
  else document.body.prepend(root);
  document.documentElement.dataset.spread = '';
  document.querySelector('.topbar-links [data-action="spread"]')?.setAttribute('aria-pressed', 'true');
  root.querySelector('.spread-block')?.focus({ preventScroll: true });
}
