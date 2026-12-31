/**
 * What the component palette (src/ui/tray.js) offers at the cursor, and
 * the change each offer makes. Pure functions of the text, so they can be
 * tested without an editor.
 *
 * Three places the cursor can be:
 * - top: outside every block. Every kind of component, to start a block.
 * - block: in a section or component. The settings it hasn't written yet,
 *   the document's components it could name (filter tone, effect room)
 *   and, on a number, the sources that could move it (modulation wob).
 * - value: after a setting's name. What can go there: the document's
 *   variables, the setting's choices, or the components it takes.
 */
import {
  COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, AttributeType, MODULATOR_TYPES, BUILT_IN_SOURCES, MOTION_SOURCES,
} from '../dsl/schemas.js';
import { topBlocks } from './component-drop.js';
import { isPatternWord } from '../dsl/pattern-lines.js';
import { variable_names } from '../dsl/name-pool.js';

const isBlank = (line) => line.trim() === '';
const indentOf = (line) => line.match(/^[ \t]*/)[0].replace(/\t/g, '  ').length;
const firstWord = (line) => line.trim().split(/\s+/, 1)[0] || '';
const isComment = (line) => line.trim().startsWith('#');

/** The document's top-level components and variables, read from the text */
export function documentNames(lines) {
  const components = [];
  const variables = [];
  const masterUses = new Set(); // names written in master's settings
  const instruments = [];
  const tracks = [];
  const patterns = [];
  const scenes = [];
  const devices = [];
  const lists = [];
  const parts = []; // a song's named rows
  const plays = new Map(); // pattern -> the patterns it plays
  const modules = []; // { name, pattern }: pattern if it holds a pattern's lines
  const words = new Set(); // every word written, to pick fresh names
  for (const l of lines) for (const w of l.replace(/(^|\s)#.*$/, '').trim().split(/\s+/)) if (w) words.add(w);
  for (const b of topBlocks(lines)) {
    const text = lines[b.header].trim();
    const [type, name] = text.split(/\s+/);
    if (type === 'instrument' && name) instruments.push(name);
    if (type === 'pattern' && name) {
      patterns.push(name);
      plays.set(name, lines.slice(b.header + 1, b.end + 1).map(l => /^\s*(?:play|then)\s+(\S+)/.exec(l)?.[1]).filter(Boolean));
    }
    if (type === 'song') {
      for (const l of lines.slice(b.header + 1, b.end + 1)) {
        const m = /^\s+\S+\s+bars?\s+([\w-]+):/.exec(l);
        if (m) parts.push(m[1]);
      }
    }
    if (type === 'scene' && name) scenes.push(name);
    if (type === 'device' && name) devices.push(name);
    if (type === 'list' && name) lists.push(name);
    if (type === 'module' && name) {
      modules.push({ name, pattern: lines.slice(b.header + 1, b.end + 1).some(l => isPatternWord(firstWord(l))) });
    }
    if (type === 'loop') {
      for (let i = b.header + 1; i <= b.end; i++) {
        const m = /^\s+track\s+([A-Za-z_][\w-]*)/.exec(lines[i]);
        if (m) tracks.push(m[1]);
      }
    }
    if (type === 'master') {
      for (let i = b.header + 1; i <= b.end; i++) {
        for (const w of lines[i].replace(/(^|\s)#.*$/, "").trim().split(/[\s,]+/).slice(1)) masterUses.add(w);
      }
    }
    if (type === 'variable') {
      const m = /^variable\s+([A-Za-z_]\w*)/.exec(text);
      if (m) variables.push(m[1]);
    } else if (COMPONENT_SCHEMAS[type] && name) {
      components.push({ type, name });
    }
  }
  return { components, variables, masterUses, instruments, tracks, patterns, scenes, devices, lists, modules, parts, plays, words };
}

const schemaOf = (type) => COMPONENT_SCHEMAS[type] || TRIGGER_SCHEMAS[type] || null;

// The last line of `line`'s subtree: the lines after it indented deeper
function subtreeEnd(lines, line, limit) {
  const indent = indentOf(lines[line]);
  let end = line;
  for (let i = line + 1; i <= limit; i++) {
    if (isBlank(lines[i])) continue;
    if (indentOf(lines[i]) <= indent) break;
    end = i;
  }
  return end;
}

// A header's name: its second word, unless that's the short form's value
function nameOn(line) {
  const word = line.trim().split(/\s+/)[1];
  return word && /^[A-Za-z_]/.test(word) ? word : null;
}

/**
 * The section or component the line belongs to: { line, indent, type,
 * name, schema, end, bodyIndent } or null. A component nested in an
 * instrument is its own owner. `end` is its last line.
 */
export function ownerAt(lines, i) {
  const blocks = topBlocks(lines);
  let block = blocks.find(b => i >= b.header && i <= b.end);
  // A blank but indented line just after a block (Enter at its end) is in it
  if (!block && isBlank(lines[i]) && /^[ \t]+$/.test(lines[i])) {
    block = [...blocks].reverse().find(b => b.end < i);
    if (block && blocks.some(b => b.start > block.end && b.start <= i)) block = null;
  }
  if (!block) return null;
  const header = lines[block.header].trim().split(/\s+/);
  let owner = { line: block.header, indent: 0, type: header[0], name: header[1] || null };

  // A component written inside another block (an instrument's oscillator, a
  // lowpass under an oscillator or master) is its own owner: the nearest one
  // the line is, or is nested under
  const outer = schemaOf(owner.type);
  let level = isBlank(lines[i]) && !lines[i].length ? Infinity : indentOf(lines[i]) + 1;
  for (let k = Math.min(i, block.end); k > block.header; k--) {
    if (isBlank(lines[k]) || isComment(lines[k])) continue;
    const kIndent = indentOf(lines[k]);
    if (kIndent >= level) continue;
    if (k !== i) level = kIndent;
    const word = firstWord(lines[k]);
    // (an envelope's delay and master's compressor are settings)
    if (COMPONENT_SCHEMAS[word] && kIndent > 0 && !outer?.attributes?.[word]) {
      owner = { line: k, indent: kIndent, type: word, name: nameOn(lines[k]) };
      break;
    }
  }
  const schema = schemaOf(owner.type);
  if (!schema) return null;
  const end = Math.max(owner.line === block.header ? block.end : subtreeEnd(lines, owner.line, block.end), owner.line);
  let bodyIndent = owner.indent + 2;
  for (let k = owner.line + 1; k <= end; k++) {
    if (!isBlank(lines[k]) && !isComment(lines[k])) { bodyIndent = indentOf(lines[k]); break; }
  }
  return { ...owner, schema, end, bodyIndent };
}

// Where a setting's value starts on its line: after the name and a space
const VALUE_AT = /^([ \t]*)([A-Za-z_]\w*)([ \t]+)/;

/** The value's span on a line: { from, to } as columns, or null */
export function valueSpan(lineText) {
  const m = VALUE_AT.exec(lineText);
  if (!m) return null;
  const from = m[0].length;
  const hash = lineText.slice(from).search(/(^|\s)#/);
  let to = hash < 0 ? lineText.length : from + hash;
  while (to > from && /\s/.test(lineText[to - 1])) to--;
  return { from, to };
}

// The setting a line names, in its owner (modulation lines name their source)
function attributeOf(owner, word) {
  return word === 'modulation' ? null : owner.schema.attributes?.[word] || null;
}

const HOLDERS = new Set(['instrument', 'note', 'key', 'pad']);

const isNumeric = (attr) => !!attr?.acceptsModulation;

// velocity and key describe a note. Master, and what master uses, work on
// every note at once, so a live setting there has no note to read them
// from (the parser warns the same)
const NOTE_SOURCES = ['velocity', 'key'];
const noteless = (names, owner, attr) =>
  (owner.type === 'master' || names.masterUses.has(owner.name)) &&
  (!attr || attr.modulationTiming === 'live');

// Sources that can move a number: the document's modulators and the built-ins
function sourcesFor(names, owner, attr) {
  const accepts = new Set(attr?.acceptsModulation || [...MODULATOR_TYPES, ...Object.keys(BUILT_IN_SOURCES)]);
  const skip = noteless(names, owner, attr) ? NOTE_SOURCES : [];
  return [
    ...names.components.filter(c => accepts.has(c.type) && c.name !== owner.name).map(c => c.name),
    ...Object.keys(BUILT_IN_SOURCES).filter(s => accepts.has(s) && !skip.includes(s)),
    ...MOTION_SOURCES.filter(s => !names.components.some(c => c.name === s)),
  ];
}

// Played rather than written: the built-ins, and how a phone is held
const MOTION_SAYS = { tilt: 'tip the phone side to side', lean: 'lean the phone away or toward you' };
const isPlayed = (names, s) => Object.hasOwn(BUILT_IN_SOURCES, s)
  || (MOTION_SOURCES.includes(s) && !names.components.some(c => c.name === s));
const moveDetail = (names, what, s) => `move ${what} with ${s}${MOTION_SAYS[s] && isPlayed(names, s) ? `: ${MOTION_SAYS[s]}` : ''}`;

// A new source for a number: a modulator that doesn't exist yet, written
// with the line that uses it
function newSources(attr) {
  const accepts = new Set(attr?.acceptsModulation || MODULATOR_TYPES);
  return MODULATOR_TYPES.filter(t => accepts.has(t)).map(type => ({ label: `new ${type}`, type }));
}

// "move pitch": what could move the number on (or above) the line
function moveGroup(lines, names, owner, line) {
  const target = numberLine(lines, owner, line);
  if (target === null) return null;
  const word = firstWord(lines[target]);
  const attr = attributeOf(owner, word);
  const present = new Set();
  for (let k = target + 1; k <= subtreeEnd(lines, target, owner.end); k++) {
    if (firstWord(lines[k]) === 'modulation') present.add(lines[k].trim().split(/\s+/)[1]);
  }
  // The document's own, then a new one, then how it's played
  const sources = sourcesFor(names, owner, attr).filter(s => !present.has(s));
  const moved = s => ({ label: s, detail: moveDetail(names, word, s), act: { type: 'modulate', source: s, line: target } });
  const items = [
    ...sources.filter(s => !isPlayed(names, s)).map(moved),
    ...newSources(attr).map(({ label, type }) => ({
      label, detail: `${COMPONENT_SCHEMAS[type].description}, moving ${word}`,
      act: { type: 'modulate-new', kind: type, name: freshName(names.words), line: target },
    })),
    ...sources.filter(s => isPlayed(names, s)).map(moved),
  ];
  return items.length ? { name: `move ${word}`, items } : null;
}

// Where a new filter starts, so adding one can be heard: a setting that's
// left out lets everything through (schemas.js)
const STARTS = { lowpass: { frequency: 1000 }, highpass: { frequency: 300 } };

/** What a new component is written with for a setting, or undefined */
export function startValue(kind, attr) {
  return STARTS[kind]?.[attr] ?? COMPONENT_SCHEMAS[kind]?.attributes?.[attr]?.default ?? undefined;
}

/** A component's short form: its kind, with its main setting's default */
export function shortForm(kind) {
  const schema = COMPONENT_SCHEMAS[kind];
  const value = schema.main ? startValue(kind, schema.main) : undefined;
  return value === undefined ? kind : `${kind} ${value}`;
}

const FILTERS = new Set(['lowpass', 'highpass', 'bandpass', 'notch']);

// Filters and effects to write under what takes them, in the short form
function addGroups(owner, names, lineAct) {
  const takes = new Set(['filter', 'effect'].flatMap(a => owner.schema.attributes?.[a]?.acceptsComponents || []));
  if (!takes.size) return [];
  const items = (kinds) => kinds.map(kind => ({ label: kind, detail: COMPONENT_SCHEMAS[kind].description, act: lineAct(shortForm(kind)) }));
  const kinds = Object.keys(COMPONENT_SCHEMAS).filter(k => takes.has(k));
  return [
    { name: 'add a filter', items: items(kinds.filter(k => FILTERS.has(k))) },
    { name: 'add an effect', items: items(kinds.filter(k => !FILTERS.has(k))) },
    { name: 'modules', items: names.modules.filter(m => !m.pattern).map(m => ({ label: m.name, detail: 'your module', act: lineAct(m.name) })) },
  ];
}

// A filter or effect on its own is heard only where something names it:
// what could, that doesn't yet
function useGroup(lines, owner) {
  if (!owner.name || owner.indent > 0) return null;
  const items = [];
  for (const b of topBlocks(lines)) {
    const [type, name] = lines[b.header].trim().split(/\s+/);
    const attributes = schemaOf(type)?.attributes;
    if (b.header === owner.line || !attributes) continue;
    const setting = ['filter', 'compressor', 'effect'].find(a => attributes[a]?.acceptsComponents?.includes(owner.type));
    if (!setting) continue;
    const body = lines.slice(b.header + 1, b.end + 1).filter(l => !isBlank(l) && !isComment(l));
    if (body.some(l => l.trim().split(/[\s,]+/).includes(owner.name))) continue;
    // (one filter is all a filter line holds; another would replace it)
    if (!attributes[setting].list && body.some(l => firstWord(l) === setting)) continue;
    const indent = body.length ? indentOf(body[0]) : 2;
    items.push({
      label: `on ${type === 'master' ? 'master' : name || type}`,
      detail: `hear it: writes ${setting} ${owner.name} there`,
      act: { type: 'line', content: `${setting} ${owner.name}`, indent, after: b.header },
    });
  }
  return items.length ? { name: 'use it', items } : null;
}

const TURNED = new Set(Object.keys(COMPONENT_SCHEMAS).filter(k => COMPONENT_SCHEMAS[k].role === 'processor'));

// A setting with no usual value and nothing written yet: a few to start from
function startingNumbers(attr) {
  if (typeof attr.min !== 'number' || typeof attr.max !== 'number' || attr.type === AttributeType.ENUM) return [];
  const mid = (attr.min + attr.max) / 2;
  const step = attr.type === AttributeType.INTEGER || attr.max - attr.min > 10 ? 1 : 0.1;
  const round = v => Number((Math.round(v / step) * step).toFixed(2));
  return [...new Set([attr.min, round((attr.min + mid) / 2), round(mid), attr.max])].map(String);
}

/** Whether anything can follow a setting's name; one with nothing isn't offered */
const hasValues = (names, owner, word, attr) => valueOptions(names, owner, word, attr, true).length > 0;

// Settings whose values are names the document gives something
const NAMED_VALUES = {
  turns: n => n.components.filter(c => TURNED.has(c.type)).flatMap(c => [`${c.name} off`, `${c.name} on`]),
  goes: n => n.parts.map(p => `to ${p}`),
  range: () => ['c1 b2', 'c3 b5'],
  scene: n => n.scenes,
  starts: n => n.tracks,
  stops: n => n.tracks,
  instrument: n => n.instruments,
  from: n => n.devices,
};

/** What can be written as this setting's value: { group, values }[] */
function valueOptions(names, owner, word, attr, blank = false) {
  if (word === 'modulation') {
    return [{ group: 'sources', values: sourcesFor(names, owner, null) }];
  }
  if (!attr) return [];
  const out = [];
  if (attr.type === AttributeType.COMPONENT_REF) {
    const accepts = new Set(attr.acceptsComponents || []);
    out.push({ group: 'components', values: names.components.filter(c => accepts.has(c.type) && c.name !== owner.name).map(c => (word === 'send' ? `${c.name} 30` : c.name)) });
  }
  if (blank) out.push({ group: 'numbers', values: startingNumbers(attr) });
  if (attr.type === AttributeType.ENUM) {
    const named = NAMED_VALUES[word]?.(names) || [];
    out.push({ group: 'choices', values: [...new Set([...named, ...(attr.values || []).map(String)])] });
  }
  if (attr.canReference?.includes(AttributeType.VARIABLE_REF)) {
    out.push({ group: 'variables', values: names.variables });
  }
  return out.filter(g => g.values.length);
}

function ownerLabel(owner) {
  return owner.name ? `${owner.name} · ${owner.type}` : owner.type;
}

/**
 * What the palette offers with the cursor at `head` (an offset into
 * `text`): { kind: 'top' } or { kind: 'block' | 'value', heading, owner,
 * line, groups: [{ name, items }] }. Each item: { label, act }, where act
 * is { type: 'kind', kind } | { type: 'line', content, indent, at?, after? }
 * | { type: 'replace', line, value } | { type: 'modulate', source, line }.
 */
export function paletteContext(text, head) {
  const lines = text.split('\n');
  const line = text.slice(0, head).split('\n').length - 1;
  const col = head - (text.lastIndexOf('\n', head - 1) + 1);
  const score = scoreContext(lines, line, col) || otherContext(lines, line);
  if (score) return score;
  const owner = ownerAt(lines, line);
  if (!owner) return { kind: 'top' };
  const names = documentNames(lines);
  const lineText = lines[line];

  // After a setting's name: what goes there
  if (line !== owner.line && !isBlank(lineText) && !isComment(lineText)) {
    const m = VALUE_AT.exec(lineText);
    if (m && col >= m[0].length) {
      const word = m[2];
      const options = valueOptions(names, owner, word, attributeOf(owner, word), !valueSpan(lineText) || valueSpan(lineText).from === valueSpan(lineText).to);
      if (options.length) {
        return {
          kind: 'value',
          heading: `${word} · ${owner.name || owner.type}`,
          setting: word,
          owner,
          line,
          groups: [
            ...options.map(o => ({ name: o.group, items: o.values.map(v => ({ label: v, act: { type: 'replace', line, value: v } })) })),
            // and, after a number, what could move it
            moveGroup(lines, names, owner, line),
          ].filter(Boolean),
        };
      }
    }
  }

  // In the block: settings to add, components to name, sources to move it
  const written = new Map(); // setting -> [line]
  for (let k = owner.line + 1; k <= owner.end; k++) {
    if (isBlank(lines[k]) || isComment(lines[k]) || indentOf(lines[k]) !== owner.bodyIndent) continue;
    const w = firstWord(lines[k]);
    if (!written.has(w)) written.set(w, []);
    written.get(w).push(k);
  }
  const place = blockPlace(lines, owner, line);
  const lineAct = (content) => ({ type: 'line', content, indent: owner.bodyIndent, ...place });

  const settings = [];
  const links = [];
  for (const [attrName, attr] of Object.entries(owner.schema.attributes || {})) {
    if (attr.type === AttributeType.COMPONENT_REF) {
      const accepts = new Set(attr.acceptsComponents || []);
      for (const c of names.components) {
        if (!accepts.has(c.type) || c.name === owner.name) continue;
        // A single reference already written is replaced; a list grows,
        // and a name already in it is still offered: the sound can pass
        // through the same effect twice
        const existing = attr.list ? undefined : written.get(attrName)?.[0];
        const named = attrName === 'send' ? `${c.name} 30` : c.name; // a send says how much
        links.push({
          label: `${attrName} ${c.name}`,
          act: existing !== undefined
            ? { type: 'replace', line: existing, value: named }
            : lineAct(`${attrName} ${named}`),
        });
      }
    }
    if (written.has(attrName) && !attr.list) continue;
    const value = attr.default === undefined || attr.default === null ? '' : String(attr.default);
    if (value === '' && !attr.flag && !hasValues(names, owner, attrName, attr)) continue;
    settings.push({ label: attrName, detail: attr.description, act: lineAct(value === '' ? `${attrName} ` : `${attrName} ${value}`) });
  }

  // On a number (or a line nested under one): what could move it, first
  const groups = [
    moveGroup(lines, names, owner, line),
    useGroup(lines, owner),
    { name: 'settings', items: settings },
    { name: 'link', items: links },
    ...addGroups(owner, names, lineAct),
  ].filter(Boolean);

  // An instrument, a note, a key or a pad holds its own components: each
  // kind, nested (a delay or reverb is shared, so an instrument has none;
  // a mix is the document's or an instrument's)
  if (HOLDERS.has(owner.type) && owner.indent === 0) {
    const items = Object.keys(COMPONENT_SCHEMAS).filter(k => (owner.type === 'instrument' ? !['delay', 'reverb'].includes(k) : k !== 'mix')).map(kind => ({
      label: kind,
      detail: COMPONENT_SCHEMAS[kind].description,
      act: lineAct(nestedComponent(kind, freshName(names.words))),
    }));
    groups.push({ name: 'components', items });
  }

  return {
    kind: 'block',
    heading: ownerLabel(owner),
    owner,
    line,
    groups: groups.filter(g => g.items.length),
  };
}

/** The number setting the line is, or is nested under, in its owner; or null */
export function numberLine(lines, owner, line) {
  if (line <= owner.line || line > owner.end || isBlank(lines[line])) return null;
  for (let k = line; k > owner.line; k--) {
    if (isBlank(lines[k]) || isComment(lines[k])) continue;
    if (indentOf(lines[k]) > owner.bodyIndent) continue;
    if (indentOf(lines[k]) < owner.bodyIndent) return null;
    return isNumeric(attributeOf(owner, firstWord(lines[k]))) ? k : null;
  }
  return null;
}

// Where a click puts a new line in the block: on the cursor's line if it
// is blank, otherwise after the cursor's line and what's nested under it
function blockPlace(lines, owner, line) {
  if (line > owner.line && isBlank(lines[line])) return { at: line };
  if (line === owner.line) return { after: owner.line };
  return { after: subtreeEnd(lines, line, owner.end) };
}


/** A name not yet written anywhere in the document */
export function freshName(words) {
  const free = variable_names.find(n => !words.has(n));
  if (free) return free;
  let i = 2;
  while (words.has(`sound${i}`)) i++;
  return `sound${i}`;
}

// A component written inside an instrument: its header and its defaults,
// nested a step further (several lines, joined by actChange)
function nestedComponent(kind, name) {
  const out = [`${kind} ${name}`];
  for (const attr of Object.keys(COMPONENT_SCHEMAS[kind].attributes || {})) {
    if (attr === 'color') continue;
    const value = startValue(kind, attr);
    if (value !== undefined) out.push(`  ${attr} ${value}`);
  }
  return out.join('\n');
}

// The loop or song block a line is in (or a blank indented line just after it)
function scoreBlockAt(lines, i) {
  const blocks = topBlocks(lines);
  let block = blocks.find(b => i >= b.header && i <= b.end);
  if (!block && isBlank(lines[i]) && /^[ \t]+$/.test(lines[i])) {
    block = [...blocks].reverse().find(b => b.end < i);
    if (block && blocks.some(b => b.start > block.end && b.start <= i)) block = null;
  }
  if (!block) return null;
  const type = firstWord(lines[block.header]);
  return type === 'loop' || type === 'song' ? { ...block, type, name: lines[block.header].trim().split(/\s+/)[1] || null } : null;
}

// A part of the score as an owner: its line, last line and body indent
function scorePart(lines, at, end, type, name) {
  let bodyIndent = indentOf(lines[at]) + 2;
  for (let k = at + 1; k <= end; k++) {
    if (!isBlank(lines[k]) && !isComment(lines[k])) { bodyIndent = indentOf(lines[k]); break; }
  }
  return { line: at, indent: indentOf(lines[at]), type, name, end, bodyIndent };
}

/**
 * In a loop or a song: what can be written there. A loop takes tracks
 * (or notes and rests itself); a track takes an instrument, its volume
 * and step, notes, rests and phrases; after "instrument", the document's
 * instruments. A song's rows name the loop's tracks.
 */
function scoreContext(lines, line, col) {
  const block = scoreBlockAt(lines, line);
  if (!block) return null;
  const names = documentNames(lines);
  const end = Math.max(block.end, line);
  const lineText = lines[line];

  if (block.type === 'song') {
    const owner = scorePart(lines, block.header, end, 'song', null);
    const place = blockPlace(lines, owner, line);
    const row = (content) => ({ label: content, act: { type: 'line', content, indent: owner.bodyIndent, ...place } });
    const groups = [];
    if (names.tracks.length > 1) groups.push({ name: 'rows', items: [row(`2 bars ${names.tracks.join(' ')}`)] });
    groups.push({ name: 'tracks', items: names.tracks.map(t => row(`2 bars ${t}`)) });
    return { kind: 'block', heading: 'song', owner, line, groups: groups.filter(g => g.items.length) };
  }

  // After "instrument" in a track: the document's instruments
  const m = VALUE_AT.exec(lineText);
  if (m && m[2] === 'instrument' && m[1].length > 0 && col >= m[0].length && names.instruments.length) {
    return {
      kind: 'value',
      heading: 'instrument · track',
      owner: scorePart(lines, block.header, end, 'loop', block.name),
      line,
      groups: [{ name: 'instruments', items: names.instruments.map(v => ({ label: v, act: { type: 'replace', line, value: v } })) }],
    };
  }

  // The track the line is in, if any: tracks sit at the loop's body
  // indent, so a line deeper than that belongs to the track above it (a
  // blank line goes by its own indent: where Enter left the cursor)
  const level = scorePart(lines, block.header, end, 'loop', null).bodyIndent;
  let track = null;
  const ref = isBlank(lineText) ? (lineText.length ? indentOf(lineText) : null) : indentOf(lineText);
  if (!isBlank(lineText) && firstWord(lineText) === 'track') track = line;
  else if (ref !== null && ref > level) {
    for (let k = line - 1; k > block.header; k--) {
      if (isBlank(lines[k]) || isComment(lines[k]) || indentOf(lines[k]) > level) continue;
      if (firstWord(lines[k]) === 'track') track = k;
      break;
    }
  }

  if (track !== null) {
    const owner = scorePart(lines, track, subtreeEnd(lines, track, end), 'track', lines[track].trim().split(/\s+/)[1] || null);
    if (line > owner.end && !isBlank(lineText)) owner.end = line;
    const place = blockPlace(lines, { ...owner, end: Math.max(owner.end, line) }, line);
    const lineAct = (content) => ({ type: 'line', content, indent: owner.bodyIndent, ...place });
    const written = new Map();
    for (let k = owner.line + 1; k <= owner.end; k++) {
      if (indentOf(lines[k]) === owner.bodyIndent && !isBlank(lines[k])) written.set(firstWord(lines[k]), k);
    }
    const settings = [];
    if (!written.has('volume')) settings.push({ label: 'volume', act: lineAct('volume 80') });
    if (!written.has('step')) settings.push({ label: 'step', act: lineAct('step 1/16') });
    const instruments = names.instruments.map(v => ({
      label: `instrument ${v}`,
      act: written.has('instrument') ? { type: 'replace', line: written.get('instrument'), value: v } : lineAct(`instrument ${v}`),
    }));
    const patterns = names.patterns.map(p => ({ label: `pattern ${p}`, act: lineAct(`pattern ${p}`) }));
    const notes = [
      { label: 'note c4', act: lineAct('note c4') },
      { label: 'note c4 for 2', act: lineAct('note c4 for 2') },
      { label: 'rest', act: lineAct('rest') },
      // (a track holds phrases or loose notes, not both)
      ...(['note', 'rest', 'pattern'].some(w => written.has(w)) ? [] : [{ label: 'phrase', act: lineAct(`phrase ${freshName(names.words)}\n  note c4`) }]),
    ];
    return {
      kind: 'block',
      heading: `${owner.name || 'track'} · track`,
      owner,
      line,
      groups: [{ name: 'instruments', items: instruments }, { name: 'patterns', items: patterns }, { name: 'settings', items: settings }, { name: 'notes', items: notes }].filter(g => g.items.length),
    };
  }

  const owner = scorePart(lines, block.header, end, 'loop', block.name);
  const place = blockPlace(lines, owner, line);
  const lineAct = (content) => ({ type: 'line', content, indent: owner.bodyIndent, ...place });
  const hasTracks = names.tracks.length > 0 && lines.slice(block.header, end + 1).some(l => firstWord(l) === 'track');
  const inst = names.instruments[0];
  const items = [
    { label: 'track', act: lineAct([`track ${freshName(names.words)}`, ...(inst ? [`  instrument ${inst}`] : []), '  note c4'].join('\n')) },
    { label: 'step', act: lineAct('step 1/8') },
  ];
  const notes = hasTracks ? [] : [
    { label: 'note c4', act: lineAct('note c4') },
    { label: 'rest', act: lineAct('rest') },
  ];
  return {
    kind: 'block',
    heading: `${block.name || 'loop'} · loop`,
    owner,
    line,
    groups: [{ name: 'add', items }, { name: 'notes', items: notes }].filter(g => g.items.length),
  };
}

// What changes a pattern, one line each (src/dsl/pattern-lines.js)
const PATTERN_CHANGES = [
  ['speed 2x', 'twice as fast'],
  ['reverse', 'backwards'],
  ['up 1 octave', 'or some semitones: up 7 semitones'],
  ['down 1 octave', 'or some semitones: down 7 semitones'],
  ['late by half a step', 'a little after the beat'],
  ['early by half a step', 'a little before it'],
  ['start from step 2', 'turned round to begin there'],
  ['chance 50', 'how often each note plays, in percent'],
  ['every 4th time', 'a change now and then: what it does goes under it'],
];
// What an lfo can move in a pattern, and what each does
const FOLLOWS = [
  ['pitch by 1 octave', 'its notes rise and fall with the wave, in the key if there is one'],
  ['velocity from 40 to 120', 'soft at the bottom of the wave, hard at the top'],
  ['length from 0.5 to 3 steps', 'short at the bottom of the wave, long at the top'],
];
const STEP_OPTIONS = [
  ['accent', 'played harder'], ['slide', 'glides into the next step'], ['chance 50', 'how often it plays, in percent'],
  ['length 2', 'how long, in steps'], ['velocity 90', 'how hard, 1 to 127'], ['chord minor', 'a chord on this step'],
];

/** Blocks the schemas don't describe: a variable, a pattern, a scene, a device, a module */
function otherContext(lines, line) {
  const blocks = topBlocks(lines);
  let block = blocks.find(b => line >= b.header && line <= b.end);
  if (!block && isBlank(lines[line]) && /^[ \t]+$/.test(lines[line])) {
    block = [...blocks].reverse().find(b => b.end < line);
    if (block && blocks.some(b => b.start > block.end && b.start <= line)) block = null;
  }
  if (!block) return null;
  const [type, name] = lines[block.header].trim().split(/\s+/);
  if (!['variable', 'pattern', 'scene', 'device', 'module'].includes(type)) return null;
  const names = documentNames(lines);
  const owner = scorePart(lines, block.header, Math.max(block.end, line), type, name || null);
  const lineAct = (content) => ({ type: 'line', content, indent: owner.bodyIndent, ...blockPlace(lines, owner, line) });
  const add = ([content, detail]) => ({ label: content.split('\n')[0], detail, act: lineAct(content) });
  const body = lines.slice(owner.line + 1, owner.end + 1).filter(l => !isBlank(l) && !isComment(l));
  const written = new Set(body.filter(l => indentOf(l) === owner.bodyIndent).map(firstWord));
  const here = firstWord(lines[line]);
  let groups = [];

  if (type === 'variable') {
    const header = lines[owner.line].replace(/\s+#.*$/, '');
    const value = /=\s*(-?\d*\.?\d+)\s*$/.exec(header);
    if (value) {
      const top = Math.max(1, Math.abs(Number(value[1])) * 2);
      groups.push({ name: 'range', items: [{ label: `[0, ${top}]`, detail: 'how far its slider goes', act: { type: 'append', line: owner.line, content: `[0, ${top}]` } }] });
    }
    if (/=\s*-?\d/.test(header)) {
      const present = new Set(body.filter(l => firstWord(l) === 'modulation').map(l => l.trim().split(/\s+/)[1]));
      groups.push({ name: `move ${name}`, items: [
        ...sourcesFor(names, owner, null).filter(s => !present.has(s)).map(s => ({ label: s, detail: moveDetail(names, name, s), act: { type: 'modulate', source: s, line: owner.line } })),
        ...newSources(null).map(n => ({ label: n.label, detail: COMPONENT_SCHEMAS[n.type].description, act: { type: 'modulate-new', kind: n.type, name: freshName(names.words), line: owner.line } })),
      ] });
    }
  } else if (type === 'pattern') {
    // (one that plays this one, itself or through others, can't be played by it)
    const reaches = (p, seen = new Set()) => p === name || (!seen.has(p) && !!seen.add(p) && (names.plays.get(p) || []).some(q => reaches(q, seen)));
    const others = names.patterns.filter(p => !reaches(p));
    const changed = body.some(l => isPatternWord(firstWord(l)));
    if (/^\d+$/.test(here) && !/\brest\b/.test(lines[line])) {
      const has = new Set(lines[line].trim().split(/\s+/));
      groups.push({ name: 'this step', items: STEP_OPTIONS.filter(([o]) => !has.has(o.split(' ')[0]))
        .map(([content, detail]) => ({ label: content, detail, act: { type: 'append', line, content } })) });
    }
    if (!changed) {
      const steps = Number(body.map(l => /^\s*steps\s+(\d+)/.exec(l)?.[1]).find(Boolean) || 16);
      const taken = new Set(body.map(l => Number(firstWord(l))).filter(Number.isFinite));
      const from = /^\d+$/.test(here) ? Number(here) : 0;
      let next = from + 1;
      while (taken.has(next)) next++;
      if (next <= steps) groups.push({ name: 'steps', items: [add([`${next} c3`, 'the step, and the note it plays'])] });
    }
    const settings = [['steps 16', 'how many steps'], ['step 1/16', 'how long each step is'], ['swing 60', 'every other step late'], ['gate 80', 'how much of its step a note lasts, in percent'], ['glide 60', 'how long a slide takes, in ms']];
    groups.push({ name: 'settings', items: settings.filter(([c]) => !written.has(c.split(' ')[0]))
      .map(([content, detail]) => ({ label: content, detail, act: { type: 'line', content, indent: owner.bodyIndent, after: owner.line } })) });
    groups.push({ name: 'patterns', items: others.flatMap(p => [
      { ...add([`play ${p}`, 'play it, along with any others']), act: endAct(lines, owner, `play ${p}`) },
      { ...add([`then ${p}`, 'play it next']), act: endAct(lines, owner, `then ${p}`) },
    ]) });
    const lfos = names.components.filter(c => c.type === 'lfo').map(c => c.name);
    if (here === 'follow') {
      groups.push({ name: 'this line', items: lfos.flatMap(lfo => FOLLOWS.map(([what, detail]) => (
        { label: `${lfo} in ${what}`, detail, act: { type: 'replace', line, value: `${lfo} in ${what}` } }))) });
    }
    if (body.length) {
      // With no lfo yet, the line brings one: 7 beats, so it drifts against the bar
      const wave = lfos.length ? null : freshName(names.words);
      groups.push({ name: 'keep it changing', items: (wave ? [wave] : lfos).flatMap(lfo => FOLLOWS.map(([what, detail]) => ({
        label: `follow ${lfo} in ${what}`,
        detail: wave ? `${detail}; writes the lfo too` : detail,
        act: { ...endAct(lines, owner, `follow ${lfo} in ${what}`), ...(wave && { also: `lfo ${wave}\n  rate 7 beats\n  wave triangle` }) },
      }))) });
      groups.push({ name: 'change it', items: [
        ...PATTERN_CHANGES.map(([c, detail]) => ({ label: c, detail, act: endAct(lines, owner, c === 'every 4th time' ? `${c}\n  reverse` : c) })),
        ...names.modules.filter(m => m.pattern).map(m => ({ label: m.name, detail: 'your module', act: endAct(lines, owner, m.name) })),
      ] });
    }
  } else if (type === 'scene') {
    const items = [];
    for (const b of topBlocks(lines)) {
      const header = lines[b.header].replace(/\s+#.*$/, '').trim();
      const v = /^variable\s+([A-Za-z_]\w*)\s*=\s*([^\s[]+)/.exec(header);
      if (v && !written.has(v[1])) items.push(add([`${v[1]} ${v[2]}`, 'the variable, while the scene is on']));
      const [kind, part] = header.split(/\s+/);
      if (!COMPONENT_SCHEMAS[kind] || !nameOn(header)) continue;
      for (const l of lines.slice(b.header + 1, b.end + 1)) {
        const m = /^\s+([A-Za-z_]\w*)\s+(-?\d*\.?\d+)\s*(?:#.*)?$/.exec(l);
        if (m && COMPONENT_SCHEMAS[kind].attributes[m[1]] && !written.has(`${part}.${m[1]}`)) items.push(add([`${part}.${m[1]} ${m[2]}`, 'its setting, while the scene is on']));
      }
    }
    groups.push({ name: 'set', items });
  } else if (type === 'device') {
    groups.push({ name: 'settings', items: [
      ...(written.has('clock') ? [] : [['clock in', 'follow its tempo, start and stop'], ['clock out', 'send it the tempo, start and stop']]),
      ['sends cc 74 64', 'send it a controller value, or a variable'],
    ].map(add) });
  } else {
    groups.push({ name: 'settings', items: [
      ...(written.has('input') ? [] : [['input', 'the sound that comes in from where it\'s used']]),
      [`setting ${freshName(names.words)} = 50 [0, 100]`, 'a number whoever uses it can set'],
    ].map(add) });
    groups.push({ name: 'components', items: Object.keys(COMPONENT_SCHEMAS).map(kind => add([shortForm(kind), COMPONENT_SCHEMAS[kind].description])) });
  }
  groups = groups.filter(g => g.items.length);
  return { kind: 'block', heading: name ? `${name} · ${type}` : type, owner, line, groups };
}

// At the end of a block, whatever line the cursor is on
function endAct(lines, owner, content) {
  let after = owner.end;
  while (after > owner.line && isBlank(lines[after])) after--;
  return { type: 'line', content, indent: owner.bodyIndent, after };
}

/**
 * Where a line dropped between lines `after` and `after + 1` goes in the
 * owner: never before its header, never past its end, never between a
 * setting and what's nested under it. Returns { after } or null (outside).
 */
export function dropPlace(lines, owner, after) {
  if (after < owner.line || after > owner.end) return null;
  let a = after;
  // (past the setting the gap falls inside of)
  while (a + 1 <= owner.end && (isBlank(lines[a + 1]) ? false : indentOf(lines[a + 1]) > owner.bodyIndent)) a++;
  return { after: a };
}

// Offsets of a line's start and end
function lineRange(lines, i) {
  const from = lines.slice(0, i).join('\n').length + (i > 0 ? 1 : 0);
  return { from, to: from + lines[i].length };
}

/**
 * The change an act makes: { changes, caret }. `place` overrides where a
 * line goes ({ after } from a drop); `line` overrides the target line of
 * a replace or a modulate (a drop on another line).
 */
export function actChange(text, act, override = {}) {
  const lines = text.split('\n');
  if (act.type === 'line') {
    const pad = ' '.repeat(act.indent);
    const place = override.place || act;
    // Several lines (a nested component, a new track) keep their shape;
    // the caret ends the first
    const [first, ...rest] = act.content.split('\n');
    const tail = rest.map(l => `\n${pad}${l}`).join('');
    if (place.at !== undefined) {
      const { from, to } = lineRange(lines, place.at);
      return { changes: { from, to, insert: pad + first + tail }, caret: from + pad.length + first.length };
    }
    const { to } = lineRange(lines, place.after);
    const insert = `\n${pad}${first}${tail}`;
    const change = { from: to, insert };
    const caret = to + 1 + pad.length + first.length;
    if (!act.also) return { changes: change, caret };
    // (and a block of its own that the line names, after this one)
    const block = topBlocks(lines).find(b => place.after >= b.header && place.after <= b.end);
    return { changes: [change, { from: lineRange(lines, block.end).to, insert: `\n\n${act.also}` }], caret };
  }
  if (act.type === 'replace') {
    const line = override.line ?? act.line;
    const { from } = lineRange(lines, line);
    const span = valueSpan(lines[line]);
    if (!span) {
      // `  wave` with no space yet: the value goes after it
      const end = from + lines[line].replace(/\s+$/, '').length;
      const insert = ` ${act.value}`;
      return { changes: { from: end, to: from + lines[line].length, insert }, caret: end + insert.length };
    }
    return {
      changes: { from: from + span.from, to: from + span.to, insert: act.value },
      caret: from + span.from + act.value.length,
    };
  }
  if (act.type === 'append') {
    // More words on a line, before any comment
    const { from } = lineRange(lines, act.line);
    const code = lines[act.line].replace(/\s+#(\s.*)?$/, '').replace(/\s+$/, '');
    const insert = ` ${act.content}`;
    return { changes: { from: from + code.length, insert }, caret: from + code.length + insert.length };
  }
  if (act.type === 'modulate-new') {
    // The line that uses it, and the modulator itself after the block
    const line = override.line ?? act.line;
    const use = actChange(text, { type: 'modulate', source: act.name }, { line });
    const blocks = topBlocks(lines);
    const block = blocks.find(b => line >= b.header && line <= b.end);
    const { to } = lineRange(lines, block.end);
    const made = `\n\n${nestedComponent(act.kind, act.name)}`;
    return {
      changes: [use.changes, { from: to, insert: made }],
      caret: use.caret,
    };
  }
  if (act.type === 'modulate') {
    const line = override.line ?? act.line;
    const end = subtreeEnd(lines, line, lines.length - 1);
    const { to } = lineRange(lines, end);
    const insert = `\n${' '.repeat(indentOf(lines[line]) + 2)}modulation ${act.source}`;
    return { changes: { from: to, insert }, caret: to + insert.length };
  }
  return null;
}

/**
 * Can a value item go on line `line` (a drop)? Only where the setting
 * there takes it. A modulate item needs a number setting.
 */
export function acceptsOn(text, act, line) {
  const lines = text.split('\n');
  if (line < 0 || line >= lines.length || isBlank(lines[line]) || isComment(lines[line])) return false;
  if (act.type === 'replace' && firstWord(lines[line]) === 'instrument' && indentOf(lines[line]) > 0 && scoreBlockAt(lines, line)) {
    return documentNames(lines).instruments.includes(act.value);
  }
  const owner = ownerAt(lines, line);
  if (!owner || line === owner.line) return false;
  if (act.type === 'modulate' || act.type === 'modulate-new') {
    return indentOf(lines[line]) === owner.bodyIndent && isNumeric(attributeOf(owner, firstWord(lines[line])));
  }
  if (act.type === 'replace') {
    const word = firstWord(lines[line]);
    const options = valueOptions(documentNames(lines), owner, word, attributeOf(owner, word));
    return options.some(o => o.values.includes(act.value));
  }
  return false;
}
