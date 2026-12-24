/**
 * Folding by indentation: a line with indented lines under it gets a marker
 * in the gutter; clicking it hides those lines behind a count. Folding is a
 * view of the text only, never a change to it.
 */
import { foldService, foldGutter, codeFolding, foldKeymap } from '@codemirror/language';
import { keymap } from '@codemirror/view';

const indentOf = (text) => text.match(/^ */)[0].length;
const blank = (text) => text.trim() === '';

/**
 * The lines under line `n` (1-based) that are indented past it, as
 * { first, last } line numbers, or null when there are none. Blank lines
 * inside the block belong to it; trailing ones don't.
 * @param {(n: number) => string} lineText
 * @param {number} lineCount
 * @param {number} n
 */
export function nestedRange(lineText, lineCount, n) {
  const head = lineText(n);
  if (blank(head)) return null;
  const indent = indentOf(head);
  let last = 0;
  for (let i = n + 1; i <= lineCount; i++) {
    const text = lineText(i);
    if (blank(text)) continue;
    if (indentOf(text) <= indent) break;
    last = i;
  }
  return last ? { first: n + 1, last } : null;
}

const indentFold = foldService.of((state, from) => {
  const line = state.doc.lineAt(from);
  const range = nestedRange((i) => state.doc.line(i).text, state.doc.lines, line.number);
  if (!range) return null;
  return { from: line.to, to: state.doc.line(range.last).to };
});

/** Text of the placeholder for a fold hiding `count` lines */
export const hiddenLabel = (count) => `${count} line${count === 1 ? '' : 's'}`;

function marker(open) {
  const span = document.createElement('span');
  span.className = 'cm-fold-marker';
  span.textContent = open ? '▾' : '▸';
  span.title = open ? 'Fold the lines under this one' : 'Show the hidden lines';
  return span;
}

export const foldExtension = [
  indentFold,
  codeFolding({
    preparePlaceholder: (state, range) =>
      state.doc.lineAt(range.to).number - state.doc.lineAt(range.from).number,
    placeholderDOM(view, onclick, count) {
      const span = document.createElement('span');
      span.className = 'cm-foldPlaceholder';
      span.textContent = hiddenLabel(count);
      span.title = 'Show the hidden lines';
      span.onclick = onclick;
      return span;
    },
  }),
  foldGutter({ markerDOM: marker }),
  keymap.of(foldKeymap),
];
