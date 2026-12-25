/**
 * `locked` under any section makes the section read-only in the editor
 * (CL-120, Nick: "locked ... should be a flag that can work on any
 * document element"): typing, pasting, deleting and the panel's own edits
 * can't touch its lines until the word is removed. The `locked` line itself
 * stays editable, so taking the word away is how it opens again. A new
 * document (another instrument, a share link, Claude's edits) is never
 * held back: only edits made by hand or from the panel are.
 */
import { EditorState } from '@codemirror/state';
import { EditorView, Decoration } from '@codemirror/view';
import { StateField } from '@codemirror/state';
import { uiEditAnnotation } from './editor.js';

const indentOf = (text) => /^(\s*)/.exec(text)[1].replace(/\t/g, '  ').length;
const blank = (text) => text.trim() === '' || /^\s*#/.test(text);

/**
 * Every locked section in a document: [{ from, to, word }] in line numbers
 * (1-based, inclusive), `word` being the `locked` line.
 */
export function lockedSections(doc) {
  const lines = typeof doc === 'string' ? doc.split('\n') : Array.from({ length: doc.lines }, (_, i) => doc.line(i + 1).text);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].replace(/\s#(\s|$).*$/, '').trim() !== 'locked') continue;
    const indent = indentOf(lines[i]);
    if (indent === 0) continue;
    // The section it's under: the nearest line above that's further out
    let head = i - 1;
    while (head >= 0 && (blank(lines[head]) || indentOf(lines[head]) >= indent)) head--;
    if (head < 0) continue;
    const base = indentOf(lines[head]);
    let end = head + 1;
    while (end < lines.length && (blank(lines[end]) || indentOf(lines[end]) > base)) end++;
    while (end > head + 1 && blank(lines[end - 1])) end--;
    out.push({ from: head + 1, to: end, word: i + 1 });
  }
  return out;
}

/** Whether a change from `from` to `to` (positions) lands in a locked section */
export function touchesLocked(doc, sections, from, to) {
  for (const s of sections) {
    const start = doc.line(s.from).from;
    const end = doc.line(s.to).to;
    if (to < start || from > end) continue;
    const word = doc.line(s.word);
    // Only the word's own line: removing it unlocks
    if (from >= word.from && to <= word.to) continue;
    // An edit right at the section's edges (a new line typed after it) is fine
    if (from === to && (to === end || from === start)) continue;
    return true;
  }
  return false;
}

const lockedLine = Decoration.line({ class: 'cm-locked-line' });

const lockedField = StateField.define({
  create: (state) => lockedSections(state.doc),
  update: (value, tr) => (tr.docChanged ? lockedSections(tr.newDoc) : value),
  provide: (field) => EditorView.decorations.compute([field], (state) => {
    const ranges = [];
    for (const s of state.field(field)) {
      for (let n = s.from; n <= s.to; n++) if (n !== s.word) ranges.push(lockedLine.range(state.doc.line(n).from));
    }
    return Decoration.set(ranges, true);
  }),
});

const byHand = (tr) => tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move')
  || tr.isUserEvent('drop') || !!tr.annotation(uiEditAnnotation);

const lockFilter = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !byHand(tr)) return tr;
  const sections = tr.startState.field(lockedField, false) ?? lockedSections(tr.startState.doc);
  if (!sections.length) return tr;
  let blocked = false;
  tr.changes.iterChangedRanges((fromA, toA) => {
    if (!blocked && touchesLocked(tr.startState.doc, sections, fromA, toA)) blocked = true;
  });
  return blocked ? [] : tr;
});

const lockedTheme = EditorView.theme({
  '.cm-locked-line': { color: 'var(--text-muted)' },
});

export const lockedExtension = [lockedField, lockFilter, lockedTheme];
