/** Modules of pattern lines: used in a pattern, they change what is above */
import { describe, it, expect } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { eventsAt } from '../src/dsl/pattern-turns.js';
import { formatDocument } from '../src/editor/format.js';
import { newStepLine } from '../src/ui/step-row.js';

schemas.initializeChordValues();
function read(text, source = null) {
  const store = new InstanceStore();
  const parser = new Parser(schemas, store);
  parser.moduleSource = source;
  return { ...parser.parse(text), store };
}
const STUTTER = `module stutter
  input
  setting amount = 2 [2, 8]
  every 2nd time
    speed amount
`;
const BASE = `oscillator a
  wave sine
pattern kick
  steps 4
  1 c2
  3 e2
`;
const doc = (modules, lines) => `${BASE}${modules}pattern groove\n${lines.map(l => `  ${l}`).join('\n')}\nloop x\n  pattern groove`;
const at = (text, needle) => text.split('\n').findIndex(l => l.trim() === needle) + 1;
function plays(modules, lines, n = 0, source) {
  const result = read(doc(modules, lines), source);
  expect(result.errors).toEqual([]);
  return eventsAt(result.loop, n, 1).map(e => `${Math.round((e.start + 1) * 100) / 100} ${e.pitch}`).join(', ');
}
const wrong = (modules, lines, source) => {
  const text = doc(modules, lines);
  return read(text, source).errors.map(e => [text.split('\n')[e.line - 1].trim(), e.message]);
};

describe('a module of pattern lines', () => {
  it('changes the pattern it is under, or everything above it', () => {
    const under = ['play kick', '  stutter', 'spread c5 1 time over 4 steps'];
    expect(plays(STUTTER, under, 0)).toBe('1 c2, 1 c5, 3 e2');
    expect(plays(STUTTER, under, 1)).toBe('1 c2, 1 c5, 2 e2, 3 c2, 4 e2');
    expect(plays(STUTTER, ['play kick', 'spread c5 1 time over 4 steps', 'stutter'], 1)).toBe('1 c2, 1 c5, 2 e2, 3 c2, 3 c5, 4 e2');
  });
  it('takes its own settings at each use', () => {
    const lines = ['play kick', '  stutter', '    amount 4', '  up 1 octave'];
    expect(plays(STUTTER, lines, 1)).toBe('1 c3, 1.5 e3, 2 c3, 2.5 e3, 3 c3, 3.5 e3, 4 c3, 4.5 e3');
    expect(plays(STUTTER, ['play kick', '  stutter', '    amount 4', 'play kick', '  stutter'], 1).split(', ')).toHaveLength(12);
  });
  it('can hold notes, take a note or a pattern as a setting, and use another module', () => {
    const FLOOR = 'module floor\n  setting note = c1\n  spread note 2 times over 4 steps\n';
    expect(plays(FLOOR, ['floor'])).toBe('1 c1, 3 c1');
    expect(plays(FLOOR, ['play kick', 'floor', '  note g5'])).toBe('1 c2, 1 g5, 3 e2, 3 g5');
    const FILL = 'module filled\n  setting count = 2 [2, 8]\n  setting fill = kick\n  every count times\n    play fill\n      up 1 octave\n';
    expect(plays(FILL, ['play kick', 'filled'], 1)).toBe('1 c2, 1 c3, 3 e2, 3 e3');
    expect(plays(`${STUTTER}module more\n  setting much = 4 [2, 8]\n  stutter\n    amount much\n  reverse\n`, ['play kick', '  more'], 1).split(', ')).toHaveLength(8);
    expect(plays('module steps-of-mine\n  setting cut = 1\n  steps 4\n  2 c5\n  4 c5 a.volume cut\n', ['steps-of-mine'])).toBe('2 c5, 4 c5');
  });
  it('can come from a use line', () => {
    const source = () => ({ text: STUTTER, version: '3f9a1c0b2e' });
    expect(plays('use nick/stutter 3f9a1c0b2e\n', ['play kick', '  stutter'], 1, source)).toBe('1 c2, 2 e2, 3 c2, 4 e2');
    const unused = read('use nick/stutter 3f9a1c0b2e\noscillator a', source).warnings.map(w => w.message);
    expect(unused).toEqual([expect.stringMatching(/write stutter in a pattern/)]);
  });
});

describe('its mistakes', () => {
  it('are named on the line to change', () => {
    expect(wrong(STUTTER, ['play kick', '  stutter', '    amount 9'])).toEqual([['amount 9', expect.stringMatching(/from 2 to 8/)]]);
    expect(wrong(STUTTER, ['play kick', '  stutter', '    amount lots'])).toEqual([['amount lots', expect.stringMatching(/a number from 2 to 8/)]]);
    expect(wrong(STUTTER, ['play kick', '  stutter', '    speed 2'])).toEqual([['speed 2', expect.stringMatching(/has the settings amount/)]]);
    expect(wrong(STUTTER, ['play kick', '  stutter 4'])).toEqual([['stutter 4', expect.stringMatching(/by itself/)]]);
    expect(wrong(STUTTER, ['stutter'])).toEqual([['stutter', expect.stringMatching(/nothing above this/)]]);
    expect(wrong('module bad\n  every 2nd time\n    speed 90\n', ['play kick', '  bad', 'play kick', '  bad'])).toEqual([['speed 90', expect.stringMatching(/speed from/)]]);
    expect(wrong('module f\n  setting which = kick\n  play which\n', ['f', '  which nope'])).toEqual([['which nope', expect.stringMatching(/No pattern named "nope"/)]]);
    expect(wrong('module s\n  setting time = 2\n  every time time\n    reverse\n', ['play kick', 's'])).toEqual([['setting time = 2', expect.stringMatching(/another name/)]]);
  });
  it('say where a module can go', () => {
    const FLOOR = 'module floor\n  spread c2 2 times over 4 steps\n';
    const ECHO = 'module echo-box\n  delay\n    time 300\n';
    expect(wrong(FLOOR, ['play kick', '  floor'])).toEqual([['floor', expect.stringMatching(/can't go under "play"/)]]);
    expect(wrong(`${FLOOR}module outer\n  floor\n`, ['play kick', '  outer'])).toHaveLength(1);
    expect(plays(FLOOR, ['play kick', 'every 2nd time', '  floor'], 1).split(', ')).toHaveLength(4);
    expect(wrong(ECHO, ['play kick', '  echo-box'])).toEqual([['echo-box', expect.stringMatching(/changes a sound/)]]);
    expect(read(`${STUTTER}oscillator a\n  stutter`).errors.map(e => [e.line, e.message])).toEqual([[7, expect.stringMatching(/changes a pattern/)]]);
    expect(read('module reverse\n  up 1 octave').errors[0].message).toMatch(/built-in/);
  });
  it('can\'t hang the page', () => {
    const many = (name, of) => `module ${name}\n${`  ${of}\n`.repeat(30)}`;
    const start = Date.now();
    expect(wrong(many('me', 'me'), ['play kick', 'me']).at(-1)[1]).toMatch(/too deeply/);
    expect(wrong(many('m1', 'm2') + many('m2', 'm3') + many('m3', 'm4') + many('m4', 'm5') + many('m5', 'reverse'), ['play kick', 'm1']).some(e => /more than 20000 lines/.test(e[1]))).toBe(true);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe('around the text', () => {
  const text = doc(STUTTER, ['steps 4', '1 c2', 'play kick', '  stutter', '    amount 4']);
  it('a pattern keeps its own lines', () => {
    const { store, sourceMap } = read(text);
    const groove = store.patterns.get('groove');
    expect(groove.endLine).toBe(at(text, 'amount 4'));
    expect(sourceMap.lineToNode(at(text, 'amount 4'))).toMatchObject({ kind: 'pattern', name: 'groove' });
  });
  it('a blank line after a module\'s settings isn\'t part of the pattern', () => {
    const { store } = read(text.replace('\nloop x', '\n\nloop x'));
    expect(store.patterns.get('groove').endLine).toBe(at(text, 'amount 4'));
  });
  it('a new step goes in the pattern, never in the module', () => {
    const own = doc('module two\n  setting note = c3\n  1 note\n  3 note\n', ['two', '  note d3']);
    const { store } = read(own);
    const lines = own.split('\n');
    expect(newStepLine(store.patterns.get('groove'), 4, n => lines[n - 1])).toEqual({ after: at(own, 'note d3'), text: '  5 d3' });
  });
  it('Format Document leaves a module\'s settings alone, and writes its lines in full', () => {
    const short = 'module go\n\n  setting speed = 2\n  every 4\n    speed 2\n    late .5\n\npattern g\n  play k\n    go\n      speed 2\n';
    expect(formatDocument(short)).toBe('module go\n  setting speed = 2\n  every 4th time\n    speed 2x\n    late by half a step\n\npattern g\n  play k\n    go\n      speed 2\n');
    expect(formatDocument('module go\n  lfo w\n    speed 2\n')).toBe('module go\n  lfo w\n    speed 2\n');
    expect(formatDocument(text)).toContain('  play kick\n    stutter\n      amount 4');
  });
});
