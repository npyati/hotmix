/**
 * Remix: take a section from another instrument (a share link, a file or
 * a saved instrument) into the open document. Pure functions of the two
 * texts, so they can be tested without an editor.
 *
 * - A section comes with the components and variables it names (and
 *   theirs in turn): `master` brings its filter and effect, an oscillator
 *   its lfo, a loop its instruments.
 * - A name the document already uses for something else is renamed in
 *   what is taken (`vibrato` becomes `vibrato_2`); one it already has
 *   word for word is shared, not copied again.
 * - A section there can be only one of (`master`, `key 1`, `bass`...) that
 *   the document already has is replaced by the one taken.
 * - `# from <name>` at the top of the document records where it came from.
 */
import { COMPONENT_SCHEMAS } from './dsl/schemas.js';
import { topBlocks, insertBlockAt } from './editor/component-drop.js';
import { sectionInsertion } from './editor/palette.js';

const IDENT = /[A-Za-z_][A-Za-z0-9_]*/g;
// Sections whose second word is a name of the writer's choosing
const NAMED = new Set([...Object.keys(COMPONENT_SCHEMAS), 'variable', 'instrument', 'loop']);

const indentOf = (line) => line.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length;
const codeOf = (line) => { const i = line.indexOf('#'); return i < 0 ? line : line.slice(0, i); };
const isBlank = (line) => line.trim() === '';

/** The sections of a document: [{ key, label, kind, name, lines, start, end }] */
export function sectionsOf(text) {
  const lines = String(text).split('\n');
  return topBlocks(lines).map(b => {
    const words = codeOf(lines[b.header]).trim().split(/\s+/);
    const kind = words[0];
    const name = NAMED.has(kind) && /^[A-Za-z_]\w*$/.test(words[1] || '') ? words[1] : null;
    const label = kind === 'variable' && name ? `variable ${name}` : words.join(' ');
    return {
      key: label,
      label,
      kind,
      name,
      start: b.start,
      end: b.end,
      lines: lines.slice(b.start, b.end + 1),
      header: b.header - b.start,
    };
  });
}

/** Names declared inside a block below its header (an instrument's oscillators) */
function nestedNames(section) {
  const names = [];
  const { lines } = section;
  for (let i = section.header + 1; i < lines.length; i++) {
    const words = codeOf(lines[i]).trim().split(/\s+/);
    if (!COMPONENT_SCHEMAS[words[0]] || !/^[A-Za-z_]\w*$/.test(words[1] || '') || words.length !== 2) continue;
    // A component, not a setting: its own settings are indented under it
    let j = i + 1;
    while (j < lines.length && isBlank(lines[j])) j++;
    if (j < lines.length && indentOf(lines[j]) > indentOf(lines[i])) names.push(words[1]);
  }
  return names;
}

/** Every name a section declares (its own and those nested in it) */
function declared(section) {
  return [...(section.name ? [section.name] : []), ...nestedNames(section)];
}

/** The words a section uses as values: every word but each line's first (and the header's name) */
function usedWords(section) {
  const words = new Set();
  section.lines.forEach((line, i) => {
    if (i < section.header) return; // the comments above it
    const found = codeOf(line).match(IDENT) || [];
    const skip = i === section.header && section.name ? 2 : 1;
    found.slice(skip).forEach(w => words.add(w));
  });
  return words;
}

/**
 * The sections to take for one: it, then what it names, in the source's
 * order.
 */
export function piecesFor(sourceText, key) {
  const sections = sectionsOf(sourceText);
  const wanted = sections.find(s => s.key === key);
  if (!wanted) return [];
  const byName = new Map();
  for (const s of sections) for (const n of declared(s)) if (!byName.has(n)) byName.set(n, s);
  const taken = new Set([wanted]);
  const queue = [wanted];
  while (queue.length) {
    const s = queue.shift();
    const own = new Set(declared(s));
    for (const w of usedWords(s)) {
      const dep = !own.has(w) && byName.get(w);
      if (dep && !taken.has(dep)) { taken.add(dep); queue.push(dep); }
    }
  }
  return [wanted, ...sections.filter(s => s !== wanted && taken.has(s))];
}

const sameBlock = (a, b) => a.map(l => l.trimEnd()).join('\n').trim() === b.map(l => l.trimEnd()).join('\n').trim();

/** `name` with every word `from` in its values (not first words, not comments) renamed */
function renameIn(lines, renames) {
  if (!renames.size) return lines;
  return lines.map(line => {
    const hash = line.indexOf('#');
    const code = hash < 0 ? line : line.slice(0, hash);
    const rest = hash < 0 ? '' : line.slice(hash);
    let first = true;
    const lead = code.match(/^[ \t]*/)[0];
    const body = code.slice(lead.length).replace(IDENT, (w) => {
      if (first) { first = false; return w; }
      return renames.get(w) ?? w;
    });
    return lead + body + rest;
  });
}

/** The `# from <name>` line */
export const fromLine = (name) => `# from ${String(name).replace(/\s+/g, ' ').trim()}`;

/**
 * Put `# from <name>` at the top of the document (after any already
 * there), unless it is there already.
 */
export function withFromLine(text, name) {
  const line = fromLine(name);
  const lines = text.split('\n');
  let i = 0;
  while (i < lines.length && /^# from /.test(lines[i])) {
    if (lines[i].trim() === line) return { text, added: 0 };
    i++;
  }
  // A header straight after would take the comment as its own: keep a
  // blank line between
  const next = lines[i];
  const gap = i === 0 && next !== undefined && !isBlank(next) && !next.trim().startsWith('#') ? [''] : [];
  lines.splice(i, 0, line, ...gap);
  const added = line.length + 1 + gap.length;
  return { text: lines.join('\n'), added, at: lines.slice(0, i).join('\n').length + (i ? 1 : 0) };
}

/**
 * Take the section `key` from `source` into `text`.
 * @param {string} text - the open document
 * @param {{ name: string, text: string }} source
 * @param {string} key - the section's key (from sectionsOf)
 * @param {{ at?: number, head?: number }} where - a gap line to drop it
 *   before (a drag), or the caret (a click: after the block it is in)
 * @returns {null | { text, caret, added: string[], renamed: Array<[string, string]>, replaced: string[], shared: string[] }}
 */
export function takeSection(text, source, key, where = {}) {
  const pieces = piecesFor(source.text, key);
  if (!pieces.length) return null;
  const mine = sectionsOf(text);
  const myNames = new Map(); // name -> section
  for (const s of mine) for (const n of declared(s)) myNames.set(n, s);
  const theirNames = new Set(pieces.flatMap(declared));

  const renames = new Map();
  const shared = [];
  const replace = [];
  const keep = [];
  for (const piece of pieces) {
    const same = mine.find(s => s.key === piece.key);
    if (piece.name) {
      // the same section word for word: use the one already here
      if (same && sameBlock(same.lines.slice(same.header), piece.lines.slice(piece.header))) {
        shared.push(piece.key);
        continue;
      }
    } else if (same) {
      if (sameBlock(same.lines.slice(same.header), piece.lines.slice(piece.header))) {
        shared.push(piece.key);
        continue;
      }
      replace.push(same);
    }
    keep.push(piece);
  }
  for (const piece of keep) {
    for (const n of declared(piece)) {
      if (!myNames.has(n) || renames.has(n)) continue;
      let i = 2;
      const taken = (c) => myNames.has(c) || theirNames.has(c) || [...renames.values()].includes(c);
      while (taken(`${n}_${i}`)) i++;
      renames.set(n, `${n}_${i}`);
    }
  }
  if (!keep.length) return { text, caret: null, added: [], renamed: [], replaced: [], shared };

  // Remove the sections being replaced (each with a blank line after it)
  let lines = text.split('\n');
  const removed = []; // [start, count] in the original lines
  for (const s of replace.sort((a, b) => b.start - a.start)) {
    let count = s.end - s.start + 1;
    if (isBlank(lines[s.end + 1] ?? 'x')) count++;
    lines.splice(s.start, count);
    removed.push([s.start, count]);
  }
  const mapLine = (i) => {
    let out = i;
    for (const [start, count] of removed) {
      if (i >= start + count) out -= count;
      else if (i > start) out -= i - start;
    }
    return out;
  };
  const afterRemoval = lines.join('\n');

  const block = keep.flatMap((piece, n) => [...(n ? [''] : []), ...renameIn(piece.lines, renames)]);
  let change;
  if (Number.isFinite(where.at)) {
    change = insertBlockAt(afterRemoval, mapLine(where.at), block);
  } else {
    const headLine = text.slice(0, Math.max(0, Math.min(where.head ?? text.length, text.length))).split('\n').length - 1;
    const line = Math.min(mapLine(headLine), lines.length - 1);
    const head = lines.slice(0, line).join('\n').length + (line > 0 ? 1 : 0);
    change = sectionInsertion(afterRemoval, head, block);
  }
  // One blank line before what is taken, however the place it goes ends
  const blockAt = change.from + change.insert.length - change.insert.replace(/^\n+/, '').length;
  const before = (afterRemoval.slice(0, change.from) + change.insert.slice(0, blockAt - change.from)).replace(/\n{3,}$/, '\n\n');
  const rest = change.insert.slice(blockAt - change.from) + afterRemoval.slice(change.from);
  let out = before + rest;
  // the caret at the end of the taken section's header
  const headerText = renameIn([keep[0].lines[keep[0].header]], renames)[0];
  let caret = before.length + rest.indexOf(headerText) + headerText.length;
  const from = withFromLine(out, source.name);
  out = from.text;
  if (from.added && from.at <= caret) caret += from.added;

  return {
    text: out,
    caret,
    added: keep.map(p => renames.has(p.name) ? `${p.kind} ${renames.get(p.name)}` : p.key),
    renamed: [...renames.entries()],
    replaced: replace.map(s => s.key),
    shared,
  };
}

/** A source's name from a file name: "dusk pad.mix" -> "dusk pad" */
export function sourceNameFromFile(fileName) {
  return String(fileName || 'a file').replace(/\.[^.]+$/, '') || 'a file';
}
