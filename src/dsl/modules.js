/**
 * Modules: a named block of components, written once and used like a
 * built-in.
 *
 *   module tape-echo
 *     input
 *     setting time = 300 [20, 2000]
 *     setting amount = 40 [0, 100]
 *     delay
 *       time time
 *       mix amount
 *
 *   oscillator lead
 *     tape-echo
 *       time 500
 *
 * One that holds a pattern's lines is used in a pattern instead, and changes
 * what is above it, as `reverse` does. Its settings are written into its
 * lines as they stand: a number, a note or a pattern's name.
 *
 *   module stutter
 *     input
 *     setting amount = 4 [2, 8]
 *     every 4th time
 *       speed amount
 *
 *   pattern groove
 *     play drums
 *       stutter
 *         amount 8
 *
 * A module can live in the document, or come from elsewhere by a `use`
 * line at the margin, which keeps the text short:
 *
 *   use nick/tape-echo 3f9a1c0b2e   (a module published on hotmix.studio,
 *                                    pinned to that version)
 *   use hotmix.studio/i/3f9a1c0b2e  (a published text, by its address)
 *   use tape-echo.hot               (an instrument saved in this browser)
 *
 * Lists and repeating lines (src/dsl/repeats.js) are written out here too.
 *
 * `locked` under any section makes its lines read-only in the editor
 * (src/editor/locked.js); the parser ignores the word.
 *
 * Modules are expanded here, as text, before the parser reads anything:
 * each use of a module becomes its components, written under the line
 * that used it, and each setting becomes a variable of its own. The
 * expansion keeps a map from every line it writes back to the document,
 * so errors land on the document's own lines and what was generated never
 * reaches the panel or the source map (see Parser.parse).
 */

import { COMPONENT_SCHEMAS, TRIGGER_SCHEMAS } from './schemas.js';
import { isRepeat, readList, readRepeat, saidWith } from './repeats.js';
import { fitsUnder, isPatternWord, readsAsPatternLine } from './pattern-lines.js';

/** A line without its comment (as the parser reads it); a # line is empty */
function stripLineComment(line) {
  if (/^\s*#/.test(line)) return '';
  const m = /\s#(\s|$)/.exec(line);
  return m ? line.slice(0, m.index) : line;
}

/** A module's name: a word, and may hold hyphens (tape-echo) */
export const MODULE_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
// A use line's reference
const ID_REF = /^(?:https?:\/\/)?(?:www\.)?hotmix\.studio\/i\/([0-9a-f]{10})\/?$/i;
const COMMUNITY_REF = /^([a-z0-9][a-z0-9_-]{0,30})\/([A-Za-z_][A-Za-z0-9_-]*)$/;
const FILE_REF = /^(.+)\.hot$/i;
const VERSION = /^[0-9a-f]{10}$/;
const SETTING = /^setting\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*(?:\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\])?\s*$/;
// Generated variables start with this, and the panel leaves them out
export const MODULE_VARIABLE_PREFIX = '_m_';
const MAX_DEPTH = 8;
// However modules use each other, they can't write more lines than this
const MAX_LINES = 20000;
// Words of a pattern's lines, which a setting's name would be mistaken for
const PATTERN_WORDS = new Set(('a accent by chance chord from half length octave octaves other over semitone semitones '
  + 'slide step steps time times triplet velocity').split(' '));

const indentOf = (line) => (/^(\s*)/.exec(line)[1].replace(/\t/g, '  ').length);
const isBlank = (line) => stripLineComment(line).trim() === '';

/** The index after the lines indented under items[i], and not the blank ones after those */
function endOfBlock(items, i) {
  const indent = indentOf(items[i].text);
  let end = i + 1;
  for (let j = i + 1; j < items.length; j++) {
    if (isBlank(items[j].text)) continue;
    if (indentOf(items[j].text) <= indent) break;
    end = j + 1;
  }
  return end;
}

/**
 * Read a `use` line: { kind: 'id' | 'community' | 'file', ref, id?,
 * handle?, name?, version?, key } or { error }. `key` names the text for
 * the cache: a pinned community module, an id, or a file.
 */
export function readUse(rest) {
  const words = rest.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return { error: 'Say what to use: a module like nick/tape-echo, a hotmix.studio/i/ address, or a file like tape-echo.hot.' };
  const [ref, version, ...extra] = words;
  if (extra.length) return { error: `"use" takes a module and, for a published one, its version: ${ref} ${version}` };
  let m = ID_REF.exec(ref) || /^i\/([0-9a-f]{10})$/i.exec(ref);
  if (m) {
    if (version) return { error: 'A hotmix.studio/i/ address is already one version; leave off the second word.' };
    const id = m[1].toLowerCase();
    return { kind: 'id', ref: `hotmix.studio/i/${id}`, id, key: `i/${id}` };
  }
  m = FILE_REF.exec(ref);
  if (m) {
    if (version) return { error: 'A file saved in this browser has no version; leave off the second word.' };
    return { kind: 'file', ref, name: m[1], key: `file/${m[1]}` };
  }
  m = COMMUNITY_REF.exec(ref);
  if (m) {
    if (version && !VERSION.test(version)) return { error: `A version is the ten letters and digits the editor writes, like 3f9a1c0b2e, not "${version}".` };
    const handle = m[1].toLowerCase();
    const name = m[2];
    return {
      kind: 'community', ref: `${handle}/${name}`, handle, name,
      version: version ? version.toLowerCase() : null,
      key: version ? `m/${handle}/${name}/${version.toLowerCase()}` : null,
    };
  }
  return { error: `"${ref}" isn't something to use: write a module like nick/tape-echo, a hotmix.studio/i/ address, or a file like tape-echo.hot.` };
}

/**
 * Every module block in a text: Map name -> { name, line, settings,
 * body: [{ text, rel, line }] }, plus the line indices the blocks cover
 * and any errors. `line` numbers are 1-based in that text.
 */
export function readModules(text) {
  const lines = String(text ?? '').split('\n');
  const modules = new Map();
  const covered = new Set();
  const lists = new Map();
  const uses = [];
  const errors = [];
  for (let i = 0; i < lines.length; i++) {
    const line = stripLineComment(lines[i]);
    if (indentOf(lines[i]) !== 0) continue;
    const use = /^use(?:\s+(.*))?$/.exec(line.trim());
    if (use && line.trim()) {
      uses.push({ line: i + 1, ...readUse(use[1] || '') });
      covered.add(i);
      continue;
    }
    if (/^list(?:\s|$)/.test(line)) {
      const list = readList(line.trim());
      covered.add(i);
      if (list.error) errors.push({ line: i + 1, message: list.error });
      else if (lists.has(list.name)) errors.push({ line: i + 1, message: `A list named "${list.name}" already exists. Give each list a different name.` });
      else lists.set(list.name, list.values);
      continue;
    }
    const head = /^module(?:\s+(.*))?$/.exec(line.trim());
    if (!head) continue;
    covered.add(i);
    const name = (head[1] || '').trim();
    // The block: every indented or blank line below, to the next margin line
    let end = i + 1;
    while (end < lines.length && (isBlank(lines[end]) || indentOf(lines[end]) > 0)) end++;
    while (end > i + 1 && isBlank(lines[end - 1])) end--;
    for (let j = i + 1; j < end; j++) covered.add(j);
    if (!name || /\s/.test(name) || !MODULE_NAME.test(name)) {
      errors.push({ line: i + 1, message: name ? `"${name}" isn't a module name: one word of letters, digits, _ and -.` : 'Name the module: module tape-echo' });
      i = end - 1;
      continue;
    }
    if (COMPONENT_SCHEMAS[name]) {
      errors.push({ line: i + 1, message: `"${name}" is already a built-in; give the module another name.` });
      i = end - 1;
      continue;
    }
    if (modules.has(name)) {
      errors.push({ line: i + 1, message: `A module named "${name}" already exists. Give each module a different name.` });
      i = end - 1;
      continue;
    }
    const mod = { name, line: i + 1, settings: new Map(), body: [], lists };
    let base = null;
    for (let j = i + 1; j < end; j++) {
      if (isBlank(lines[j])) continue;
      const indent = indentOf(lines[j]);
      if (base === null) base = indent;
      const content = stripLineComment(lines[j]).trim();
      if (indent === base) {
        if (content === 'input' || content === 'locked') continue;
        if (/^setting(?:\s|$)/.test(content)) {
          const s = SETTING.exec(content);
          if (!s) {
            errors.push({ line: j + 1, message: 'Write a setting as: setting time = 300 [20, 2000]' });
          } else if (mod.settings.has(s[1])) {
            errors.push({ line: j + 1, message: `This module already has a setting called "${s[1]}".` });
          } else {
            mod.settings.set(s[1], { name: s[1], value: s[2], min: s[3] ?? null, max: s[4] ?? null, line: j + 1 });
          }
          continue;
        }
      }
      if (indent < base) {
        errors.push({ line: j + 1, message: 'Indent everything in a module at least as far as its first line.' });
        continue;
      }
      mod.body.push({ text: lines[j].replace(/^\s*/, ''), rel: indent - base, line: j + 1 });
    }
    // (a sound's module can share a word with a pattern's lines: they are
    // never used in the same place)
    if (isPatternWord(name) && moduleKind(mod, modules) === 'pattern') {
      errors.push({ line: mod.line, message: `"${name}" is already a built-in in patterns; give the module another name.` });
      i = end - 1;
      continue;
    }
    modules.set(name, mod);
    i = end - 1;
  }
  return { modules, covered, lists, uses, errors };
}

const firstWord = (text) => stripLineComment(text).trim().split(/\s+/, 1)[0];

/**
 * A module's own lines, as { text, words }: those at its top level, and in
 * place of a line that repeats, those under it. `words` are what the
 * repeating lines' own words first stand for.
 */
function topLines({ body, lists }) {
  const top = [];
  let level = 0, words = new Map();
  for (const [i, { text, rel }] of body.entries()) {
    if (rel < level) { level = 0; words = new Map(); }
    if (rel !== level) continue;
    const content = stripLineComment(text).trim();
    if (isRepeat(content)) {
      const { times } = readRepeat(content, name => lists?.get(name) ?? ['x']);
      if (body[i + 1]?.rel > rel) level = body[i + 1].rel;
      words = new Map([...words, ...(times?.[0] ?? [])]);
    } else top.push({ text: content, words });
  }
  return top;
}

let attributes = null;
/** Whether a word is a setting of some part of an instrument */
function isAttribute(word) {
  attributes ??= new Set([COMPONENT_SCHEMAS, TRIGGER_SCHEMAS].flatMap(Object.values).flatMap(s => Object.keys(s.attributes ?? {})));
  return attributes.has(word);
}

/**
 * What a module is for: 'pattern' when it has a line only a pattern takes,
 * 'sound' when it has a component, or null when its lines could be either
 */
export function moduleKind(mod, known = new Map(), open = []) {
  if (open.includes(mod)) return null;
  const plain = new Map([...mod.settings.values()].map(s => [s.name, s.value]));
  for (const { text: written, words } of topLines(mod)) {
    const text = saidWith(written, words);
    const word = firstWord(text);
    // (`steps` is both a pattern's setting and a component)
    if (COMPONENT_SCHEMAS[word] && !isPatternWord(word)) return 'sound';
    const kind = known.has(word) ? moduleKind(known.get(word), known, [...open, mod]) : null;
    if (kind) return kind;
    if (!isAttribute(word) && readsAsPatternLine(substitute(text, plain))) return 'pattern';
  }
  return null;
}

/** Names the body's components are given (delay echo -> echo) */
function declaredNames(mod) {
  const names = new Set();
  for (const { text } of topLines(mod)) { // (deeper lines are settings)
    const words = text.split(/\s+/);
    if (words.length >= 2 && COMPONENT_SCHEMAS[words[0]] && /^[A-Za-z_][A-Za-z0-9_]*$/.test(words[1])) names.add(words[1]);
  }
  return names;
}

/** Replace whole words after a line's first word */
function substitute(text, map) {
  if (!map.size) return text;
  const m = /^(\s*\S+)(.*)$/.exec(text);
  if (!m) return text;
  // (all at once: one's value may be another's name)
  return m[1] + m[2].replace(/(?<![\w.-])[A-Za-z_]\w*(?![\w-])/g, (word) => map.get(word) ?? word);
}

/**
 * Expand a document's modules and repeating lines.
 *
 * `source(use)` gives the text a `use` line points at: a string, or
 * { pending: true } while it's being fetched, or { error }. Leave it out
 * and only the document's own modules are known.
 *
 * Returns { text, changed, origin, errors, warnings, uses, modules }:
 * `origin[i]` is the document line (1-based) the expanded line i+1 came
 * from, or null for a generated line; `blame[i]` is the line an error on
 * expanded line i+1 belongs to, and `usedAt[i]` the line that used the
 * module it is in (or gave the setting it has). Without modules, `changed` is false and
 * text is the document.
 */
export function expandModules(text, source = null) {
  const docText = String(text ?? '');
  const own = readModules(docText);
  const errors = [...own.errors];
  const warnings = [];
  const resolved = [];
  const usedLines = new Set();

  // Every module the document can call on: its own, then each use's
  const known = new Map(own.modules);
  const fromUse = new Map(); // module name -> the use line it came from
  for (const use of own.uses) {
    if (use.error) { errors.push({ line: use.line, message: use.error }); continue; }
    const got = source ? source(use) : { error: 'Modules from elsewhere load in the instrument.' };
    if (got && typeof got === 'object' && got.pending) {
      warnings.push({ line: use.line, message: `Fetching ${use.ref}…` });
      resolved.push({ ...use, state: 'pending' });
      continue;
    }
    if (got && typeof got === 'object' && got.error) {
      errors.push({ line: use.line, message: got.error });
      resolved.push({ ...use, state: 'error' });
      continue;
    }
    const text = typeof got === 'string' ? got : got?.text;
    const version = typeof got === 'object' ? got?.version ?? null : null;
    const theirs = readModules(text ?? '');
    let wanted = [...theirs.modules.values()];
    if (use.kind === 'community') wanted = wanted.filter((m) => m.name === use.name);
    if (!wanted.length) {
      errors.push({ line: use.line, message: use.kind === 'community'
        ? `${use.ref} has no module called "${use.name}".`
        : `${use.ref} has no modules in it: a module starts with a "module" line.` });
      resolved.push({ ...use, state: 'error' });
      continue;
    }
    for (const mod of wanted) {
      if (known.has(mod.name)) {
        errors.push({ line: use.line, message: `A module named "${mod.name}" is already here; there can be only one.` });
        continue;
      }
      // Its lines are someone else's: errors in them belong to the use line
      known.set(mod.name, { ...mod, foreign: true, useLine: use.line });
      fromUse.set(mod.name, use.line);
    }
    resolved.push({ ...use, state: 'ok', version, modules: wanted.map((m) => m.name) });
  }

  const lines = docText.split('\n');
  const anyUsage = known.size > 0 && lines.some((l, i) => !own.covered.has(i) && indentOf(l) > 0 && known.has(stripLineComment(l).trim()));
  const anyLocked = lines.some((l) => stripLineComment(l).trim() === 'locked');
  const anyRepeats = lines.some((l) => isRepeat(stripLineComment(l).trim()));
  if (!own.covered.size && !anyLocked && !anyRepeats) {
    return { text: docText, changed: false, origin: null, blame: null, errors, warnings, uses: resolved, modules: known };
  }

  const out = []; // { text, origin, blame }
  const tail = []; // generated variables, written after everything
  const count = new Map(); // module name -> uses so far

  // The line a setting's value is wrong on, and why; null when it's fine
  const wrongValue = (s, value) => {
    if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(s.value)) return null;
    const number = /^-?(?:\d+\.?\d*|\.\d+)$/.test(value) ? Number(value) : NaN;
    if (number >= (s.min ?? -Infinity) && number <= (s.max ?? Infinity)) return null;
    return `Set ${s.name} to a number${s.min !== null ? ` from ${s.min} to ${s.max}` : ''}, e.g. "${s.name} ${s.value}".`;
  };

  // A module in a pattern: its lines, with its settings written in
  const emitPattern = (mod, indent, given, usageLine, depth, usedAt, within) => {
    const fail = (message, line = usageLine) => { errors.push({ line, message }); };
    if (moduleKind(mod, known) === 'sound') return fail(`${mod.name} changes a sound, not a pattern. Use it under an oscillator or master.`);
    if (topLines(mod).some(b => !fitsUnder(firstWord(saidWith(b.text, b.words)), within))) {
      return fail(`${mod.name} has notes or settings of its own, so it can't go under "${within}". Write it at the pattern's own level.`);
    }
    const map = new Map();
    for (const s of mod.settings.values()) {
      if (PATTERN_WORDS.has(s.name)) {
        return fail(`Give the setting "${s.name}" another name, e.g. "amount": "${s.name}" is a word in a pattern's lines.`, mod.foreign ? usageLine : s.line);
      }
      const v = given.get(s.name);
      const wrong = v && wrongValue(s, v.value);
      if (wrong) fail(wrong, v.line);
      map.set(s.name, v && !wrong ? v.value : s.value);
    }
    expandLines(mod.body.map((b) => {
      const said = new Set(stripLineComment(b.text).trim().split(/[^\w-]+/).slice(1));
      const setBy = [...given].find(([name]) => said.has(name))?.[1].line;
      return {
        text: ' '.repeat(indent + b.rel) + substitute(b.text, map),
        blame: setBy ?? (mod.foreign ? usageLine : b.line),
        usedAt: setBy ?? usedAt,
        lists: mod.lists,
      };
    }), depth + 1, usageLine, within ?? 'pattern');
  };

  const emitUsage = (mod, indent, settingsLines, usageLine, depth, usedAt, within) => {
    const k = (count.get(mod.name) || 0) + 1;
    count.set(mod.name, k);
    const id = `${MODULE_VARIABLE_PREFIX}${mod.name.replace(/-/g, '_')}_${k}`;
    const map = new Map();
    const plain = new Map(); // (how many times is counted now, as a number)
    const given = new Map();
    for (const s of settingsLines) {
      const m = /^(\S+)\s+(.+)$/.exec(stripLineComment(s.text).trim());
      if (!m || !mod.settings.has(m[1])) {
        const names = [...mod.settings.keys()];
        errors.push({ line: s.line, message: names.length
          ? `${mod.name} has the settings ${names.join(', ')}; write one and a value, like "${names[0]} ${mod.settings.get(names[0]).value}".`
          : `${mod.name} has no settings.` });
        continue;
      }
      given.set(m[1], { value: m[2].trim(), line: s.line });
    }
    if (within) return emitPattern(mod, indent, given, usageLine, depth, usedAt, within);
    if (moduleKind(mod, known) === 'pattern') {
      errors.push({ line: usageLine, message: `${mod.name} changes a pattern. Use it in one, e.g. under "play kick".` });
      return;
    }
    for (const s of mod.settings.values()) {
      const name = `${id}_${s.name}`;
      map.set(s.name, name);
      const v = given.get(s.name);
      plain.set(s.name, v ? v.value : s.value);
      const range = s.min !== null ? ` [${s.min}, ${s.max}]` : '';
      tail.push({ text: `variable ${name} = ${v ? v.value : s.value}${range}`, origin: null, blame: v ? v.line : (mod.foreign ? usageLine : s.line) });
    }
    if (k > 1) for (const n of declaredNames(mod)) map.set(n, `${n}_${k}`);
    const pad = ' '.repeat(indent);
    const body = mod.body.map((b) => ({ ...b, text: substitute(b.text, isRepeat(b.text) ? plain : map) }));
    // A module's body can use another module
    // A component written bare at the module's top level is named after
    // the module (tape_echo), so the panel shows that, not a pool word
    const hint = mod.name.replace(/[^A-Za-z0-9_]/g, '_');
    expandLines(body.map((b) => ({
      text: pad + ' '.repeat(b.rel) + b.text,
      blame: mod.foreign ? usageLine : b.line,
      lists: mod.lists,
      hint: b.rel === 0 ? hint : undefined,
    })), depth + 1, usageLine);
  };

  // `within`: in a pattern, the word of the line these are under, or
  // 'pattern' at its own level
  let stopped = false;
  // A line that repeats those under it, once for each time
  const emitRepeat = (head, content, indent, rows, depth, within, above) => {
    const usedAt = head.usedAt ?? head.blame;
    const fail = (message, line = head.blame) => { errors.push({ line, message }); };
    const { times, error } = readRepeat(content, name => head.lists?.get(name) ?? own.lists.get(name));
    if (error) return fail(error);
    if (!rows.length) return fail('Indent the lines to repeat under this one.');
    const base = indentOf(rows[0].text);
    const ragged = rows.find(r => indentOf(r.text) < base);
    if (ragged) return fail('Align the lines to repeat.', ragged.blame);
    for (const words of times) {
      if (stopped) return;
      expandLines(rows.map(row => ({
        text: ' '.repeat(indent + indentOf(row.text) - base) + saidWith(stripLineComment(row.text).trim(), words),
        blame: row.blame, usedAt: row.usedAt ?? (depth ? usedAt : row.blame), lists: row.lists,
        hint: indentOf(row.text) === base ? head.hint : row.hint,
      })), depth + 1, head.blame, within, above);
    }
  };

  const expandLines = (items, depth, rootLine, within = null, above = []) => {
    if (stopped) return;
    if (depth > MAX_DEPTH) {
      stopped = true;
      errors.push({ line: rootLine, message: 'Modules use each other too deeply here (a module that uses itself?).' });
      return;
    }
    // (`above`: in a pattern, the open lines: { indent, word })
    for (let i = 0; i < items.length && !stopped; i++) {
      if (depth && out.length > MAX_LINES) {
        stopped = true;
        errors.push({ line: rootLine, message: `The modules and repeats here come to more than ${MAX_LINES} lines.` });
        return;
      }
      const { text: lineText, blame } = items[i];
      const content = stripLineComment(lineText).trim();
      const indent = indentOf(lineText);
      if (content === 'locked') { out.push({ text: '', origin: items[i].origin ?? null, blame }); continue; }
      const usedAt = items[i].usedAt ?? blame;
      if (content && indent === 0) {
        within = /^pattern(?:\s|$)/.test(content) ? 'pattern' : null;
        above = [];
      }
      if (within && content) above = above.filter(l => l.indent < indent);
      const under = above.at(-1)?.word ?? within;
      const word = firstWord(content);
      // (in a pattern, its own words come before a module's name)
      const names = known.has(word) && !(within && isPatternWord(word));
      if (isRepeat(content) && !(content === 'for' && names)) {
        const j = endOfBlock(items, i);
        const rows = items.slice(i + 1, j).filter(item => !isBlank(item.text));
        for (let q = i; q < j; q++) out.push({ text: '', origin: items[q].origin ?? null, blame: items[q].blame });
        emitRepeat(items[i], content, indent, rows, depth, within, above);
        i = j - 1;
        continue;
      }
      if (within && word !== content && names && indent > 0) {
        errors.push({ line: blame, message: `Write "${word}" on a line by itself, with its settings indented under it.` });
        out.push({ text: '', origin: items[i].origin ?? null, blame });
        continue;
      }
      if (within && indent > 0 && content) above.push({ indent, word });
      if (indent > 0 && names && word === content) {
        const settings = [];
        const j = endOfBlock(items, i);
        for (const item of items.slice(i + 1, j)) {
          if (!isBlank(item.text)) settings.push({ text: item.text, line: item.blame });
        }
        // The usage line and its settings stay in place, blank
        for (let q = i; q < j; q++) out.push({ text: '', origin: items[q].origin ?? null, blame: items[q].blame });
        emitUsage(known.get(content), indent, settings, blame, depth, usedAt, under);
        if (known.get(content).foreign || fromUse.has(content)) usedLines.add(fromUse.get(content));
        i = j - 1;
        continue;
      }
      out.push({ text: lineText, origin: items[i].origin ?? null, blame, usedAt, hint: items[i].hint });
    }
  };

  expandLines(lines.map((text, i) => (own.covered.has(i)
    ? { text: '', origin: i + 1, blame: i + 1 }
    : { text, origin: i + 1, blame: i + 1 })), 0, 1);

  // A module of the document's own that nothing uses is fine (it may be
  // published for others); one from a use line that nothing uses is a hint
  for (const use of resolved) {
    if (use.state === 'ok' && !usedLines.has(use.line) && anyUsage === false) {
      warnings.push({ line: use.line, message: `Nothing uses ${use.modules.join(', ')} yet: write ${use.modules[0]} ${moduleKind(known.get(use.modules[0]), known) === 'pattern' ? 'in a pattern' : 'under an oscillator or master'}.` });
    }
  }

  const all = [...out, ...tail];
  return {
    text: all.map((o) => o.text).join('\n'),
    changed: true,
    origin: all.map((o) => o.origin),
    blame: all.map((o) => o.blame),
    usedAt: all.map((o) => o.usedAt ?? o.blame),
    hints: all.map((o) => o.hint ?? null),
    errors,
    warnings,
    uses: resolved,
    modules: known,
  };
}

/** The module block for a copy, with where it came from: `# from <ref>` */
export function moduleCopy(text, name, ref) {
  const { modules } = readModules(text);
  const mod = modules.get(name);
  if (!mod) return null;
  const lines = String(text).split('\n');
  let end = mod.line;
  while (end < lines.length && (isBlank(lines[end]) || indentOf(lines[end]) > 0)) end++;
  while (end > mod.line && isBlank(lines[end - 1])) end--;
  return [`# from ${ref}`, ...lines.slice(mod.line - 1, end)].join('\n');
}
