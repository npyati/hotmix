/**
 * An instrument's name is a line in its text: `name my bells`, at the left
 * margin, at the top. Nothing about an instrument is kept outside its text
 * where it can be helped (Nick, Dec 24: "Everything travels in content of
 * file"), so the header, save, files, publish and the community all read
 * the name from here, and naming an instrument writes this line.
 *
 * The Worker keeps a copy of this file (home/worker/doc-name.js, written by
 * npm run build:catalogue).
 */

const NAME_LINE = /^name(?:[ \t]+(.*))?$/;
// The release stamp files and links start with (src/release.js)
const STAMP_LINE = /^# HOT MIX release \d+[ \t]*$/i;

function strip(line) {
  return line.replace(/[ \t]+#.*$/, '').replace(/[ \t]+$/, '');
}

/** Where the name line is: { index, name } or null (only the first counts) */
export function findNameLine(text) {
  const lines = String(text ?? '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = NAME_LINE.exec(strip(lines[i]));
    if (m) return { index: i, name: (m[1] ?? '').trim() };
  }
  return null;
}

/** "name my bells" anywhere at the margin → "my bells"; no line (or an empty one) → null */
export function readName(text) {
  const found = findNameLine(text);
  return found && found.name ? found.name : null;
}

/** A name as it can stand on one line: no line breaks, no #, trimmed */
export function cleanName(name) {
  return String(name ?? '').replace(/[\r\n]+/g, ' ').replace(/#.*$/, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/**
 * The text with its name line set to `name`: the line is rewritten where it
 * is, or written at the top (under a release stamp, if there is one). An
 * empty name takes the line away.
 */
export function writeName(text, name) {
  const source = String(text ?? '');
  const clean = cleanName(name);
  const lines = source.split('\n');
  const found = findNameLine(source);
  if (found) {
    if (clean) lines[found.index] = `name ${clean}`;
    else lines.splice(found.index, 1);
    return lines.join('\n');
  }
  if (!clean) return source;
  const at = STAMP_LINE.test(lines[0] ?? '') ? 1 : 0;
  if (source === '') return `name ${clean}\n`;
  lines.splice(at, 0, `name ${clean}`);
  return lines.join('\n');
}

/**
 * The single change that turns `text` into writeName(text, name), for an
 * editor: { from, to, insert } in character offsets, or null if nothing
 * changes. Keeps the rest of the document (and its undo history) as it is.
 */
export function nameChange(text, name) {
  const source = String(text ?? '');
  const next = writeName(source, name);
  if (next === source) return null;
  let from = 0;
  while (from < source.length && from < next.length && source[from] === next[from]) from++;
  let endA = source.length;
  let endB = next.length;
  while (endA > from && endB > from && source[endA - 1] === next[endB - 1]) { endA--; endB--; }
  return { from, to: endA, insert: next.slice(from, endB) };
}
