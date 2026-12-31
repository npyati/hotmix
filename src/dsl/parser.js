import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, IDENTIFIER, identifierRule,
  BUILT_IN_SOURCES, MODULATOR_TYPES, OSCILLATOR_SOURCES, VARIABLE_MODULATION, textRange, externalSource,
} from './schemas.js';
import { instanceStore } from './instance-store.js';
import { ExpressionEvaluator } from './expression.js';
import { parseSynced } from './tempo-sync.js';
import { parseLoop, scoreIdentifier } from './loop.js';
import { parseSong, attachSong } from './song.js';
import { parsePattern, parseScene, stepsWithValues } from './pattern.js';
import { assemblePatterns, eventsAt, followsOf, lockOf } from './pattern-turns.js';
import { readingOf } from './follow.js';
import { resolveNumeric } from '../engine/resolve.js';
import { variable_names } from './name-pool.js';
import { expandModules } from './modules.js';

// The names a component written without one is given, in order (the pool
// repeats a few words)
const AUTO_NAMES = [...new Set(variable_names)];
// A fraction on a header line is a length in bars: `delay 1/8`, `lfo 1/4`
const HEADER_FRACTION = /^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*[dt]?$/;
import { parseOutput } from './output.js';
/**
 * ============================================================================
 * GENERIC PARSER
 * ============================================================================
 *
 * Parses the document text and builds the instance store.
 * Handles 4 element types: triggers (sections), components, attributes,
 * variables, plus an optional arranged loop and song (see loop.js, song.js).
 * Uses schemas for validation and type checking.
 *
 * Pass 1 reads every line. Names (variables, components) may be used
 * before they are declared, so every name a value refers to is resolved in
 * pass 2, once the whole document is known; errors there still point at
 * the line that holds the name.
 */

const NUMERIC_TYPES = new Set([
  AttributeType.NUMBER, AttributeType.INTEGER, AttributeType.PERCENTAGE,
  AttributeType.TIME_MS, AttributeType.TIME_SEC, AttributeType.FREQUENCY,
]);

// A plain number: 50, -3, 0.5, .25
const NUMBER = /^-?(\d+\.?\d*|\.\d+)$/;

// A number with a unit: 300ms, 1.5 s, 2k, 2khz, 50%, 7st, -6db
const WITH_UNIT = /^(-?(?:\d+\.?\d*|\.\d+))\s*(ms|s|hz|khz|k|cents?|st|db|%|bpm)$/i;
const UNIT_WORDS = {
  time: 'milliseconds (ms) or seconds (s)',
  frequency: 'Hz (hz, khz or k)',
  cents: 'cents (or st for semitones)',
  semitones: 'semitones (st)',
  percent: 'a percentage (%)',
  db: 'decibels (db)',
  bpm: 'beats per minute (bpm)',
};
/** What units an attribute takes, by its schema: null if none */
function unitKind(schema) {
  if (!schema) return null;
  if (schema.type === AttributeType.TIME_MS) return 'time';
  if (schema.type === AttributeType.FREQUENCY || schema.unit === 'Hz') return 'frequency';
  if (schema.unit === 'cents') return 'cents';
  if (schema.unit === 'semitones') return 'semitones';
  if (schema.type === AttributeType.PERCENTAGE) return 'percent';
  if (schema.unit === 'dB') return 'db';
  if (schema.unit === 'bpm') return 'bpm';
  return null;
}
/**
 * A number written with a unit, in the attribute's own unit: { n } or
 * { error }. null when the text has no unit.
 */
function withUnit(text, schema) {
  const m = WITH_UNIT.exec(text);
  if (!m) return null;
  const n = parseFloat(m[1]);
  const unit = m[2].toLowerCase();
  const kind = unitKind(schema);
  const factor = {
    time: { ms: 1, s: 1000 },
    frequency: { hz: 1, khz: 1000, k: 1000 },
    cents: { cent: 1, cents: 1, st: 100 },
    semitones: { st: 1 },
    percent: { '%': 1 },
    db: { db: 1 },
    bpm: { bpm: 1 },
  }[kind]?.[unit];
  if (factor === undefined) {
    return { error: kind ? `takes ${UNIT_WORDS[kind]}, not ${unit}` : 'is a plain number: write it without a unit' };
  }
  return { n: n * factor };
}

// A note name where a frequency goes: c5, f#3, bb2
const NOTE_FOR_FREQUENCY = /^([a-g])([#b]?)(-?\d)$/i;
function noteFrequency(text) {
  const m = NOTE_FOR_FREQUENCY.exec(text);
  if (!m) return null;
  const pc = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  const midi = (parseInt(m[3], 10) + 1) * 12 + pc;
  return Math.round(440 * Math.pow(2, (midi - 69) / 12) * 100) / 100;
}

/**
 * A value read from variables carries the attribute's range, so the
 * engine keeps it inside while playing (src/engine/resolve.js): a variable
 * set to 500 plays a volume of 100. Not enumerable, so it stays out of
 * comparisons and serialised copies.
 */
function withRange(ref, schema) {
  const { min, max } = textRange(schema);
  if (min !== -Infinity || max !== Infinity) {
    Object.defineProperty(ref, 'range', { value: { min, max }, enumerable: false });
  }
  return ref;
}

/**
 * Remove a trailing comment: whitespace, then # followed by whitespace or
 * the end of the line. A # inside a value (a CSS colour such as #ff0000)
 * is kept.
 */
function stripComment(line) {
  const m = /\s#(\s|$)/.exec(line);
  return m ? line.slice(0, m.index) : line;
}

// Variables a stored value uses
/**
 * A variable's choices from the text in its brackets: all numbers (three
 * or more), or all words. Null when they mix or a word isn't a name.
 */
function readChoices(parts) {
  if (parts.length < 2 || parts.some(p => p === '')) return null;
  if (parts.every(p => NUMBER.test(p))) return parts.length >= 3 ? parts.map(parseFloat) : null;
  if (parts.every(p => IDENTIFIER.test(p))) return parts;
  return null;
}

function variablesIn(value) {
  if (!value || typeof value !== 'object') return [];
  if (value.type === 'variable_ref') return [value.value];
  if (value.type === 'expression') {
    const check = ExpressionEvaluator.check(value.value);
    return check.ok ? check.variables : [];
  }
  return [];
}

function orList(items) {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

// One name is stored as a plain reference, several as a list
function listValue(items) {
  return items.length > 1 ? items.slice() : items[0];
}

function article(word) {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`;
}

// Edit distance, for "did you mean" on misspelled words at the margin
function distance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/**
 * Match a source-map node against a query descriptor. The query only needs
 * the identifying fields for its kind.
 */
function sourceNodeMatches(node, query) {
  if (!node || !query || node.kind !== query.kind) return false;
  switch (query.kind) {
    case 'variable':
    case 'component':
      return node.name === query.name;
    case 'trigger':
      return node.scopeKey === query.scopeKey;
    case 'song':
    case 'loop':
      return (query.name === undefined || node.name === query.name) &&
        (query.track === undefined || node.track === query.track) &&
        (query.phrase === undefined || node.phrase === query.phrase) &&
        (query.label === undefined || node.label === query.label) &&
        (query.line === undefined || node.line === query.line) &&
        (query.attribute === undefined || node.attribute === query.attribute);
    case 'attribute':
    case 'modulation': {
      if (node.attribute !== query.attribute) return false;
      if (!node.owner || !query.owner || node.owner.kind !== query.owner.kind) return false;
      return node.owner.kind === 'component'
        ? node.owner.name === query.owner.name
        : node.owner.scopeKey === query.owner.scopeKey;
    }
    default:
      return false;
  }
}

/**
 * Parse context - tracks parsing state
 */
class ParseContext {
  constructor() {
    this.reset();
  }

  reset() {
    // Current scope stack
    // Each entry: { type: 'global'|'master'|'note'|'key', key: null|'master'|'note_c4'|'key_a', indent: 0 }
    this.scopeStack = [{ type: 'global', key: null, indent: -1 }];

    // Current component being defined (for attributes)
    // { type, name, scope, scopeKey, indent }
    this.currentComponent = null;

    // Current trigger (section) being defined
    // { type, key }
    this.currentTrigger = null;

    // Current attribute being defined (for modulation)
    this.currentAttribute = null;

    // After a line that failed to open a block, the lines indented deeper
    // than it are skipped (its error explains them)
    this.skipIndent = null;

    // Line number for error reporting
    this.lineNumber = 0;

    // Errors and warnings
    this.errors = [];
    this.warnings = [];

    // line number -> node descriptor (what the line defines/belongs to)
    this.sourceMap = new Map();

    // Where things were declared, for duplicate and unused diagnostics
    this.sectionLines = new Map();   // scopeKey -> line
    this.componentLines = new Map(); // name -> line
    this.variableLines = new Map();  // name -> line (global)
    this.attributeLines = new Map(); // ownerId|attr -> line
    this.lists = new Map(); // ownerId|attr -> { names, refs }: a setting that takes several names, in order

    // Names in values, resolved in pass 2
    this.pending = [];
    // Components some attribute refers to
    this.usedNames = new Set();
    // Components a section (master) refers to: they sound outside any note
    this.masterUsed = new Set();

    // The short form: a component written without a name gets one from the
    // name pool (CL-65). Names the document declares itself are never
    // given out, and variables are known up front so `lowpass brightness`
    // reads as a setting, not a name.
    this.declaredNames = new Set();
    this.declaredVariables = new Set();
    this.autoNames = []; // { line, name, type }
    this.autoNameIndex = 0;
    // The device line above (`device pads = launchpad`), while the lines
    // indented under it are read
    this.currentDevice = null;
  }

  getCurrentScope() {
    return this.scopeStack[this.scopeStack.length - 1];
  }

  pushScope(type, key, indent) {
    this.scopeStack.push({ type, key, indent });
  }

  popScopesToIndent(indent) {
    while (this.scopeStack.length > 1 && this.scopeStack[this.scopeStack.length - 1].indent >= indent) {
      this.scopeStack.pop();
    }
  }

  addError(message, line = this.lineNumber) {
    this.errors.push({ line, message });
  }

  addWarning(message, line = this.lineNumber) {
    this.warnings.push({ line, message });
  }
}

/**
 * Parser class
 */
class Parser {
  constructor(schemas, instanceStore) {
    this.schemas = schemas;
    this.store = instanceStore;
    this.context = new ParseContext();
  }

  /**
   * Main parse function
   * @param {string} text - Document text
   * @returns {object} { success, errors, warnings, sourceMap, loop, loopTempo }
   */
  parse(text) {
    // Reset store and context
    this.store.reset();
    this.context.reset();

    // Modules and `use` lines become plain components first (modules.js);
    // the lines that expansion writes are mapped back below
    this.store.generated = new Set();
    const expanded = expandModules(text, this.moduleSource);
    this.lastModules = expanded;
    const lines = (expanded.changed ? expanded.text : text).split('\n');
    // Kept for looking ahead: a section's `from` line names its device
    this._lines = lines;
    this._name = null;
    let loop = null;
    let song = null;
    let look = null;
    this._scanDeclaredNames(lines);

    // Patterns first: a loop's track can play one written further down
    const patterns = new Map();
    const scenes = new Map();
    const blockAt = new Map(); // line index -> the pattern or scene read there
    for (let i = 0; i < lines.length; i++) {
      if (!/^pattern(?:\s|$)/.test(stripComment(lines[i]))) continue;
      const pattern = parsePattern(lines, i, this._getIndent, this.context);
      if (patterns.has(pattern.name)) {
        this.context.errors.push({ line: pattern.line, message: `A pattern named "${pattern.name}" already exists. Give each pattern a different name.` });
      } else if (pattern.name) {
        patterns.set(pattern.name, pattern);
      }
      blockAt.set(i, pattern);
      i = pattern.endLine - 1;
    }
    assemblePatterns(patterns, this._choosablePatterns(lines, patterns), (line, message) => this.context.errors.push({ line, message, whole: true }));
    this.store.patterns = patterns;
    this.store.scenes = scenes;

    // PASS 1: read every line (sections, components, variables, attributes)
    for (let i = 0; i < lines.length; i++) {
      this.context.lineNumber = i + 1;
      const line = stripComment(lines[i]);

      // Skip empty lines and comments
      if (line.trim() === '' || line.trim().startsWith('#')) {
        continue;
      }

      // A loop or song is read as one block, apart from the instrument
      // store. Inside a loop, "note" is a timed event, never a note section.
      // A pattern (read above) or a scene is a block of its own too
      if (blockAt.has(i)) {
        this._closeBlocks();
        i = blockAt.get(i).endLine - 1;
        continue;
      }
      if (/^scene(?:\s|$)/.test(line)) {
        this._closeBlocks();
        const scene = parseScene(lines, i, this._getIndent, this.context);
        if (scenes.has(scene.name)) this.context.addError(`A scene named "${scene.name}" already exists. Give each scene a different name.`);
        else if (scene.name) scenes.set(scene.name, scene);
        i = scene.endLine - 1;
        continue;
      }
      if (/^\s*(loop|song)(?:\s|$)/.test(line)) {
        const isLoop = /^\s*loop/.test(line);
        if (isLoop && loop) this.context.addError('Only one loop is allowed. Put parallel parts in separate tracks inside it.');
        if (!isLoop && song) this.context.addError('Only one song is allowed. Put the sections in order under one song.');
        this._closeBlocks();
        const context = { errors: this.context.errors, sourceMap: this.context.sourceMap, patterns: this._choosablePatterns(lines, patterns) };
        const block = (isLoop ? parseLoop : parseSong)(lines, i, this._getIndent, context);
        if (isLoop) loop ??= block;
        else song ??= block;
        i = block.endLine - 1;
        continue;
      }
      // An easter egg: "hot mix classic" (or "clarity classic") at the
      // margin puts the app in its one-bit look for as long as the line is
      // there (src/ui/classic-look.js). Listed nowhere on purpose.
      if (/^(?:hot\s+mix|clarity)\s+classic\s*$/i.test(line)) {
        this._closeBlocks();
        look = 'classic';
        continue;
      }
      if (/^\s*\d+\s+(?:bars?|beats?)(?:\s|$)/.test(line)) {
        this.context.addError('Indent each section under "song", e.g. "  2 bars keys bass".');
        continue;
      }
      if (/^\s*(track|phrase)(?:\s|$)/.test(line) && !this.context.currentComponent) {
        // A stray track or phrase ends any skipping, as any other line
        // would; at the margin it also closes the block above it, and the
        // lines indented under it are skipped like any unknown section's
        const indent = this._getIndent(line);
        const skip = this.context.skipIndent;
        if (skip !== null && indent <= skip) this.context.skipIndent = null;
        if (indent === 0) {
          this._closeBlocks();
          this.context.skipIndent = 0;
        }
        this.context.addError(/^\s*track/.test(line)
          ? 'Indent each track under a loop, e.g. "loop dusk" then "  track bass".'
          : 'Indent each phrase directly under a track, e.g. "track keys" then "phrase verse".');
        continue;
      }

      this.parseLine(line);
    }

    // PASS 2: resolve every name now that the whole document is known
    this._resolvePending();
    this._checkModulations();
    this._checkPlayReferences();
    this._checkRouting(loop);
    this._checkUnusedComponents();
    this._checkPairedAttributes();
    this._checkFeedback();
    this._checkInstruments(loop);
    this._checkDevices(loop);
    if (song) attachSong(song, loop, this.context.errors);
    this._checkPatterns(patterns, scenes);
    this._checkTriggerActions(loop, song, scenes);

    if (expanded.changed) this._mapModuleLines(expanded, { loop, song, patterns, scenes });
    for (const e of this.context.errors) delete e.whole;
    this.context.errors.push(...expanded.errors);
    this.context.warnings.push(...expanded.warnings);

    // Source map: line <-> node lookups for editor features
    // (cursor->panel sync, UI->text write-back, diagnostics)
    const lineMap = this.context.sourceMap;
    const sourceMap = {
      lines: lineMap,
      lineToNode: (line) => lineMap.get(line) || null,
      nodeToLine: (query) => {
        for (const [line, node] of lineMap) {
          if (sourceNodeMatches(node, query)) return line;
        }
        return null;
      },
    };

    // A partially typed tempo must not silently reset a playing loop
    let loopTempo = null;
    if (loop) {
      const spec = TRIGGER_SCHEMAS.master.attributes.tempo;
      const raw = this.store.getTriggerAttribute('master', 'tempo');
      loopTempo = raw == null ? spec.default : resolveNumeric(this.store, raw, null, NaN);
      const { min: tempoMin, max: tempoMax } = textRange(spec);
      if (!Number.isFinite(loopTempo) || loopTempo < tempoMin || loopTempo > tempoMax) {
        const line = sourceMap.nodeToLine({
          kind: 'attribute', owner: { kind: 'trigger', scopeKey: 'master' }, attribute: 'tempo',
        });
        this.context.errors.push({ line: line ?? loop.line, message: `Set tempo between ${tempoMin} and ${tempoMax} bpm.` });
      } else this._readFollows(loop, loopTempo);
    }

    // Pass 2 finds some problems after later lines: list them in line order
    const byLine = (a, b) => (a.line ?? Infinity) - (b.line ?? Infinity);
    this.context.errors.sort(byLine);
    this.context.warnings.sort(byLine);

    return {
      success: this.context.errors.length === 0,
      errors: this.context.errors,
      warnings: this.context.warnings,
      sourceMap,
      loop,
      loopTempo,
      look,
      // The instrument's name, from its `name` line (src/doc-name.js)
      name: this._name?.name ?? null,
      // Components written without a name, and the name each was given
      autoNames: this.context.autoNames,
    };
  }

  /**
   * After modules were expanded (modules.js), every line number read from
   * the expanded text goes back to the document's: errors to the line they
   * belong to, and what was generated leaves the source map, so the panel
   * and write-back only ever touch the document's own lines.
   */
  _mapModuleLines({ origin, blame, usedAt }, blocks) {
    const toDoc = (n) => (Number.isInteger(n) && n >= 1 ? origin[n - 1] ?? null : n);
    const toBlame = (n) => (Number.isInteger(n) && n >= 1 ? blame[n - 1] ?? origin[n - 1] ?? n : n);
    for (const list of [this.context.errors, this.context.warnings]) {
      // (a message may name another line too)
      for (const e of list) if (e?.message) e.message = e.message.replace(/\bon line (\d+)/g, (_, n) => `on line ${toBlame(Number(n))}`);
      const said = new Set();
      // (a line that is right by itself but can't do what it says to this
      // pattern is wrong where the module is used)
      for (const e of list) if (e && e.line != null) e.line = e.whole ? usedAt[e.line - 1] ?? toBlame(e.line) : toBlame(e.line);
      // (a mistake in a module is one mistake, however often it's used)
      const once = list.filter(e => {
        const id = `${e?.line} ${e?.message}`;
        return !said.has(id) && said.add(id);
      });
      list.splice(0, list.length, ...once);
    }
    // Components a module wrote: the panel leaves them out (their settings
    // are the module's, written under the line that uses it)
    this.store.generated = new Set();
    for (const [name, line] of this.context.componentLines || []) {
      if (toDoc(line) == null) this.store.generated.add(name);
    }
    const mapped = new Map();
    for (const [line, node] of this.context.sourceMap) {
      const doc = toDoc(line);
      if (doc != null && !mapped.has(doc)) mapped.set(doc, node);
    }
    this.context.sourceMap.clear();
    for (const [line, node] of mapped) this.context.sourceMap.set(line, node);
    this.context.autoNames = (this.context.autoNames || []).filter((a) => toDoc(a.line) != null)
      .map((a) => ({ ...a, line: toDoc(a.line) }));
    // line, endLine, lineNumber, and every setting's (stepLine, swingLine...)
    const isLineKey = (key) => key === 'line' || key === 'lineNumber' || key.endsWith('Line');
    // A block's end, or a setting's line, that a module wrote: the last of
    // the document's own lines before it
    const toOwn = (n) => {
      for (let i = n; i >= 1; i--) if (origin[i - 1] != null) return origin[i - 1];
      return n;
    };
    for (const pattern of blocks.patterns.values()) {
      for (const hit of [...pattern.hits, ...pattern.moves]) if (toDoc(hit.line) == null) hit.after = { own: toOwn(hit.line) };
    }
    const seen = new Set();
    const walk = (v) => {
      if (!v || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      if (v instanceof Map) { for (const x of v.values()) walk(x); return; }
      for (const key of Object.keys(v)) {
        // (`made`: written out by a module or a repeat, so not the text's own)
        if (key === 'line' && Number.isInteger(v.line) && toDoc(v.line) == null) v.made = true;
        // (which copy of a held note its chords are under: loop.js, sameGroup)
        if (key === 'groupLine' && Number.isInteger(v.groupLine) && toDoc(v.groupLine) == null) v.group = v.groupLine;
        if (isLineKey(key) && Number.isInteger(v[key])) v[key] = key === 'line' || key === 'lineNumber' ? toDoc(v[key]) ?? toBlame(v[key]) : toOwn(v[key]);
        else walk(v[key]);
      }
    };
    walk(blocks);
    // (a line that uses a module, and its settings, are still the pattern's)
    for (const { name, line, endLine, made } of blocks.patterns.values()) {
      if (made) continue;
      for (let n = line + 1; n <= endLine; n++) {
        if (!this.context.sourceMap.has(n)) this.context.sourceMap.set(n, { kind: 'pattern', name, line: n, attribute: 'module' });
      }
    }
    // Variables carry their line for write-back; a generated one has none
    const vars = this.store.variables;
    for (const table of [vars.global, ...Object.values(vars.triggers || {})]) {
      for (const [name, meta] of Object.entries(table || {})) {
        if (!meta || typeof meta !== 'object' || meta.lineNumber == null) continue;
        meta.lineNumber = toDoc(meta.lineNumber);
        if (meta.lineNumber == null) this.store.generated.add(name);
      }
    }
  }

  /**
   * Every name the document declares (components, variables), before any
   * line is read: a name the short form gives out must not be one of them
   */
  _scanDeclaredNames(lines) {
    const ctx = this.context;
    const utils = this.schemas.SchemaUtils;
    const types = new Set(utils.getAllComponentTypes());
    const rows = lines.map(raw => stripComment(raw).trim().split(/\s+/));
    for (const [i, words] of rows.entries()) {
      if (words[0] !== 'variable') continue;
      const name = /^variable\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(stripComment(lines[i]).trim())?.[1];
      if (name) {
        ctx.declaredNames.add(name);
        ctx.declaredVariables.add(name);
      }
    }
    for (const words of rows) {
      if (!types.has(words[0]) || !IDENTIFIER.test(words[1] || '')) continue;
      // `lowpass tone`, or a named short form with its main setting:
      // `lowpass tone 800`
      if (words.length === 2) ctx.declaredNames.add(words[1]);
      else if (utils.getComponentSchema(words[0])?.main && !ctx.declaredVariables.has(words[1])) {
        ctx.declaredNames.add(words[1]);
      }
    }
  }

  /**
   * The patterns a track's pattern line can name: each pattern, and each
   * variable at the left margin whose value is a pattern's name (CL-91:
   * `variable bank = one [one, turn]`, then `pattern bank` in a track and
   * `sets bank turn` on a key switches it, as a 303's pattern banks do)
   */
  _choosablePatterns(lines, patterns) {
    const choosable = new Map(patterns);
    for (const raw of lines) {
      const m = /^variable\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Za-z_][\w-]*)\s*(?:\[|$)/.exec(stripComment(raw).trimEnd());
      if (m && !patterns.has(m[1]) && patterns.has(m[2])) choosable.set(m[1], patterns.get(m[2]));
    }
    return choosable;
  }

  /** The next name from the pool that nothing else has */
  _autoName(hint = null) {
    const ctx = this.context;
    const utils = this.schemas.SchemaUtils;
    const taken = (name) => ctx.declaredNames.has(name) || this.store.isNameRegistered(name) ||
      utils.getAllComponentTypes().includes(name) || utils.getAllTriggerTypes().includes(name);
    // Inside a module: its own name (tape_echo, tape_echo_2...)
    if (hint) {
      if (!taken(hint)) return hint;
      let n = 2;
      while (taken(`${hint}_${n}`)) n++;
      return `${hint}_${n}`;
    }
    while (ctx.autoNameIndex < AUTO_NAMES.length) {
      const name = AUTO_NAMES[ctx.autoNameIndex++];
      if (!taken(name)) return name;
    }
    // (past the pool: numbered)
    let n = 2;
    while (taken(`${AUTO_NAMES[0]}${n}`)) n++;
    return `${AUTO_NAMES[0]}${n}`;
  }

  /**
   * What follows a component's type on its header line: its name, or
   * (the short form) nothing, or its main setting (`lowpass 800`, `delay
   * 1/8`, `lowpass brightness` where brightness is a variable)
   */
  _readHeader(type, rest) {
    if (!rest) return { auto: true };
    const main = this.schemas.SchemaUtils.getComponentSchema(type)?.main;
    if (!main) return { name: rest };
    const isName = (word) => IDENTIFIER.test(word) && !this.context.declaredVariables.has(word);
    if (isName(rest)) return { name: rest };
    // A name, then the main setting: `lowpass tone 800`
    const [first, ...more] = rest.split(/\s+/);
    if (more.length && isName(first)) return { name: first, main, value: more.join(' ') };
    return { auto: true, main, value: rest };
  }

  /**
   * The setting of `owner` a component of `type` written under it goes
   * into: the first that takes that type and is a list or not yet set
   */
  _slotFor(owner, type) {
    if (!owner) return null;
    const utils = this.schemas.SchemaUtils;
    const schema = owner.kind === 'component' ? utils.getComponentSchema(owner.type) : utils.getTriggerSchema(owner.type);
    for (const [attribute, attrSchema] of Object.entries(schema?.attributes || {})) {
      if (!attrSchema.acceptsComponents?.includes(type)) continue;
      if (attrSchema.list || !this.context.attributeLines.has(`${owner.id}|${attribute}`)) {
        return { attribute, schema: attrSchema };
      }
    }
    return null;
  }

  /**
   * Is this line, inside component `c`, a component written in place (the
   * short form: `lowpass 800` under an oscillator, or with a name of its
   * own, `lowpass tone 800`)? Only a word that isn't one of the
   * component's own settings, where the component has a setting to take it.
   */
  _isInlineComponent(words) {
    const c = this.context.currentComponent;
    const utils = this.schemas.SchemaUtils;
    const type = words[0];
    if (!this._isComponentType(type) || utils.getAttributeSchema(c.type, type)) return false;
    return !!this._slotFor(this._currentOwner(), type);
  }

  /**
   * Parse a single line (its trailing comment already removed)
   * @param {string} line - Line text
   */
  parseLine(line) {
    const ctx = this.context;
    const indent = this._getIndent(line);
    const content = line.trim();
    const words = content.split(/\s+/);
    const first = words[0];

    // The left margin holds only variables, sections and components; any
    // margin line closes the block above it
    if (indent === 0) {
      ctx.popScopesToIndent(0);
      ctx.currentComponent = null;
      ctx.currentTrigger = null;
      ctx.currentAttribute = null;
      ctx.skipIndent = null;
      ctx.currentDevice = null;

      if (first === 'variable') {
        this._parseVariable(content, indent);
      } else if (first === 'device') {
        this._parseDevice(content);
      } else if (first === 'name') {
        this._parseName(content);
      } else if (this._isTriggerType(first)) {
        this._parseTrigger(words, indent);
      } else if (this._isComponentType(first)) {
        this._parseComponent(words, indent);
      } else {
        this._marginError(first);
        ctx.skipIndent = 0;
      }
      return;
    }

    if (ctx.skipIndent !== null) {
      if (indent > ctx.skipIndent) return;
      ctx.skipIndent = null;
    }

    // Under a device line: clock in, clock out, sends cc 74 64
    if (ctx.currentDevice) {
      this._parseDeviceSetting(words);
      return;
    }

    // Dedenting to (or above) an attribute ends its modulation block; to
    // (or above) a component ends the component's attribute block (and
    // returns to the component it was written under, if any)
    if (ctx.currentAttribute && indent <= ctx.currentAttribute.indent) {
      ctx.currentAttribute = null;
    }
    while (ctx.currentComponent && indent <= ctx.currentComponent.indent) {
      ctx.currentComponent = ctx.currentComponent.parent || null;
    }

    if (first === 'variable') {
      this._parseVariable(content, indent);
      return;
    }

    if (first === 'modulation') {
      this._parseModulation(content, indent);
      return;
    }

    if (ctx.currentComponent) {
      // Inside a component everything is one of its attributes (so an
      // oscillator's `play sparkle` is its play attribute, not a section),
      // except a component written in place without a name: `lowpass 800`
      if (this._isInlineComponent(words)) {
        this._parseComponent(words, indent, ctx.currentComponent);
        return;
      }
      this._parseAttribute(words, indent);
      return;
    }

    const trigger = ctx.currentTrigger;
    if (trigger) {
      if (this.schemas.SchemaUtils.getTriggerAttributeSchema(trigger.type, first)) {
        // A word that is one of the section's own attributes is an
        // attribute (master's `compressor squash`), even if it also names
        // a component type
        this._parseAttribute(words, indent);
      } else if (this._isComponentType(first)) {
        this._parseComponent(words, indent);
      } else if (this._isTriggerType(first)) {
        ctx.addError(`Sections start at the left margin: "${content}" can't go inside ${this._sectionLabel(trigger)}`);
        ctx.skipIndent = indent;
      } else {
        this._parseAttribute(words, indent);
      }
      return;
    }

    ctx.addError(`"${first}" is indented but isn't inside a component or section`);
  }

  /**
   * Close any open section, component and attribute block
   */
  _closeBlocks() {
    const ctx = this.context;
    ctx.popScopesToIndent(0);
    ctx.currentComponent = null;
    ctx.currentTrigger = null;
    ctx.currentAttribute = null;
    ctx.skipIndent = null;
    ctx.currentDevice = null;
  }

  /**
   * `name my bells`: the instrument's name (src/doc-name.js). It says
   * nothing about the sound; one per document.
   */
  _parseName(content) {
    const ctx = this.context;
    const name = content.replace(/^name\s*/, '').trim();
    if (!name) {
      ctx.addError('Write the instrument\'s name after the word: name my bells');
      ctx.skipIndent = 0;
      return;
    }
    if (this._name) {
      ctx.addError(`The instrument is already named on line ${this._name.line}. Keep one name line.`);
      ctx.skipIndent = 0;
      return;
    }
    this._name = { name, line: ctx.lineNumber };
    this._recordSource({ kind: 'name' });
    ctx.skipIndent = 0;
  }

  /**
   * `device pads = launchpad`: a name for the MIDI device whose port name
   * contains the words after =, so `from pads`, `output midi pads` and
   * clock lines can say which device they mean (CL-79, CL-63)
   */
  _parseDevice(content) {
    const ctx = this.context;
    const match = content.match(/^device\s+([^\s=]+)\s*=\s*(.*)$/);
    if (!match || !match[2].trim()) {
      ctx.addError('Name a MIDI device by a piece of its name: device pads = launchpad');
      ctx.skipIndent = 0;
      return;
    }
    const [, name, words] = match;
    const badName = identifierRule(name);
    if (badName) {
      ctx.addError(`Invalid device name "${name}": ${badName}`);
      ctx.skipIndent = 0;
      return;
    }
    const existing = this.store.devices.get(name);
    if (existing) {
      ctx.addError(`A device named "${name}" is already on line ${existing.line}. Give each device a different name.`);
      ctx.skipIndent = 0;
      return;
    }
    const device = { name, match: words.trim().toLowerCase().replace(/\s+/g, ' '), clock: null, sends: [], line: ctx.lineNumber };
    this.store.devices.set(name, device);
    ctx.currentDevice = device;
    this._recordSource({ kind: 'device', name });
  }

  /** A line under a device: `clock in`, `clock out` or `sends cc 74 64 [channel 2]` */
  _parseDeviceSetting(words) {
    const ctx = this.context;
    const device = ctx.currentDevice;
    this._recordSource({ kind: 'device', name: device.name });
    if (words[0] === 'clock') {
      if (words.length !== 2 || !['in', 'out'].includes(words[1])) {
        ctx.addError('Write "clock in" to follow this device\'s tempo, or "clock out" to send it HOT MIX\'s');
      } else if (device.clock && device.clock !== words[1]) {
        ctx.addError(`"${device.name}" can't both send and take the clock: choose clock in or clock out`);
      } else {
        device.clock = words[1];
      }
      return;
    }
    if (words[0] === 'sends') {
      const m = words.join(' ').match(/^sends\s+cc\s+(\d+)\s+(\S+)(?:\s+channel\s+(\d+))?$/);
      const cc = m && Number(m[1]);
      const channel = m && (m[3] ? Number(m[3]) : 1);
      if (!m) {
        ctx.addError('Write what to send as "sends cc 74 64": the cc number, then a value from 0 to 127 or a variable (and "channel 2" if not 1)');
      } else if (cc > 127) {
        ctx.addError(`cc ${cc} isn't a MIDI cc: they run from 0 to 127`);
      } else if (channel < 1 || channel > 16) {
        ctx.addError(`channel ${channel} isn't a MIDI channel: they run from 1 to 16`);
      } else if (/^\d+$/.test(m[2]) && Number(m[2]) > 127) {
        ctx.addError(`A cc value runs from 0 to 127, not ${m[2]}`);
      } else if (!/^\d+$/.test(m[2]) && !IDENTIFIER.test(m[2])) {
        ctx.addError(`Send a number from 0 to 127 or a variable's name, not "${m[2]}"`);
      } else {
        device.sends.push({ cc, value: /^\d+$/.test(m[2]) ? Number(m[2]) : m[2], channel, line: ctx.lineNumber });
      }
      return;
    }
    ctx.addError(`Under a device, write "clock in", "clock out" or "sends cc 74 64", not "${words.join(' ')}"`);
  }

  /**
   * A pad, key or cc section with a `from` line belongs to that device: its
   * scope is "cc_74 from pads", so another device's cc 74 can be its own
   * section. Look ahead for the line before the section is opened.
   */
  _fromBelow(indent) {
    const lines = this._lines || [];
    for (let i = this.context.lineNumber; i < lines.length; i++) {
      const line = stripComment(lines[i]);
      if (line.trim() === '' || line.trim().startsWith('#')) continue;
      if (this._getIndent(line) <= indent) return null;
      const words = line.trim().split(/\s+/);
      if (words[0] === 'from' && words.length === 2 && IDENTIFIER.test(words[1])) return words[1];
    }
    return null;
  }

  /**
   * A margin line that is not a variable, section or component
   */
  _marginError(word) {
    const utils = this.schemas.SchemaUtils;
    const isAttribute = word === 'modulation' ||
      utils.getAllComponentTypes().some(t => utils.getAttributeSchema(t, word)) ||
      utils.getAllTriggerTypes().some(t => utils.getTriggerAttributeSchema(t, word));
    if (isAttribute) {
      this.context.addError(`Attribute "${word}" must be indented inside a component or section`);
      return;
    }
    const known = [...utils.getAllComponentTypes(), ...utils.getAllTriggerTypes(), 'variable', 'name'].filter(k => k !== 'play');
    const close = known
      .map(k => [k, distance(word.toLowerCase(), k)])
      .filter(([k, d]) => d <= Math.max(1, Math.floor(k.length / 4)))
      .sort((a, b) => a[1] - b[1])[0];
    this.context.addError(`Unknown component or section "${word}"${close ? `: did you mean "${close[0]}"?` : ''}`);
  }

  /**
   * Record the node descriptor for the line currently being parsed
   */
  _recordSource(node) {
    if (node) {
      this.context.sourceMap.set(this.context.lineNumber, node);
    }
  }

  /**
   * Node descriptor for an attribute/modulation line, tagged with the
   * component or trigger that owns it
   */
  _ownerNode(kind, attribute) {
    const c = this.context.currentComponent;
    if (c) {
      return { kind, attribute, owner: { kind: 'component', type: c.type, name: c.name } };
    }
    const t = this.context.currentTrigger;
    if (t) {
      return { kind, attribute, owner: { kind: 'trigger', type: t.type, scopeKey: t.key } };
    }
    return null;
  }

  /**
   * Get indentation level
   */
  _getIndent(line) {
    let indent = 0;
    for (const char of line) {
      if (char === ' ') indent++;
      else if (char === '\t') indent += 2;
      else break;
    }
    return indent;
  }

  _isTriggerType(word) {
    return this.schemas.SchemaUtils.getAllTriggerTypes().includes(word);
  }

  _isComponentType(word) {
    return this.schemas.SchemaUtils.getAllComponentTypes().includes(word);
  }

  _sectionLabel(trigger) {
    const i = trigger.key.indexOf('_');
    return i === -1 ? trigger.key : `${trigger.type} ${trigger.key.slice(i + 1)}`;
  }

  /**
   * Parse variable declaration
   * Format: variable [name] = [value] or variable [name] = [value] [min, max]
   */
  _parseVariable(content, indent = 0) {
    const ctx = this.context;
    // A modulation line under this one belongs to the variable; any other
    // line ends that (as under an attribute)
    ctx.currentAttribute = { name: null, indent, owner: { kind: 'variable', name: null }, schema: null, modulationLine: null };
    const match = content.match(/^variable\s+([^\s=]+)\s*=\s*(.*)$/);
    if (!match) {
      ctx.addError(`Write a variable as "variable name = value": ${content}`);
      return;
    }

    const [, name, rest] = match;
    const badName = identifierRule(name);
    if (badName) {
      ctx.addError(`Invalid variable name "${name}": ${badName}`);
      return;
    }

    // Range syntax: value [min, max]
    const rangeMatch = rest.match(/^(.+?)\s*\[([^\]]*)\]$/);
    let valueStr = rest.trim();
    let min = null, max = null;
    let choices = null;

    if (rangeMatch) {
      valueStr = rangeMatch[1].trim();
      const rangeStr = rangeMatch[2].trim();
      const rangeParts = rangeStr.split(',').map(s => s.trim());

      if (rangeParts.length === 2 && NUMBER.test(rangeParts[0]) && NUMBER.test(rangeParts[1])) {
        min = parseFloat(rangeParts[0]);
        max = parseFloat(rangeParts[1]);
      } else {
        // Choices (Nick, Dec 22): words [up, updown, down], or three or
        // more numbers as presets [400, 800, 2000]; two numbers stay a range
        choices = readChoices(rangeParts);
        if (!choices) {
          ctx.addWarning(`Invalid range for variable "${name}": expected [min, max], or choices like [up, down] or [400, 800, 2000]; got [${rangeStr}]`);
        }
      }
    }

    // A section setting a variable of words: `variable pattern = down`
    const declared = !choices && this.store.getNameInfo(name)?.type === 'variable'
      ? this.store.getVariableMetadata(name)?.choices : null;
    if (declared && declared.some(c => typeof c === 'string')) choices = declared;

    let value;
    // A variable made from others: `variable b = a * 2` (worked out as
    // they move; the names are checked in pass 2)
    let formula = null;
    if (choices && choices.some(c => typeof c === 'string')) {
      // A variable of words: its value is one of them
      if (!choices.includes(valueStr)) {
        ctx.addError(`Variable "${name}" is "${valueStr}", which isn't one of its choices: ${choices.join(', ')}`);
        return;
      }
      value = valueStr;
    } else {
      value = this._constantNumber(valueStr);
      if (value === null) {
        const check = valueStr ? ExpressionEvaluator.check(valueStr) : { ok: false };
        if (check.ok && check.variables.length) {
          formula = { text: valueStr, variables: check.variables };
        } else {
          ctx.addError(`Variable "${name}" needs a number${valueStr ? `, not "${valueStr}"` : ''}`);
          return;
        }
      }
      if (value !== null && choices && !choices.includes(value)) {
        ctx.addWarning(`Variable "${name}" is ${valueStr}, which isn't one of its choices (${choices.join(', ')})`);
      }
    }

    const currentScope = ctx.getCurrentScope();
    const isGlobal = currentScope.type === 'global';
    const info = this.store.getNameInfo(name);
    if (formula && !isGlobal && info && info.type === 'variable') {
      ctx.addError(`A section sets "${name}" to a number; write "${valueStr}" where "${name}" is declared`);
      return;
    }

    if (!isGlobal && info && info.type === 'variable') {
      // An override of a variable inside a section
      const schema = this.schemas.SchemaUtils.getTriggerSchema(currentScope.type);
      if (schema && schema.canOverrideVariables === false) {
        ctx.addError(`A ${currentScope.type} section can't set variables`);
        return;
      }
      this.store.setVariableOverride(name, value, currentScope.key);
      this._recordSource({ kind: 'variable', name });
      ctx.currentAttribute = { name, indent, owner: { kind: 'override', name }, schema: null, modulationLine: null };
      return;
    }

    if (isGlobal && info && info.type === 'variable' && ctx.variableLines.has(name)) {
      ctx.addWarning(`Variable "${name}" is already declared on line ${ctx.variableLines.get(name)}; this value replaces it`);
    }

    const success = this.store.addVariable(
      name,
      value,
      isGlobal ? 'global' : 'trigger',
      isGlobal ? null : currentScope.key,
      min,
      max,
      ctx.lineNumber,
      choices
    );

    if (!success) {
      ctx.addError(`Name "${name}" is already in use`);
      return;
    }
    if (formula) {
      this.store.setVariableFormula(name, formula.text);
      ctx.pending.push({ kind: 'formula', line: ctx.lineNumber, name, text: formula.text, variables: formula.variables });
    }
    if (isGlobal) ctx.variableLines.set(name, ctx.lineNumber);
    this._recordSource({ kind: 'variable', name });
    ctx.currentAttribute = { name, indent, owner: { kind: 'variable', name }, schema: VARIABLE_MODULATION, modulationLine: null };
  }

  /**
   * A number, or an expression of numbers only (1/16); null otherwise
   */
  _constantNumber(text) {
    if (NUMBER.test(text)) return parseFloat(text);
    const check = ExpressionEvaluator.check(text);
    if (!check.ok || check.variables.length) return null;
    return ExpressionEvaluator.evaluate(text, () => null);
  }

  /**
   * Parse a section header at the left margin
   * Format: master | note [name] | key [char] | play [name] ...
   */
  _parseTrigger(words, indent) {
    const ctx = this.context;
    const triggerType = words[0];
    const triggerName = words.slice(1).join(' ');

    const schema = this.schemas.SchemaUtils.getTriggerSchema(triggerType);
    if (!schema) {
      ctx.addError(`Unknown section type: ${triggerType}`);
      ctx.skipIndent = indent;
      return;
    }

    if (schema.requiresName && !triggerName) {
      ctx.addError(`Section "${triggerType}" needs a name`);
      ctx.skipIndent = indent;
      return;
    }

    if (schema.allowsName === false && triggerName) {
      ctx.addError(`"${triggerType}" takes no name: write "${triggerType}" on its own`);
      ctx.skipIndent = indent;
      return;
    }

    if (triggerType === 'instrument' && !scoreIdentifier.test(triggerName)) {
      ctx.addError('Give the instrument a name, e.g. "instrument tines".');
      ctx.skipIndent = indent;
      return;
    }

    if (triggerName && schema.validateName) {
      const why = schema.validateName(triggerName);
      if (why) {
        ctx.addError(`"${triggerType} ${triggerName}" can never play: expected ${why}`);
        ctx.skipIndent = indent;
        return;
      }
    }

    // Unnamed sections (master, play, bass) are their own scope; one that
    // says which device it is from is its own too (cc_74 from pads)
    const from = ['pad', 'key', 'cc', 'knob', 'slider', 'wheel'].includes(triggerType) ? this._fromBelow(indent) : null;
    const scopeKey = (triggerName ? `${triggerType}_${triggerName}` : triggerType) + (from ? ` from ${from}` : '');

    if (ctx.sectionLines.has(scopeKey)) {
      ctx.addWarning(`"${triggerName ? `${triggerType} ${triggerName}` : triggerType}${from ? ` from ${from}` : ''}" is already defined on line ${ctx.sectionLines.get(scopeKey)}; these lines add to it`);
    } else {
      ctx.sectionLines.set(scopeKey, ctx.lineNumber);
    }

    ctx.pushScope(triggerType, scopeKey, indent);
    ctx.currentTrigger = { type: triggerType, key: scopeKey };
    ctx.currentComponent = null;
    this._recordSource({ kind: 'trigger', type: triggerType, scopeKey });

    if (triggerType === 'play') {
      ctx.addWarning(`"play" is now two sections: write "arp" for an arpeggio or "strum" for a strum, with no mode line. This one still works as it did`);
    } else if (triggerType === 'arp' || triggerType === 'strum') {
      // Being there is what turns it on, with no lines of its own too
      this.store.components.triggers[scopeKey] ??= { type: triggerType, components: {}, attributes: {}, variableOverrides: {} };
    }
  }

  /**
   * Parse component declaration
   * Format: [type] [name]
   */
  _parseComponent(words, indent, host = null) {
    const ctx = this.context;
    const componentType = words[0];
    const header = this._readHeader(componentType, words.slice(1).join(' '));

    const schema = this.schemas.SchemaUtils.getComponentSchema(componentType);
    if (!schema) {
      ctx.addError(`Unknown component type: ${componentType}`);
      ctx.skipIndent = indent;
      return;
    }

    const badName = header.auto ? null : identifierRule(header.name);
    if (badName) {
      ctx.addError(`Invalid component name "${header.name}": ${badName}`);
      ctx.skipIndent = indent;
      return;
    }

    // The short form (CL-65): with no name, written under what it applies
    // to (an oscillator, master), it is used there in one go. It becomes an
    // ordinary component at the margin plus the setting that names it.
    // With a name of its own too, so scenes and pattern steps can reach it
    // (tone.resonance): under a component, `lowpass tone` or `lowpass tone
    // 800`; under master only with its main setting, `reverb hall 3s`,
    // since `lowpass tone` there keeps the long form (`filter tone` uses it)
    const inline = header.auto || !!host || (ctx.currentTrigger?.type === 'master' && header.value !== undefined);
    const user = inline ? this._currentOwner() : null;
    const slot = user ? this._slotFor(user, componentType) : null;
    const componentName = header.auto ? this._autoName(this.lastModules?.hints?.[ctx.lineNumber - 1]) : header.name;

    const currentScope = ctx.getCurrentScope();
    const isGlobal = currentScope.type === 'global' || !!slot;

    if (!isGlobal) {
      const triggerSchema = this.schemas.SchemaUtils.getTriggerSchema(currentScope.type);
      if (triggerSchema && !triggerSchema.canContainComponents) {
        const hint = currentScope.type === 'bass'
          ? 'the bass part is played by oscillators with "part bass"'
          : `declare "${componentType} ${componentName}" at the left margin`;
        ctx.addError(`A ${currentScope.type} section can't contain components: ${hint}`);
        ctx.skipIndent = indent;
        return;
      }
    }

    // A mix is a point in the instrument's routing: at the margin, or
    // inside a named instrument (CL-60)
    if (componentType === 'mix' && !isGlobal && currentScope.type !== 'instrument') {
      ctx.addError(`Declare "mix ${componentName}" at the left margin or inside an instrument`);
      ctx.skipIndent = indent;
      return;
    }

    // Long effect tails need a shared bus rather than one per note
    if (!slot && currentScope.type === 'instrument' && ['delay', 'reverb'].includes(componentType)) {
      ctx.addError(`Define ${componentType} at the left margin and use "effect ${componentName}" on master.`);
    }

    const success = this.store.addComponent(
      componentType,
      componentName,
      isGlobal ? 'global' : 'trigger',
      isGlobal ? null : currentScope.key,
      {}
    );

    if (!success) {
      ctx.addError(`Component name "${componentName}" is already in use`);
      ctx.skipIndent = indent;
      return;
    }
    ctx.componentLines.set(componentName, ctx.lineNumber);
    if (slot) this._useInline(user, slot, componentName);

    // Set as current component for attribute parsing (indent tracked so a
    // dedent back to this level ends the component's attribute block)
    ctx.currentComponent = {
      type: componentType,
      name: componentName,
      scope: isGlobal ? 'global' : 'trigger',
      scopeKey: slot ? null : currentScope.key,
      indent,
      parent: host,
    };
    const node = { kind: 'component', type: componentType, name: componentName, scopeKey: slot ? null : currentScope.key };
    if (slot) node.inline = true;
    if (header.auto) {
      node.auto = true;
      ctx.autoNames.push({ line: ctx.lineNumber, name: componentName, type: componentType });
    }
    if (header.value !== undefined) {
      // The main setting on the header line is that setting's line (the
      // panel writes it back there)
      node.main = header.main;
      this._headerValue(header, indent);
    }
    this._recordSource(node);
  }

  /** `lowpass 800`: the main setting, read as its own line would be */
  _headerValue({ main, value }, indent) {
    const ctx = this.context;
    const owner = this._currentOwner();
    const attrSchema = this.schemas.SchemaUtils.getAttributeSchema(owner.type, main);
    const text = attrSchema.tempoSync && HEADER_FRACTION.test(value) ? `${value} bar` : value;
    ctx.attributeLines.set(`${owner.id}|${main}`, ctx.lineNumber);
    const read = this._readValue(text, attrSchema, main, owner);
    if (read !== undefined) this._setValue(owner, main, read);
    // A modulation line right under the header moves the main setting
    ctx.currentAttribute = { name: main, indent, owner, schema: attrSchema, modulationLine: null };
  }

  /** The setting that uses a component written in place names it */
  _useInline(owner, { attribute, schema }, name) {
    const ctx = this.context;
    if (schema.list) {
      this._parseListAttribute(owner, attribute, name, schema);
      return;
    }
    ctx.attributeLines.set(`${owner.id}|${attribute}`, ctx.lineNumber);
    ctx.pending.push({
      line: ctx.lineNumber, owner, attributeName: attribute, schema, text: name, kind: 'component', name,
    });
    this._setValue(owner, attribute, name);
  }

  /**
   * The component or section the current attribute line belongs to
   */
  _currentOwner() {
    const c = this.context.currentComponent;
    if (c) {
      return { kind: 'component', type: c.type, name: c.name, scopeKey: c.scope === 'global' ? null : c.scopeKey, id: `c:${c.name}` };
    }
    const t = this.context.currentTrigger;
    if (t) {
      return { kind: 'trigger', type: t.type, key: t.key, scopeKey: t.key, id: `t:${t.key}` };
    }
    return null;
  }

  _ownerLabel(owner) {
    return owner.kind === 'component' ? `${owner.type} "${owner.name}"` : this._sectionLabel(owner);
  }

  _setValue(owner, attributeName, value) {
    if (owner.kind === 'component') {
      this.store.updateComponentAttribute(owner.name, attributeName, value);
    } else {
      this.store.setTriggerAttribute(owner.key, attributeName, value);
    }
  }

  _setModulation(owner, attributeName, ref) {
    if (owner.kind === 'variable') {
      this.store.setVariableModulation(owner.name, ref);
    } else if (owner.kind === 'component') {
      this.store.updateComponentAttributeModulation(owner.name, attributeName, ref);
    } else {
      this.store.setTriggerAttributeModulation(owner.key, attributeName, ref);
    }
  }

  /**
   * Parse attribute
   * Format: [name] [value|reference|expression]
   */
  _parseAttribute(words, indent) {
    const ctx = this.context;
    let attributeName = words[0];
    let valueStr = words.slice(1).join(' ');
    const owner = this._currentOwner();

    // `plays` was renamed `part` (Dec 22); the old word still works
    if (attributeName === 'plays' && owner?.kind === 'component' &&
        this.schemas.SchemaUtils.getAttributeSchema(owner.type, 'part')) {
      ctx.addWarning(`"plays" is now "part": write "part ${valueStr || 'both'}"`);
      attributeName = 'part';
    }

    if (!owner) {
      ctx.addError(`Attribute "${attributeName}" must be indented inside a component or section`);
      return;
    }

    let attrSchema;
    if (owner.kind === 'component') {
      attrSchema = this.schemas.SchemaUtils.getAttributeSchema(owner.type, attributeName);
    } else {
      const triggerSchema = this.schemas.SchemaUtils.getTriggerSchema(owner.type);
      if (!triggerSchema || !triggerSchema.canHaveAttributes) {
        ctx.addError(`Section "${owner.type}" cannot have attributes`);
        return;
      }
      attrSchema = this.schemas.SchemaUtils.getTriggerAttributeSchema(owner.type, attributeName);
    }

    this._recordSource(this._ownerNode('attribute', attributeName));

    // A word written on its own (`first`) is turned on
    if (!valueStr && attrSchema?.flag) valueStr = 'on';

    if (!valueStr) {
      ctx.addError(`Attribute "${attributeName}" requires a value`);
      return;
    }

    // `send echo 30`: names with a share each, added to the list in order
    if (attrSchema?.withAmount) {
      this._parseSendAttribute(owner, attributeName, valueStr, attrSchema);
      ctx.currentAttribute = { name: attributeName, indent, owner, schema: attrSchema, modulationLine: null };
      return;
    }

    // A setting that takes several names (master's effects) adds each
    // line's names to the list, in order, rather than replacing it
    if (attrSchema?.list) {
      this._parseListAttribute(owner, attributeName, valueStr, attrSchema);
      ctx.currentAttribute = { name: attributeName, indent, owner, schema: attrSchema, modulationLine: null };
      return;
    }

    const attrKey = `${owner.id}|${attributeName}`;
    if (ctx.attributeLines.has(attrKey)) {
      ctx.addWarning(`"${attributeName}" is already set on line ${ctx.attributeLines.get(attrKey)}; this line replaces it`);
    }
    ctx.attributeLines.set(attrKey, ctx.lineNumber);

    if (!attrSchema && owner.kind === 'trigger' && owner.type === 'instrument') {
      ctx.addError(`Unknown instrument setting "${attributeName}". Set attack, decay, sustain, release, range, channel, into or send here. Indent oscillator settings under their oscillator.`);
      return;
    }

    // A mix's `feedback 30`, or `feedback pre 30` into a mix upstream
    if (attrSchema?.withTarget) {
      const value = this._readFeedback(owner, attributeName, valueStr, attrSchema);
      if (value !== undefined) this._setValue(owner, attributeName, value);
      ctx.currentAttribute = { name: attributeName, indent, owner, schema: attrSchema, modulationLine: null };
      return;
    }

    if (!attrSchema) {
      this._warnUnknownAttribute(owner, attributeName);
      // Still set it - allows for forward compatibility
      const value = ExpressionEvaluator.isExpression(valueStr)
        ? { type: 'expression', value: valueStr }
        : (NUMBER.test(valueStr) ? parseFloat(valueStr) : valueStr);
      this._setValue(owner, attributeName, value);
      ctx.currentAttribute = { name: attributeName, indent, owner, schema: null };
      return;
    }

    const value = this._readValue(valueStr, attrSchema, attributeName, owner);
    if (value !== undefined) {
      this._setValue(owner, attributeName, value);
    }
    // Compressor times were seconds until Dec 22; now milliseconds
    if (owner.type === 'compressor' && ['attack', 'release'].includes(attributeName) &&
        typeof value === 'number' && value > 0 && value < 1) {
      ctx.addWarning(`Compressor times are in milliseconds: ${attributeName} ${valueStr} is ${valueStr} ms; for ${valueStr} seconds write ${+(value * 1000).toFixed(3)}`);
    }

    // Set as current attribute for potential modulation
    ctx.currentAttribute = { name: attributeName, indent, owner, schema: attrSchema, modulationLine: null };
  }

  /**
   * `send echo 30`, `send echo 30 room 10`, or one `send` line each: each
   * name with its share (a number from 0 to 100, or a variable), in order.
   * Pass 2 makes each a reference carrying its amount.
   */
  _parseSendAttribute(owner, attributeName, valueStr, attrSchema) {
    const ctx = this.context;
    const key = `${owner.id}|${attributeName}`;
    let list = ctx.lists.get(key);
    if (!list) ctx.lists.set(key, list = { names: [], refs: [] });
    const words = valueStr.split(/[\s,]+/).filter(Boolean);
    for (let i = 0; i < words.length; i += 2) {
      const name = words[i];
      if (!IDENTIFIER.test(name)) {
        ctx.addError(`"${attributeName}" takes an effect or a mix by name and how much goes there: ${attributeName} echo 30`);
        break;
      }
      if (words[i + 1] === undefined) {
        ctx.addError(`Say how much goes to "${name}", in percent: ${attributeName} ${name} 30`);
        break;
      }
      let amount = this._readAmount(words[i + 1].replace(/%$/, ''), 'Send amount');
      if (amount === undefined) break;
      if (typeof amount === 'number' && (amount < 0 || amount > 100)) {
        const clamped = Math.max(0, Math.min(100, amount));
        ctx.addWarning(`A send is a share from 0 to 100; playing ${clamped}`);
        amount = clamped;
      }
      ctx.pending.push({
        line: ctx.lineNumber, owner, attributeName, schema: attrSchema, text: name,
        kind: 'component', name, list, index: list.names.length, amount,
      });
      list.names.push(name);
    }
    this._setValue(owner, attributeName, listValue(list.names));
  }

  /**
   * `feedback 30` (back into its own input) or `feedback pre 30` (into the
   * mix pre, upstream of it). The amount stops at the schema's max, so the
   * loop can't grow; the engine also limits it softly.
   */
  _readFeedback(owner, attributeName, valueStr, attrSchema) {
    const ctx = this.context;
    const words = valueStr.split(/\s+/);
    if (words.length > 2 || (words.length === 2 && !IDENTIFIER.test(words[0]))) {
      ctx.addError(`Write "${attributeName} 30" (back into this mix) or "${attributeName} <mix> 30" (into a mix that feeds this one)`);
      return undefined;
    }
    const to = words.length === 2 ? words[0] : null;
    let amount = this._readAmount(words.at(-1).replace(/%$/, ''), 'Feedback amount');
    if (amount === undefined) return undefined;
    if (typeof amount === 'number') {
      const clamped = Math.max(attrSchema.min, Math.min(attrSchema.max, amount));
      if (clamped !== amount) {
        ctx.addWarning(`Feedback goes from ${attrSchema.min} to ${attrSchema.max}, so it can never run away; playing ${clamped}`);
        amount = clamped;
      }
    }
    if (to) ctx.pending.push({ kind: 'feedbackTarget', line: ctx.lineNumber, owner, attributeName, name: to });
    return { type: 'feedback', to, amount };
  }

  /**
   * `effect echo room`, or one `effect` line each: the names go on in
   * order. One name is stored as a single reference, as any other setting
   * is; several, as a list.
   */
  _parseListAttribute(owner, attributeName, valueStr, attrSchema) {
    const ctx = this.context;
    const key = `${owner.id}|${attributeName}`;
    let list = ctx.lists.get(key);
    if (!list) ctx.lists.set(key, list = { names: [], refs: [] });
    const wants = orList((attrSchema.acceptsComponents || []).map(article));
    for (const name of valueStr.split(/[\s,]+/).filter(Boolean)) {
      if (!IDENTIFIER.test(name)) {
        ctx.addError(`"${attributeName}" takes the names of ${wants}, not "${name}"`);
        continue;
      }
      ctx.pending.push({
        line: ctx.lineNumber, owner, attributeName, schema: attrSchema, text: name,
        kind: 'component', name, list, index: list.names.length,
      });
      list.names.push(name);
    }
    this._setValue(owner, attributeName, listValue(list.names));
  }

  _warnUnknownAttribute(owner, attributeName) {
    const utils = this.schemas.SchemaUtils;
    const schema = owner.kind === 'component' ? utils.getComponentSchema(owner.type) : utils.getTriggerSchema(owner.type);
    const valid = Object.keys(schema?.attributes || {});
    let message = `Unknown attribute "${attributeName}" for ${owner.kind === 'component' ? `component type "${owner.type}"` : `section "${owner.type}"`}`;
    if (schema?.attributeHint) message += `: ${schema.attributeHint}`;
    else if (valid.length) message += ` (it takes ${valid.join(', ')})`;
    this.context.addWarning(message);
  }

  /**
   * Read an attribute's value against its schema. Returns the value to
   * store, or undefined when the value is wrong (the error says why and
   * the attribute keeps its default). Names are queued for pass 2.
   */
  _readValue(valueStr, attrSchema, attributeName, owner) {
    const ctx = this.context;
    const T = this.schemas.AttributeType;
    const pending = { line: ctx.lineNumber, owner, attributeName, schema: attrSchema, text: valueStr };

    if (attrSchema.type === T.ENUM) {
      if (attrSchema.values.includes(valueStr)) return valueStr;
      // A variable of words (`mode pattern`): pass 2 puts in its value
      const customOk = attrSchema.allowCustom && !(attrSchema.validate && attrSchema.validate(valueStr));
      if (IDENTIFIER.test(valueStr) && !customOk) {
        ctx.pending.push({ ...pending, kind: 'word', name: valueStr });
        return undefined;
      }
      if (attrSchema.allowCustom) {
        const why = attrSchema.validate ? attrSchema.validate(valueStr) : null;
        if (why) {
          ctx.addError(`Invalid ${attributeName} "${valueStr}": expected ${why}`);
          return undefined;
        }
        return valueStr;
      }
      ctx.addError(`Invalid enum value "${valueStr}" for attribute "${attributeName}". Valid values: ${attrSchema.values.join(', ')}`);
      return undefined;
    }

    if (attrSchema.withValue) {
      // `sets pattern updown`: a variable and the value a tap gives it
      const m = valueStr.match(/^(\S+)\s+(\S+)$/);
      if (!m || !IDENTIFIER.test(m[1])) {
        ctx.addError(`Write "${attributeName}" as the variable and its value: ${attributeName} pattern updown`);
        return undefined;
      }
      ctx.pending.push({ ...pending, kind: 'variable', name: m[1], setTo: m[2] });
      return undefined;
    }

    if (attrSchema.type === T.COMPONENT_REF || attrSchema.type === T.VARIABLE_REF) {
      const wants = attrSchema.type === T.VARIABLE_REF
        ? 'a variable'
        : orList((attrSchema.acceptsComponents || []).map(article));
      if (!IDENTIFIER.test(valueStr)) {
        ctx.addError(`"${attributeName}" takes the name of ${wants}, not "${valueStr}"`);
        return undefined;
      }
      ctx.pending.push({ ...pending, kind: attrSchema.type === T.VARIABLE_REF ? 'variable' : 'component', name: valueStr });
      return valueStr; // replaced by a reference in pass 2
    }

    // A delay time or lfo rate in bars or beats follows master tempo
    if (attrSchema.tempoSync) {
      const bars = parseSynced(valueStr);
      if (bars !== null) {
        return withRange({ type: 'expression', value: valueStr, sync: { bars, as: attrSchema.tempoSync } }, attrSchema);
      }
    }

    // Numeric attribute
    if (NUMBER.test(valueStr)) {
      return this._clamp(parseFloat(valueStr), attrSchema, attributeName, valueStr);
    }

    // A number with a unit: 300ms, 1.5s, 2k, 50%, 7st
    const unitValue = withUnit(valueStr, attrSchema);
    if (unitValue) {
      if (unitValue.error) {
        ctx.addError(`"${attributeName}" ${unitValue.error}`);
        return undefined;
      }
      return this._clamp(unitValue.n, attrSchema, attributeName, valueStr);
    }

    const canReference = !!attrSchema.canReference?.includes(T.VARIABLE_REF);

    // A sharp note (a#5) can't be a variable's name: it is the note
    if (unitKind(attrSchema) === 'frequency' && !IDENTIFIER.test(valueStr) && noteFrequency(valueStr) !== null) {
      return this._clamp(noteFrequency(valueStr), attrSchema, attributeName, valueStr);
    }

    if (IDENTIFIER.test(valueStr)) {
      // A note name where a frequency goes (c5), unless a variable has
      // that name (pass 2 decides)
      const noteHz = unitKind(attrSchema) === 'frequency' ? noteFrequency(valueStr) : null;
      ctx.pending.push({ ...pending, kind: 'name', name: valueStr, canReference, noteHz });
      return valueStr; // replaced by a reference in pass 2
    }

    const check = ExpressionEvaluator.check(valueStr);
    if (!check.ok) {
      let hint = '';
      if (/^-?\d*\.?\d+\s*[a-z%]+$/i.test(valueStr)) hint = ': the units are ms, s, hz, khz (or k), st, cents, db and %';
      else if (/^-?[\d.]+(\s+-?[\d.]+)+$/.test(valueStr)) hint = ': one number per line';
      ctx.addError(`"${valueStr}" is not a number${hint}`);
      return undefined;
    }

    if (check.variables.length === 0) {
      // Numbers only (1/16): out of range, the clamped number replaces it
      const n = ExpressionEvaluator.evaluate(valueStr, () => null);
      if (n === null) {
        ctx.addError(`"${valueStr}" is not a number`);
        return undefined;
      }
      const clamped = this._clamp(n, attrSchema, attributeName, valueStr);
      return clamped === n ? { type: 'expression', value: valueStr } : clamped;
    }

    if (!canReference) {
      ctx.addError(`"${attributeName}" takes a number and can't use variables`);
      return undefined;
    }
    ctx.pending.push({ ...pending, kind: 'expression', variables: check.variables });
    return withRange({ type: 'expression', value: valueStr }, attrSchema);
  }

  /**
   * Out-of-range numbers are clamped, with a warning on the line
   */
  _clamp(n, schema, attributeName, text, line = this.context.lineNumber) {
    // The slider's range is only where the panel's control runs; the text
    // may go as far as the attribute's hard range (textRange)
    const { min, max } = textRange(schema);
    const span = `${min === -Infinity ? 'any' : min} to ${max === Infinity ? 'any' : max}`;
    if (n < min) {
      this.context.addWarning(`${attributeName} ${text} is below the range ${span}; playing ${min}`, line);
      return min;
    }
    if (n > max) {
      this.context.addWarning(`${attributeName} ${text} is above the range ${span}; playing ${max}`, line);
      return max;
    }
    return n;
  }

  /**
   * Warn when a value computed from variables falls outside the range
   * (its variables can still move, so it is not rewritten)
   */
  _warnRange(n, schema, attributeName, text, line) {
    const { min, max } = textRange(schema);
    if (typeof n !== 'number' || !Number.isFinite(n)) return;
    if (n < min || n > max) {
      this.context.addWarning(`${attributeName} ${text} is ${n}, outside the range ${min} to ${max}`, line);
    }
  }

  /**
   * Parse modulation line
   * Format: modulation <source> [* amount]
   * The source is an lfo, envelope or noise by name, or velocity, key or
   * bend; the amount a number, a variable or an expression of them.
   */
  _parseModulation(content, indent) {
    const ctx = this.context;
    const rest = content.replace(/^modulation\s*/, '').trim();
    if (!rest) {
      ctx.addError('Modulation requires a modulator name (e.g., "modulation vibrato")');
      return;
    }

    const match = rest.match(/^([a-zA-Z_][\w]*)(?:\s*\*\s*(.+))?$/);
    if (!match) {
      ctx.addError(`Invalid modulation syntax: "${rest}" (expected "name" or "name * amount")`);
      return;
    }

    const attr = ctx.currentAttribute;
    if (!attr) {
      ctx.addError('Modulation must be nested under an attribute or a variable');
      return;
    }

    if (attr.owner.kind === 'variable' || attr.owner.kind === 'override') {
      this._recordSource({ kind: 'modulation', attribute: 'modulation', variable: attr.owner.name });
    } else {
      this._recordSource(this._ownerNode('modulation', 'modulation'));
    }

    if (attr.owner.kind === 'override') {
      ctx.addError(`Write the modulation under the variable's own line ("variable ${attr.name} = ..."), not under a section's value for it`);
      return;
    }
    if (!attr.schema || !attr.schema.acceptsModulation) {
      const why = attr.schema?.noModulation
        || (attr.owner.kind === 'variable' ? 'the variable line above has a mistake' : null)
        || (attr.schema && !NUMERIC_TYPES.has(attr.schema.type) ? 'it isn\'t a number' : null);
      ctx.addError(`"${attr.name}" can't be modulated${why ? `: ${why}` : ''}`);
      return;
    }

    attr.modulationLine = ctx.lineNumber;

    const amount = this._readAmount(match[2]);
    if (amount === undefined) return;

    const modulationRef = {
      type: 'component_ref',
      value: match[1],
      componentType: null,  // resolved in pass 2
      amount,
    };
    // Several modulation lines under one number are all heard, summed:
    // one is stored as a reference, several as a list (modulationRefs
    // reads both)
    attr.modulations = [...(attr.modulations || []), modulationRef];
    this._setModulation(attr.owner, attr.name, attr.modulations.length > 1 ? attr.modulations.slice() : modulationRef);
    ctx.pending.push({
      kind: 'modulation', line: ctx.lineNumber, owner: attr.owner, attributeName: attr.name,
      schema: attr.schema, name: match[1], ref: modulationRef,
    });
  }

  /**
   * A modulation amount: a number, or a variable or expression read live.
   * undefined when it is wrong (the error says why).
   */
  _readAmount(text, label = 'Modulation amount') {
    const ctx = this.context;
    if (text === undefined) return 1;
    const t = text.trim();
    if (NUMBER.test(t)) return parseFloat(t);
    const check = ExpressionEvaluator.check(t);
    if (!check.ok) {
      ctx.addError(`${label} "${t}" is not a number, a variable or an expression of them`);
      return undefined;
    }
    if (check.variables.length === 0) {
      const n = ExpressionEvaluator.evaluate(t, () => null);
      if (n === null) {
        ctx.addError(`${label} "${t}" is not a number`);
        return undefined;
      }
      return n;
    }
    ctx.pending.push({ kind: 'amount', line: ctx.lineNumber, text: t, variables: check.variables });
    return IDENTIFIER.test(t) ? { type: 'variable_ref', value: t } : { type: 'expression', value: t };
  }

  /**
   * PASS 2: resolve every name a value or modulation refers to
   */
  _resolvePending() {
    const ctx = this.context;
    this._checkFormulas();
    for (const p of ctx.pending) {
      const info = this.store.getNameInfo(p.name || '') || null;
      const err = (message) => ctx.addError(message, p.line);
      switch (p.kind) {
        case 'component': {
          if (p.owner.kind === 'trigger' && p.owner.type === 'master') ctx.masterUsed.add(p.name);
          const accepts = p.schema.acceptsComponents || [];
          const wants = orList(accepts.map(article));
          let ref;
          if (!info) {
            err(`Nothing is named "${p.name}": "${p.attributeName}" needs ${wants}`);
          } else if (!accepts.includes(info.type)) {
            err(`"${p.name}" is ${article(info.type)}; "${p.attributeName}" needs ${wants}`);
          } else {
            ref = { type: 'component_ref', value: p.name, componentType: info.type };
            // (a send's share goes with its name)
            if (p.amount !== undefined) ref.amount = p.amount;
            ctx.usedNames.add(p.name);
          }
          if (p.list) {
            // (each name of a list in turn; the last one leaves the whole list)
            p.list.refs[p.index] = ref ?? null;
            this._setValue(p.owner, p.attributeName, listValue(p.list.refs.filter(Boolean)));
          } else {
            this._setValue(p.owner, p.attributeName, ref);
          }
          break;
        }
        case 'word': {
          // `mode pattern`: the attribute takes the variable's word now; a
          // tap that cycles it rewrites the variable's line, and re-parses
          const meta = info && info.type === 'variable' ? this.store.getVariableMetadata(p.name) : null;
          // (a held pad that sets it gives its word while held)
          const held = meta ? this.store.heldVariable?.(p.name) : undefined;
          const word = meta && typeof meta.value === 'string'
            ? (typeof held === 'string' && meta.choices?.includes(held) ? held : meta.value) : null;
          const s = p.schema;
          if (word !== null && (s.values.includes(word) || (s.allowCustom && !(s.validate && s.validate(word))))) {
            this._setValue(p.owner, p.attributeName, word);
            this.store.setWordLink(p.owner.kind === 'component' ? p.owner.name : p.owner.key, p.attributeName, p.name);
          } else if (word !== null) {
            err(`"${p.name}" is "${word}", which "${p.attributeName}" doesn't take. Valid values: ${s.values.join(', ')}`);
          } else if (meta) {
            err(`"${p.name}" holds a number; "${p.attributeName}" takes a word (${s.values.slice(0, 6).join(', ')}${s.values.length > 6 ? ', ...' : ''})`);
          } else if (s.allowCustom && s.validate) {
            err(`Invalid ${p.attributeName} "${p.name}": expected ${s.validate(p.name)}`);
          } else {
            err(`Invalid enum value "${p.name}" for attribute "${p.attributeName}". Valid values: ${s.values.join(', ')}`);
          }
          break;
        }
        case 'variable': {
          if (info && info.type === 'variable' && p.schema.needsChoices && !this.store.getVariableMetadata(p.name)?.choices) {
            err(`"${p.attributeName}" needs a variable with choices, like: variable ${p.name} = up [up, updown, down]`);
          } else if (info && info.type === 'variable' && p.setTo !== undefined) {
            const meta = this.store.getVariableMetadata(p.name);
            const words = typeof meta.value === 'string';
            const to = words ? p.setTo : this._constantNumber(p.setTo);
            if (to === null) {
              err(`"${p.name}" holds a number, not "${p.setTo}"`);
            } else if (meta.choices && !meta.choices.includes(to)) {
              err(`"${p.setTo}" isn't one of ${p.name}'s choices: ${meta.choices.join(', ')}`);
            } else {
              this._setValue(p.owner, p.attributeName, { type: 'variable_ref', value: p.name, set: to });
            }
          } else if (info && info.type === 'variable') {
            this._setValue(p.owner, p.attributeName, { type: 'variable_ref', value: p.name });
          } else {
            err(info
              ? `"${p.name}" is ${article(info.type)}; "${p.attributeName}" needs a variable`
              : `No variable is named "${p.name}"`);
            this._setValue(p.owner, p.attributeName, undefined);
          }
          break;
        }
        case 'name': {
          const acceptsMod = p.schema.acceptsModulation || [];
          if (info && info.type === 'variable' && typeof this.store.getVariableMetadata(p.name)?.value === 'string') {
            err(`"${p.name}" holds words; "${p.attributeName}" takes a number`);
            this._setValue(p.owner, p.attributeName, undefined);
          } else if (info && info.type === 'variable') {
            if (p.canReference) {
              this._setValue(p.owner, p.attributeName, withRange({ type: 'variable_ref', value: p.name }, p.schema));
              this._warnRange(this.store.resolveVariable(p.name, p.owner.scopeKey), p.schema, p.attributeName, p.text, p.line);
            } else {
              err(`"${p.attributeName}" takes a number and can't use the variable "${p.name}"`);
              this._setValue(p.owner, p.attributeName, undefined);
            }
          } else if (info && acceptsMod.includes(info.type) && !OSCILLATOR_SOURCES.includes(info.type)) {
            // BACKWARDS COMPATIBILITY: "pitch vibrato" is "pitch 0" with a
            // nested "modulation vibrato"
            ctx.addWarning(
              `Deprecated syntax: "${p.attributeName} ${p.name}". ` +
              `Use "${p.attributeName} ${p.schema.default}" with nested "modulation ${p.name}" instead.`,
              p.line
            );
            this._setValue(p.owner, p.attributeName, p.schema.default);
            this._setModulation(p.owner, p.attributeName, { type: 'component_ref', value: p.name, componentType: info.type, amount: 1 });
          } else if (info) {
            err(`"${p.name}" is ${article(info.type)}, not a number${p.canReference ? ' or a variable' : ''}`);
            this._setValue(p.owner, p.attributeName, undefined);
          } else if (p.noteHz !== null && p.noteHz !== undefined) {
            this._setValue(p.owner, p.attributeName, this._clamp(p.noteHz, p.schema, p.attributeName, p.text, p.line));
          } else {
            err(`Unknown name "${p.name}": "${p.attributeName}" needs a number${p.canReference ? ' or a variable' : ''}`);
            this._setValue(p.owner, p.attributeName, undefined);
          }
          break;
        }
        case 'expression': {
          const unknown = p.variables.filter(v => this.store.getNameInfo(v)?.type !== 'variable');
          if (unknown.length) {
            err(`Unknown variable${unknown.length > 1 ? 's' : ''} ${unknown.map(v => `"${v}"`).join(', ')} in "${p.text}"`);
            this._setValue(p.owner, p.attributeName, undefined);
            break;
          }
          const n = ExpressionEvaluator.evaluate(p.text, (v) => this.store.resolveVariable(v, p.owner.scopeKey));
          this._warnRange(n, p.schema, p.attributeName, p.text, p.line);
          break;
        }
        case 'modulation': {
          const accepts = p.schema.acceptsModulation || [];
          if (Object.hasOwn(BUILT_IN_SOURCES, p.name)) {
            p.ref.componentType = p.name;
            p.ref.builtIn = true;
          } else if (!info && externalSource(p.name)) {
            // A controller's knob (cc74) or pad pressure (pad3), or a phone's tilt, read directly
            p.ref.componentType = p.name;
            p.ref.builtIn = true;
          } else if (!info && /^(cc|pad|knob|slider)\d+$/.test(p.name)) {
            err(p.name.startsWith('cc')
              ? `"${p.name}": a CC number runs from 0 to 127`
              : `"${p.name}": ${p.name.replace(/\d+$/, '')}s are numbered from 1 to 64`);
          } else if (info && info.type === 'variable') {
            err(`"${p.name}" is a variable, and a variable can't modulate; to scale a modulation by it, write "modulation <lfo> * ${p.name}"`);
          } else if (!info) {
            err(`Modulator "${p.name}" not found or is not a component`);
          } else if (!accepts.includes(info.type) && OSCILLATOR_SOURCES.includes(info.type)) {
            err(`"${p.name}" is ${article(info.type)}: an oscillator can drive only an oscillator's pitch or detune (FM) or its volume (ring modulation), not "${p.attributeName}"`);
          } else if (!accepts.includes(info.type)) {
            err(`Component "${p.name}" is type "${info.type}", but "${p.attributeName}" can only be modulated by ${orList(MODULATOR_TYPES.map(article))}, velocity, key, bend, pressure, a cc (cc74), a pad (pad3) or a phone's tilt or lean`);
          } else {
            p.ref.componentType = info.type;
          }
          break;
        }
        case 'amount': {
          const unknown = p.variables.filter(v => this.store.getNameInfo(v)?.type !== 'variable');
          if (unknown.length) {
            err(`Unknown variable${unknown.length > 1 ? 's' : ''} ${unknown.map(v => `"${v}"`).join(', ')} in the modulation amount "${p.text}"`);
          }
          break;
        }
      }
    }
  }

  /**
   * Variables made from others: every name must be a variable, and none
   * may be made from itself, however far round
   */
  _checkFormulas() {
    const ctx = this.context;
    const formulas = new Map(ctx.pending.filter(p => p.kind === 'formula').map(p => [p.name, p]));
    const broken = new Set();
    for (const p of formulas.values()) {
      const unknown = p.variables.filter(v => this.store.getNameInfo(v)?.type !== 'variable');
      if (unknown.length) {
        ctx.addError(`Unknown variable${unknown.length > 1 ? 's' : ''} ${unknown.map(v => `"${v}"`).join(', ')} in "${p.text}"`, p.line);
        broken.add(p.name);
      }
    }
    const reaches = (from, target, seen = new Set()) => {
      const f = formulas.get(from);
      if (!f || seen.has(from)) return false;
      seen.add(from);
      return f.variables.some(v => v === target || reaches(v, target, seen));
    };
    for (const p of formulas.values()) {
      if (broken.has(p.name)) continue;
      if (reaches(p.name, p.name)) {
        ctx.addError(p.variables.includes(p.name)
          ? `"${p.name}" can't be made from itself`
          : `"${p.name}" is made from variables that are made from it: take one out`, p.line);
        broken.add(p.name);
      }
    }
    for (const name of broken) this.store.setVariableFormula(name, null);
    // The number it gives now, for the panel and the range checks
    for (const p of formulas.values()) {
      const info = this.store.getNameInfo(p.name);
      const data = info?.scopeKey
        ? this.store.variables.triggers[info.scopeKey]?.[p.name]
        : this.store.variables.global[p.name];
      const n = broken.has(p.name) ? 0 : this.store.resolveVariable(p.name, info?.scopeKey ?? null);
      if (data) data.value = typeof n === 'number' ? n : 0;
    }
  }

  /**
   * After every name is known: modulation loops, velocity and key where no
   * note is, and a variable's modulation reaching uses that can't move
   */
  _checkModulations() {
    const ctx = this.context;
    const store = this.store;
    const mods = ctx.pending.filter(p => p.kind === 'modulation' && p.ref.componentType);

    // What each modulator component is moved by (its own lines and the
    // lines under the variables its attributes use)
    const sourcesOf = (name) => {
      const component = store.getComponent(name);
      if (!component || !MODULATOR_TYPES.includes(component.type)) return [];
      const found = [];
      for (const value of Object.values(component.attributes || {})) {
        if (!value || typeof value !== 'object' || value.type) continue;
        for (const ref of [value.modulation ?? []].flat()) {
          if (ref?.componentType) found.push(ref.value);
        }
        for (const v of variablesIn(value.value)) {
          for (const ref of [store.getVariableModulation(v) ?? []].flat()) {
            if (ref?.componentType) found.push(ref.value);
          }
        }
      }
      return found;
    };
    const reaches = (from, target, seen = new Set()) => {
      if (from === target) return true;
      if (seen.has(from)) return false;
      seen.add(from);
      return sourcesOf(from).some(next => reaches(next, target, seen));
    };
    // Modulator components that use a variable
    const usersOf = (variable) => {
      const users = [];
      for (const instances of Object.values(store.components.global)) {
        for (const component of Object.values(instances)) {
          if (!MODULATOR_TYPES.includes(component.type)) continue;
          const uses = Object.values(component.attributes || {}).some(value =>
            value && typeof value === 'object' && !value.type && variablesIn(value.value).includes(variable));
          if (uses) users.push(component.name);
        }
      }
      return users;
    };

    // Every line of a loop is marked, then none of them plays
    const looped = [];
    for (const p of mods) {
      // (an oscillator may drive itself, or one that drives it: feedback)
      if (p.ref.builtIn || OSCILLATOR_SOURCES.includes(p.ref.componentType)) continue;
      const owners = p.owner.kind === 'component' ? [p.owner.name]
        : p.owner.kind === 'variable' ? usersOf(p.owner.name) : [];
      const loop = owners.find(owner => reaches(p.name, owner));
      if (loop) {
        ctx.addError(p.name === loop
          ? `"${loop}" can't modulate itself`
          : `"${p.name}" and "${loop}" modulate each other in a loop: take one of the lines out`, p.line);
        looped.push(p);
      }
    }
    for (const p of looped) p.ref.componentType = null;

    // velocity and key describe a note; master's own output has none
    for (const p of mods) {
      if (!['velocity', 'key'].includes(p.name)) continue;
      const live = p.schema.modulationTiming === 'live';
      const onMaster = p.owner.kind === 'trigger' && p.owner.type === 'master';
      const masterComponent = p.owner.kind === 'component' && ctx.masterUsed.has(p.owner.name);
      if (live && (onMaster || masterComponent)) {
        ctx.addWarning(`"${p.name}" belongs to a note, and ${onMaster ? 'master' : `"${p.owner.name}" (used by master)`} works on every note at once, so it does nothing here`, p.line);
      }
    }

    // A variable's modulation moves only the uses that can move
    for (const p of mods) {
      if (p.owner.kind !== 'variable') continue;
      const stuck = ctx.pending.filter(q =>
        ((q.kind === 'name' && q.name === p.owner.name) || (q.kind === 'expression' && q.variables.includes(p.owner.name))) &&
        q.schema && !q.schema.acceptsModulation);
      if (!stuck.length) continue;
      const list = stuck.slice(0, 3).map(q => `${q.attributeName} on line ${q.line}`).join(', ');
      const why = stuck[0].schema.noModulation ? ` (${stuck[0].schema.noModulation})` : '';
      ctx.addWarning(`"${p.owner.name}" moves only what can be modulated: ${list} stays where it is${why}`, p.line);
    }
  }

  /**
   * An oscillator's `arp <name>`, `strum <name>` or older `play <name>`
   * must name a section; and a chord plays one way at a time
   */
  _checkPlayReferences() {
    const triggers = this.store.components.triggers;
    const isOn = (type) => {
      const off = triggers[type]?.attributes?.off;
      return triggers[type] && (off && typeof off === 'object' ? off.value : off) !== 'on';
    };
    if (isOn('arp') && isOn('strum')) {
      this.context.warnings.push({
        line: this.context.sectionLines.get('strum') ?? null,
        message: 'A chord is played one way at a time, and "arp" is on, so this strum isn\'t heard: write "off" under one, and a key or pad can turn it on',
      });
    }
    for (const type of ['arp', 'strum', 'play']) this._checkPlayNames(type);
  }

  _checkPlayNames(type) {
    const oscillators = this.store.components.global.oscillators || {};
    for (const [name, osc] of Object.entries(oscillators)) {
      const ref = osc.attributes && osc.attributes[type];
      const playName = ref && typeof ref === 'object' ? ref.value : ref;
      if (!playName || ['main', 'on', 'off'].includes(playName)) continue;
      if (this.store.components.triggers[`${type}_${playName}`]) continue;
      let line = null;
      for (const [n, node] of this.context.sourceMap) {
        if (node.kind === 'attribute' && node.attribute === type &&
            node.owner && node.owner.kind === 'component' && node.owner.name === name) line = n;
      }
      this.context.warnings.push({
        line,
        message: `No "${type} ${playName}" section: oscillator "${name}" plays as the rest do`,
      });
    }
  }

  /**
   * Every instrument needs a sound, and every track's instrument must
   * exist. Definitions may follow the score, so this runs in pass 2.
   */
  /**
   * What a pattern's steps and a scene set: each variable and setting
   * must exist and the value suit it. A step's values become its lock
   * ({ variables, settings }), read as its note starts.
   */
  _checkPatterns(patterns, scenes) {
    for (const pattern of patterns.values()) {
      // (a spread note's steps share their values: checked once)
      const known = new Map();
      for (const hit of stepsWithValues(pattern)) {
        if (!known.has(hit.values)) known.set(hit.values, lockOf(hit.values.map(v => this._checkValue(v))));
        hit.lock = known.get(hit.values);
      }
      this._checkFollows(pattern.changes);
      // What a pattern moves is worked out note by note (heldLock)
      for (const { values } of pattern.moves) for (const v of values) v.checked = this._checkValue(v);
    }
    for (const scene of scenes.values()) {
      scene.resolved = scene.values.map(v => this._checkValue(v)).filter(Boolean);
    }
  }

  /** Each `follow` line names an lfo the document has */
  _checkFollows(changes) {
    for (const change of changes) {
      this._checkFollows(change.under);
      if (change.word !== 'follow') continue;
      const name = change.lfo;
      const component = this.store.getComponent(name);
      if (component?.type === 'lfo') continue;
      const lfos = Object.keys(this.store.components.global.lfos ?? {});
      this.context.errors.push({ line: change.line, message: component
        ? `"${name}" is ${/^[aeiou]/.test(component.type) ? 'an' : 'a'} ${component.type}. Follow an lfo${lfos.length ? `, such as "${lfos[0]}"` : ''}.`
        : `No lfo named "${name}". Write one at the left margin, e.g. "lfo ${name}" with "rate 7 beats" under it${lfos.length ? `, or follow "${lfos[0]}"` : ''}.` });
    }
  }

  /** What the notes that follow a wave play first, for the strip at rest */
  _readFollows(loop, tempo) {
    const parts = [loop, ...(loop.tracks ?? [])].flatMap(p => [p, ...(p.phrases ?? [])]);
    const done = new Set();
    for (const part of parts) {
      const follows = followsOf(part);
      if (!follows.length || done.has(part.events)) continue;
      done.add(part.events);
      const own = part.events.filter(e => !e.turn);
      const made = eventsAt({ ...part, events: [] }, 0, null, { reading: readingOf(this.store, follows), tempo });
      part.events.splice(0, Infinity, ...own, ...made.map(e => ({ ...e, turn: true })));
    }
  }

  /** One `name value` of a step or scene, checked; null (with an error) if wrong */
  _checkValue(v) {
    const error = (message) => { this.context.errors.push({ line: v.line, message }); return null; };
    if (v.kind === 'variable') {
      const meta = this.store.getVariableMetadata(v.name);
      if (!meta || this.store.getNameInfo(v.name)?.type !== 'variable') {
        return error(`No variable named "${v.name}". Declare it first, e.g. "variable ${v.name} = 0 [0, 100]".`);
      }
      if (meta.choices?.length) {
        const value = meta.choices.find(c => String(c) === v.text);
        if (value === undefined) return error(`"${v.name}" is one of ${meta.choices.join(', ')}, not "${v.text}".`);
        return { ...v, value };
      }
      if (!NUMBER.test(v.text)) {
        return typeof meta.value === 'string' ? { ...v, value: v.text } : error(`Give "${v.name}" a number, not "${v.text}".`);
      }
      let value = parseFloat(v.text);
      if (typeof meta.min === 'number' && typeof meta.max === 'number' && (value < meta.min || value > meta.max)) {
        this.context.warnings.push({ line: v.line, message: `${v.name} ${v.text} is outside its range [${meta.min}, ${meta.max}]; ${value < meta.min ? meta.min : meta.max} is played` });
        value = Math.max(meta.min, Math.min(meta.max, value));
      }
      return { ...v, value };
    }
    const component = this.store.getComponent(v.component);
    if (!component) return error(`No component named "${v.component}".`);
    const schema = COMPONENT_SCHEMAS[component.type]?.attributes?.[v.attribute];
    if (!schema) {
      const valid = Object.keys(COMPONENT_SCHEMAS[component.type]?.attributes || {}).filter(a => a !== 'color');
      return error(`A ${component.type} has no "${v.attribute}" (it takes ${valid.join(', ')}).`);
    }
    if (schema.type === AttributeType.ENUM) {
      if (!schema.values.includes(v.text) && !(schema.allowCustom && !(schema.validate && schema.validate(v.text)))) {
        return error(`Invalid ${v.attribute} "${v.text}": use ${schema.values.join(', ')}.`);
      }
      return { ...v, value: v.text };
    }
    if (!NUMERIC_TYPES.has(schema.type) || !NUMBER.test(v.text)) {
      return error(`Give ${v.component}.${v.attribute} a number, not "${v.text}".`);
    }
    const { min, max } = textRange(schema);
    let value = parseFloat(v.text);
    if (value < min || value > max) {
      this.context.warnings.push({ line: v.line, message: `${v.component}.${v.attribute} ${v.text} is outside [${min}, ${max}]; ${value < min ? min : max} is played` });
      value = Math.max(min, Math.min(max, value));
    }
    return { ...v, value };
  }

  /**
   * What pads, keys and buttons start, stop, go to, recall or turn on:
   * the names they use must be there
   */
  _checkTriggerActions(loop, song, scenes) {
    const tracks = new Set([...(loop?.tracks ?? []).map(t => t.name), ...(loop?.name ? [loop.name] : [])]);
    const rows = song?.sections ?? [];
    for (const [line, node] of this.context.sourceMap) {
      if (node.kind !== 'attribute' || node.owner?.kind !== 'trigger') continue;
      const value = this.store.getTriggerAttribute(node.owner.scopeKey, node.attribute);
      if (typeof value !== 'string') continue;
      const error = (message) => this.context.errors.push({ line, message });
      switch (node.attribute) {
        case 'scene':
          if (!scenes.has(value)) error(`No scene named "${value}". Write it at the left margin, e.g. "scene ${value}".`);
          break;
        case 'starts':
        case 'stops':
          if (value === 'on' && node.attribute === 'stops') break;
          {
            // starts bass, starts bass only, stops bass keys
            const names = node.attribute === 'starts' ? [value.split(/\s+/)[0]] : value.split(/\s+/);
            if (!loop) error(`"${node.attribute} ${value}" needs a loop: write one with a track named "${names[0]}".`);
            else for (const name of names) {
              if (!tracks.has(name)) error(`No track named "${name}" in the loop (it has ${[...tracks].join(', ')}).`);
            }
          }
          break;
        case 'goes': {
          const target = value.replace(/^to\s+/, '');
          if (!song) error('"goes to" needs a song to go to: write one under the loop.');
          else if (!(/^\d+$/.test(target) && +target >= 1 && +target <= rows.length) && !rows.some(r => r.label === target)) {
            error(`The song has no row "${target}": use a row's number (1 to ${rows.length}) or its name before the colon.`);
          }
          break;
        }
        case 'turns': {
          const [name] = value.split(/\s+/);
          const component = this.store.getComponent(name);
          if (!component) error(`No component named "${name}" to turn on or off.`);
          else if (SchemaUtils.getComponentSchema(component.type)?.role !== ComponentRole.PROCESSOR) {
            error(`"${name}" isn't a filter, effect or compressor: turns switches one of those on master.`);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  _checkInstruments(loop) {
    const names = new Set();
    const error = (line, message) => this.context.errors.push({ line, message });
    for (const [line, node] of this.context.sourceMap) {
      if (node.kind !== 'trigger' || node.type !== 'instrument') continue;
      const name = node.scopeKey.slice('instrument_'.length);
      if (names.has(name)) {
        error(line, `An instrument named "${name}" already exists. Give each sound a different name.`);
        continue;
      }
      names.add(name);
      const { oscillators } = this.store.getTriggerScopedComponents(node.scopeKey);
      if (!Object.values(oscillators ?? {}).some(osc => osc.attributes.part?.value !== 'bass' && osc.attributes.part !== 'bass')) {
        error(line, `Add an oscillator to instrument "${name}". A track needs at least one oscillator with part chord or both.`);
      }
    }
    for (const track of loop?.tracks ?? []) {
      if (track.instrument && !names.has(track.instrument)) {
        error(track.instrumentLine, `Unknown instrument "${track.instrument}". Define "instrument ${track.instrument}" at the left margin or remove this line to use the main sound.`);
      }
    }
    // A section that chooses an instrument (master, a key, pad or note)
    for (const [line, node] of this.context.sourceMap) {
      if (node.kind !== 'attribute' || node.attribute !== 'instrument' || node.owner?.kind !== 'trigger') continue;
      const chosen = this.store.getTriggerAttribute(node.owner.scopeKey, 'instrument');
      if (typeof chosen === 'string' && !names.has(chosen)) {
        error(line, `Unknown instrument "${chosen}". Define "instrument ${chosen}" at the left margin with an oscillator in it.`);
      }
    }
  }

  /**
   * Routing (CL-60): what goes into a mix must not come back round to it
   * (only feedback may, through its limit), feedback goes to a mix upstream,
   * and a track's into and send name what is there. Collects every effect
   * something sends to into the store, for the engine to build.
   */
  _checkRouting(loop) {
    const ctx = this.context;
    const store = this.store;
    const nameOf = (v) => {
      const raw = v && typeof v === 'object' && !v.type && 'value' in v ? v.value : v;
      return raw && typeof raw === 'object' ? raw.value : raw;
    };
    const sendsOf = (raw) => {
      const v = raw && typeof raw === 'object' && !Array.isArray(raw) && !raw.type && 'value' in raw ? raw.value : raw;
      return (Array.isArray(v) ? v : v ? [v] : []).filter(r => r && typeof r === 'object' && r.type === 'component_ref');
    };
    const mixes = new Map();
    const sendTargets = new Set();
    const fed = new Set();
    const noteSends = (raw) => {
      for (const ref of sendsOf(raw)) {
        if (ref.componentType === 'mix') fed.add(ref.value);
        else sendTargets.add(ref.value);
      }
    };
    for (const [name, info] of store.nameRegistry) {
      const component = info.type === 'variable' ? null : store.getComponent(name);
      if (!component) continue;
      if (component.type === 'mix') mixes.set(name, component);
      const into = nameOf(component.attributes?.into);
      if (typeof into === 'string') fed.add(into);
      noteSends(component.attributes?.send);
    }
    for (const [key, trigger] of Object.entries(store.components.triggers)) {
      if (!key.startsWith('instrument_')) continue;
      const into = nameOf(trigger.attributes?.into);
      if (typeof into === 'string') fed.add(into);
      noteSends(trigger.attributes?.send);
    }

    // A track's into and send: the score is read apart from the store
    for (const track of loop?.tracks ?? []) {
      if (track.into) {
        const info = store.getNameInfo(track.into);
        if (info?.type !== 'mix') ctx.addError(`Nothing is a mix named "${track.into}": write "mix ${track.into}" at the left margin`, track.intoLine);
        else fed.add(track.into);
      }
      for (const send of track.sends ?? []) {
        const component = store.getComponent(send.name);
        if (!component || !this.schemas.COMPONENT_SCHEMAS.mix.attributes.send.acceptsComponents.includes(component.type)) {
          ctx.addError(`"send" needs an effect or a mix by name; nothing like that is named "${send.name}"`, send.line);
        } else {
          ctx.usedNames.add(send.name);
          if (component.type === 'mix') fed.add(send.name);
          else sendTargets.add(send.name);
        }
      }
    }

    // Where each mix goes: into one mix, and sends to others
    const next = (name) => {
      const mix = mixes.get(name);
      if (!mix) return [];
      const into = nameOf(mix.attributes?.into);
      const out = typeof into === 'string' && mixes.has(into) ? [into] : [];
      for (const ref of sendsOf(mix.attributes?.send)) if (ref.componentType === 'mix') out.push(ref.value);
      return out;
    };
    const reaches = (from, target, seen = new Set()) => next(from).some(n =>
      n === target || (!seen.has(n) && (seen.add(n), reaches(n, target, seen))));
    for (const name of mixes.keys()) {
      if (!reaches(name, name)) continue;
      const line = ctx.attributeLines.get(`c:${name}|into`) ?? ctx.componentLines.get(name) ?? null;
      ctx.addError(`"${name}" comes back round into itself: only feedback can do that (feedback 30 under ${name})`, line);
      // (the engine never builds a loop without the limit)
      store.updateComponentAttribute(name, 'into', undefined);
      store.updateComponentAttribute(name, 'send', undefined);
    }

    // Feedback goes to the mix itself or one that feeds it
    for (const p of ctx.pending) {
      if (p.kind !== 'feedbackTarget') continue;
      const info = store.getNameInfo(p.name);
      const owner = p.owner.name;
      let why = null;
      if (!info) why = `nothing is named "${p.name}"`;
      else if (info.type !== 'mix') why = `"${p.name}" is ${article(info.type)}, and feedback goes to a mix`;
      else if (p.name !== owner && !reaches(p.name, owner)) why = `"${p.name}" doesn't go into "${owner}", so this wouldn't be feedback`;
      if (why) {
        ctx.addError(`Feedback goes back into this mix (feedback 30) or into a mix that feeds it: ${why}`, p.line);
        store.updateComponentAttribute(owner, 'feedback', undefined);
      } else {
        fed.add(p.name);
      }
    }

    // A mix nothing goes into is silent
    for (const name of mixes.keys()) {
      if (fed.has(name)) continue;
      ctx.addWarning(`mix "${name}" has nothing going into it: write "into ${name}" under an oscillator, instrument, track or mix`,
        ctx.componentLines.get(name) ?? null);
    }
    store.sendTargets = sendTargets;
  }

  /**
   * Every name a `from`, `output` or `sends` line gives is a device or
   * variable the document declares; one device at most gives the clock
   */
  _checkDevices(loop) {
    const devices = this.store.devices;
    const error = (line, message) => this.context.errors.push({ line, message });
    const unknown = (name) => `No device is named "${name}": name it at the left margin, like "device ${name} = launchpad"`;
    const plain = (v) => (v && typeof v === 'object' && 'value' in v ? v.value : v);
    for (const [line, node] of this.context.sourceMap) {
      if (node.kind !== 'attribute' || node.owner?.kind !== 'trigger') continue;
      const value = plain(this.store.getTriggerAttribute(node.owner.scopeKey, node.attribute));
      if (node.attribute === 'from' && typeof value === 'string') {
        if (!devices.has(value)) error(line, unknown(value));
        else if (node.owner.type === 'key' && !/^key_[a-g]#?-?\d/.test(node.owner.scopeKey)) {
          this.context.addWarning('"from" is for a MIDI key, like "key c1": the computer\'s keys come from no device', line);
        }
      }
      if (node.attribute === 'output' && typeof value === 'string') {
        const out = parseOutput(value);
        if (out.device && !devices.has(out.device)) error(line, unknown(out.device));
      }
    }
    for (const track of loop?.tracks ?? []) {
      if (track.output?.device && !devices.has(track.output.device)) error(track.outputLine, unknown(track.output.device));
    }
    const clocks = [...devices.values()].filter(d => d.clock === 'in');
    for (const d of clocks.slice(1)) {
      error(d.line, `Only one device can give the clock: "${clocks[0].name}" already does`);
    }
    for (const d of devices.values()) {
      for (const send of d.sends) {
        if (typeof send.value !== 'string') continue;
        if (this.store.getNameInfo(send.value)?.type !== 'variable') error(send.line, `No variable is named "${send.value}"`);
      }
    }
  }

  /**
   * A delay's feedback past 95 grows into a runaway unless master's
   * limiter guards the output: without it, 95 is played
   */
  _checkFeedback() {
    if (this.store.getTriggerAttribute('master', 'limiter') === 'on') return;
    for (const component of Object.values(this.store.components.global.delays || {})) {
      const raw = component.attributes?.feedback;
      const n = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
      if (typeof n !== 'number' || n <= 95) continue;
      this.store.updateComponentAttribute(component.name, 'feedback', 95);
      this.context.addWarning(`feedback ${n} only with "limiter on" under master (the echoes would grow without end); playing 95`,
        this.context.attributeLines.get(`c:${component.name}|feedback`) ?? null);
    }
  }

  /**
   * Settings that only mean something together (a band's low and high):
   * one without the other is ignored, and the editor says so
   */
  _checkPairedAttributes() {
    const { SchemaUtils: utils } = this.schemas;
    const check = (instances) => {
      for (const component of Object.values(instances || {})) {
        const attrs = utils.getComponentSchema(component?.type)?.attributes || {};
        for (const [attr, schema] of Object.entries(attrs)) {
          if (!schema.pairedWith || component.attributes[attr] === undefined) continue;
          if (component.attributes[schema.pairedWith] !== undefined) continue;
          this.context.addWarning(
            `"${attr}" needs "${schema.pairedWith}" too: write both, or use frequency and width`,
            this.context.attributeLines.get(`c:${component.name}|${attr}`) ?? null
          );
        }
      }
    };
    for (const instances of Object.values(this.store.components.global)) check(instances);
    for (const scope of Object.values(this.store.components.triggers)) {
      for (const instances of Object.values(scope || {})) check(instances);
    }
  }

  /**
   * A global component that only sounds when a section names it (a
   * master filter, effect or compressor) does nothing until one does
   */
  _checkUnusedComponents() {
    const { SchemaUtils: utils, TRIGGER_SCHEMAS: triggers } = this.schemas;
    const usedBy = new Map(); // component type -> [{ section, attribute }]
    for (const [section, schema] of Object.entries(triggers)) {
      for (const [attribute, attrSchema] of Object.entries(schema.attributes || {})) {
        if (attrSchema.notASlot) continue; // into and send name a destination
        for (const type of attrSchema.acceptsComponents || []) {
          if (!usedBy.has(type)) usedBy.set(type, []);
          usedBy.get(type).push({ section, attribute });
        }
      }
    }
    for (const instances of Object.values(this.store.components.global)) {
      for (const [name, component] of Object.entries(instances)) {
        const slots = usedBy.get(component.type);
        if (!slots || this.context.usedNames.has(name) || !utils.getComponentSchema(component.type)) continue;
        const how = orList(slots.map(s => `"${s.attribute} ${name}" under ${s.section}`));
        this.context.addWarning(
          `${component.type} "${name}" isn't used, so it does nothing: add ${how}`,
          this.context.componentLines.get(name) ?? null
        );
      }
    }
  }
}

/**
 * Create global parser instance
 * Note: This will be initialized after schemas and instanceStore are loaded
 */
let parser = null;

function initializeParser() {
  if (typeof COMPONENT_SCHEMAS === 'undefined' || typeof instanceStore === 'undefined') {
    console.error('Cannot initialize parser: schemas or instanceStore not loaded');
    return;
  }

  parser = new Parser({
    AttributeType,
    ComponentRole,
    COMPONENT_SCHEMAS,
    TRIGGER_SCHEMAS,
    SchemaUtils
  }, instanceStore);

}

export { ExpressionEvaluator, Parser, parser, initializeParser, stripComment };
