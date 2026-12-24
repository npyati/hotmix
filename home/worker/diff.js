/**
 * What changed between an instrument and the one it came from, said the way
 * a person would: "frequency 800 → 1200 in lowpass haze", "added key 9".
 * A document is blocks (an unindented line and what's indented under it);
 * each setting is known by its place: block, then the settings above it.
 * The `# from` and release lines and comments don't count.
 *
 * lineDiff is the plain version: every line kept, added or removed.
 */

import { normalizeText } from './ids.js';

/** The part of a line before its comment (a # after a space, or at the start) */
function code(line) {
  if (/^\s*#/.test(line)) return '';
  const m = /\s#(?=\s|$)/.exec(line);
  return (m ? line.slice(0, m.index) : line).replace(/\s+$/, '');
}

const indentOf = (line) => /^[ \t]*/.exec(line)[0].replace(/\t/g, '  ').length;

/**
 * Map of place → { block, setting, value, path } for every line of code.
 * Blocks are keyed "block:<header>"; settings "<header> › <setting> › ...",
 * by the setting names above them, so a nested line keeps its place when
 * the value above it changes.
 */
export function places(text) {
  const out = new Map();
  const seen = new Map();
  let stack = []; // [{ indent, label }]
  const add = (key, entry) => {
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    out.set(n > 1 ? `${key} #${n}` : key, entry);
  };
  for (const raw of normalizeText(text).split('\n')) {
    const line = code(raw);
    if (!line.trim()) continue;
    const indent = indentOf(line);
    const words = line.trim();
    if (indent === 0) {
      stack = [{ indent: 0, label: words }];
      add(`block:${words}`, { block: words, setting: null, value: null });
      continue;
    }
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const [name, ...rest] = words.split(/\s+/);
    const value = rest.join(' ');
    const path = [...stack.map((s) => s.label), name];
    add(path.join(' › '), { block: stack[0]?.label ?? '', setting: name, value, parents: stack.slice(1).map((s) => s.label) });
    stack.push({ indent, label: name });
  }
  return out;
}

/** "removed key 2, 3 and 4": blocks of one kind said together */
function grouped(verb, blocks) {
  const byKind = new Map();
  for (const block of blocks) {
    const [kind, ...rest] = block.split(/\s+/);
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push(rest.join(' '));
  }
  return [...byKind].map(([kind, names]) => {
    const named = names.filter(Boolean);
    if (names.length === 1 || named.length !== names.length) return names.map((n) => `${verb} ${kind}${n ? ` ${n}` : ''}`);
    const list = named.length === 2 ? named.join(' and ') : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
    return [`${verb} ${kind} ${list}`];
  }).flat();
}

const where = (e) => [e.block, ...(e.parents || [])].filter(Boolean).join(', ');

/** Up to `limit` plain sentences, then "and n more changes" */
export function summarizeDiff(before, after, limit = 12) {
  const a = places(before);
  const b = places(after);
  const lines = [];
  const goneBlocks = new Set();
  const newBlocks = new Set();
  for (const [key, e] of a) if (!b.has(key) && e.setting === null) goneBlocks.add(e.block);
  for (const [key, e] of b) if (!a.has(key) && e.setting === null) newBlocks.add(e.block);
  lines.push(...grouped('removed', goneBlocks), ...grouped('added', newBlocks));
  for (const [key, e] of b) {
    if (e.setting === null) continue;
    const old = a.get(key);
    if (old) {
      if (old.value !== e.value) lines.push(`${e.setting} ${old.value || '(on)'} → ${e.value || '(on)'} in ${where(e)}`);
    } else if (!newBlocks.has(e.block)) {
      lines.push(`added ${e.setting}${e.value ? ` ${e.value}` : ''} to ${where(e)}`);
    }
  }
  for (const [key, e] of a) {
    if (e.setting === null || b.has(key) || goneBlocks.has(e.block)) continue;
    lines.push(`removed ${e.setting} from ${where(e)}`);
  }
  if (lines.length > limit) {
    const more = lines.length - limit;
    return [...lines.slice(0, limit), `and ${more} more change${more === 1 ? '' : 's'}`];
  }
  return lines;
}

/** [{ op: ' ' | '+' | '-', text }], by longest common subsequence of lines */
export function lineDiff(before, after) {
  const a = normalizeText(before).split('\n');
  const b = normalizeText(after).split('\n');
  // Trim the common start and end so the table stays small
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  const ops = [];
  if (n * m > 4_000_000) {
    // Too big to align: all out, all in
    for (const t of midA) ops.push({ op: '-', text: t });
    for (const t of midB) ops.push({ op: '+', text: t });
  } else {
    const len = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        len[i][j] = midA[i] === midB[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) { ops.push({ op: ' ', text: midA[i] }); i++; j++; }
      else if (len[i + 1][j] >= len[i][j + 1]) ops.push({ op: '-', text: midA[i++] });
      else ops.push({ op: '+', text: midB[j++] });
    }
    while (i < n) ops.push({ op: '-', text: midA[i++] });
    while (j < m) ops.push({ op: '+', text: midB[j++] });
  }
  return [
    ...a.slice(0, start).map((text) => ({ op: ' ', text })),
    ...ops,
    ...a.slice(endA).map((text) => ({ op: ' ', text })),
  ];
}
