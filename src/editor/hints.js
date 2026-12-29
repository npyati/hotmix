/**
 * Hints: what can be written at the cursor, and the change each one makes.
 * The one source for every place that offers something to write: the
 * desktop's palette (src/ui/tray.js), the phone web's write bar
 * (src/ui/write-bar.js) and the iPhone app (its core/bridge.js), so they
 * offer the same things. Read from the text and the schemas, never from a
 * list of its own (Nick, Dec 29: the "app should be able to put in
 * everything ... I like hinting").
 *
 * A word half typed narrows the hints to those that start with it, and
 * taking one finishes the word.
 */
import { componentKinds, blockFor, findSection, sectionInsertion } from './palette.js';
import { paletteContext, actChange } from './palette-context.js';
import { COMPONENT_SCHEMAS, TRIGGER_SCHEMAS } from '../dsl/schemas.js';
import { KIND_INK, componentGroup } from '../ui/kinds.js';

// What the schemas don't describe
const OTHER_KINDS = {
  variable: 'A named number to use in settings',
  loop: 'A repeating pattern of notes, in tracks that each play an instrument',
  song: 'The order the loop\'s tracks play in, once through',
  pattern: 'A step sequencer: numbered steps, each with a note',
  scene: 'Many values set at once, for a pad or key to recall',
  module: 'A block of components with settings, written once and used by name',
  list: 'Some words, for "for each" to write lines from',
  device: 'A MIDI device, by a piece of its name',
  name: 'What the instrument is called',
};

/** Every kind of block, in groups by what it does */
export function kindGroups() {
  const groups = ['sound', 'motion', 'filters', 'effects'].map(name => ({ name, ink: KIND_INK[name], items: [] }));
  const item = (kind, detail) => ({ label: kind, detail, act: { type: 'kind', kind }, title: `${detail || kind}: drag it into the document, or click to add one at the cursor` });
  for (const kind of componentKinds()) {
    groups.find(g => g.name === componentGroup(kind)).items.push(item(kind, COMPONENT_SCHEMAS[kind].description));
  }
  // Sections (how the keys play, master, the bass...) and the rest
  groups.unshift({ name: 'sections', ink: KIND_INK.sections, items: [
    ...Object.keys(TRIGGER_SCHEMAS).map(kind => item(kind, TRIGGER_SCHEMAS[kind].description)),
    ...Object.entries(OTHER_KINDS).map(([kind, detail]) => item(kind, detail)),
  ] });
  return groups.filter(g => g.items.length);
}

// The word being typed at the cursor, when it's the last on its line
function typedWord(text, head) {
  const start = text.lastIndexOf('\n', head - 1) + 1;
  const next = text.indexOf('\n', head);
  const before = text.slice(start, head), after = text.slice(head, next < 0 ? text.length : next);
  const m = /^(\s+(?:[A-Za-z_][\w-]*\s+)?|)([A-Za-z_][\w-]*)$/.exec(before);
  return m && !after.trim() ? { from: start + m[1].length, word: m[2] } : null;
}

const groupsAt = (text, head) => {
  const ctx = paletteContext(text, head);
  return { ...ctx, groups: ctx.kind === 'top' ? kindGroups() : ctx.groups };
};

/**
 * What can be written at `head`: paletteContext's answer, with groups
 * outside a block too. `typed` is { from, word } when a half-typed word
 * narrowed them.
 */
export function hints(text, head) {
  const typed = typedWord(text, head);
  if (typed) {
    const rest = text.slice(0, typed.from) + text.slice(head);
    const word = typed.word.toLowerCase();
    const ctx = groupsAt(rest, typed.from);
    const groups = ctx.groups
      .map(g => ({ ...g, items: g.items.filter(i => i.label.toLowerCase().startsWith(word) && i.act.type !== 'append') }))
      .filter(g => g.items.length);
    // (a word already whole has nothing left to finish)
    if (groups.length && !groups.some(g => g.items.some(i => i.label.toLowerCase() === word))) return { ...ctx, groups, typed };
  }
  return groupsAt(text, head);
}

/**
 * On a setting's value, what else fits the block it's in: { heading, groups },
 * or null. The value's own hints say only what the value can be.
 */
export function blockHints(text, head) {
  const ctx = paletteContext(text, head);
  if (ctx.kind !== 'value') return null;
  const lines = text.split('\n');
  const end = lines.slice(0, ctx.owner.line + 1).join('\n').length;
  const block = paletteContext(text, end);
  return block.kind === 'block' ? { heading: block.heading, groups: block.groups } : null;
}

/**
 * The change taking a hint makes, as one replacement: { from, to, insert,
 * caret }, or null. A section there can be only one of is gone to instead.
 */
export function hintChange(text, head, act, typed = null) {
  const base = typed ? text.slice(0, typed.from) + text.slice(head) : text;
  const at = typed ? typed.from : head;
  let change;
  if (act.type === 'kind') {
    const block = blockFor(act.kind, base);
    if (!block) return null;
    const lines = base.split('\n');
    const found = !block.single ? -1 : block.already ? lines.findIndex(l => block.already.test(l)) : findSection(lines, block.lines[0]);
    if (found >= 0) {
      const end = lines.slice(0, found + 1).join('\n').length;
      change = { changes: { from: end, insert: '' }, caret: end };
    } else if (block.top) {
      const insert = `${block.lines.join('\n')}\n${base.trim() ? '\n' : ''}`;
      change = { changes: { from: 0, insert }, caret: block.lines[0].length };
    } else {
      const { from, insert, caret } = sectionInsertion(base, at, block.lines);
      change = { changes: { from, insert }, caret };
    }
  } else {
    change = actChange(base, act);
  }
  if (!change) return null;
  const list = [].concat(change.changes).sort((a, b) => a.from - b.from);
  let out = '', pos = 0;
  for (const c of list) {
    out += base.slice(pos, c.from) + c.insert;
    pos = c.to ?? c.from;
  }
  out += base.slice(pos);
  return { ...difference(text, out), caret: change.caret };
}

// The one stretch that differs between two texts
function difference(a, b) {
  let from = 0;
  while (from < a.length && from < b.length && a[from] === b[from]) from++;
  let end = 0;
  while (end < a.length - from && end < b.length - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { from, to: a.length - end, insert: b.slice(from, b.length - end) };
}

