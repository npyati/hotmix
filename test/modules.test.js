// CL-120 (Nick, Dec 24: "Good, proceed"): modules. A named block that takes
// settings, used like a built-in; `use` pulls one in by reference; `locked`
// makes any section read-only in the editor.
import { describe, it, expect } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { expandModules, readUse, readModules, moduleCopy, MODULE_VARIABLE_PREFIX } from '../src/dsl/modules.js';

initializeChordValues();

function parse(lines, source = null) {
  const store = new InstanceStore();
  const parser = new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, store);
  parser.moduleSource = source;
  const result = parser.parse(Array.isArray(lines) ? lines.join('\n') : lines);
  return { result, store };
}

const ECHO = [
  'module tape-echo',
  '  input',
  '  setting time = 300 [20, 2000]',
  '  setting amount = 40 [0, 100]',
  '  delay',
  '    time time',
  '    mix amount',
];

const delays = (store) => Object.values(store.components.global.delays || {});

describe('a module in the document', () => {
  it('is used like an effect, under an oscillator, with its settings below', () => {
    const { result, store } = parse([...ECHO, '', 'oscillator lead', '  wave sawtooth', '  tape-echo', '    time 500']);
    expect(result.errors).toEqual([]);
    const d = delays(store);
    expect(d).toHaveLength(1);
    const vars = store.variables.global;
    const time = Object.keys(vars).find((n) => n.startsWith(MODULE_VARIABLE_PREFIX) && n.endsWith('_time'));
    expect(vars[time].value).toBe(500);
    const amount = Object.keys(vars).find((n) => n.endsWith('_amount'));
    expect(vars[amount].value).toBe(40);
    // what was generated has no line in the document
    expect(vars[time].lineNumber).toBe(null);
  });

  it('marks what it wrote, so the panel leaves it out', () => {
    const { store } = parse([...ECHO, 'oscillator lead', '  tape-echo', 'delay mine']);
    const [made] = delays(store).map((d) => d.name).filter((n) => n !== 'mine');
    expect(store.generated.has(made)).toBe(true);
    expect(store.generated.has('mine')).toBe(false);
    expect(store.generated.has('lead')).toBe(false);
  });

  it('with no use, plays nothing and is not an error', () => {
    const { result, store } = parse([...ECHO, '', 'oscillator lead']);
    expect(result.errors).toEqual([]);
    expect(delays(store)).toHaveLength(0);
  });

  it('used twice gives two of everything', () => {
    const { result, store } = parse([...ECHO, '', 'oscillator lead', '  tape-echo', 'oscillator pad', '  tape-echo', '    amount 10']);
    expect(result.errors).toEqual([]);
    expect(delays(store)).toHaveLength(2);
  });

  it('under master too', () => {
    const { result, store } = parse([...ECHO, '', 'oscillator', 'master', '  tape-echo']);
    expect(result.errors).toEqual([]);
    expect(store.getTriggerAttribute('master', 'effect')).toMatchObject({ type: 'component_ref', componentType: 'delay' });
  });

  it("a bare component inside takes the module's name, not a pool word", () => {
    const { result, store } = parse([...ECHO, '', 'oscillator lead', '  tape-echo', '', 'oscillator pad', '  tape-echo']);
    expect(result.errors).toEqual([]);
    expect(store.getComponentAttribute('lead', 'effect')).toMatchObject({ value: { value: 'tape_echo' } });
    expect(store.getComponentAttribute('pad', 'effect')).toMatchObject({ value: { value: 'tape_echo_2' } });
  });

  it('keeps every later line where it was: errors and the source map point at the document', () => {
    const doc = [...ECHO, '', 'oscillator lead', '  tape-echo', '', 'oscillator pad', '  wave nonsense'];
    const { result } = parse(doc);
    const bad = doc.indexOf('  wave nonsense') + 1;
    expect(result.errors.map((e) => e.line)).toContain(bad);
    expect(result.sourceMap.lineToNode(bad)).toMatchObject({ kind: 'attribute', attribute: 'wave' });
    const header = doc.indexOf('oscillator pad') + 1;
    expect(result.sourceMap.lineToNode(header)).toMatchObject({ kind: 'component' });
    // nothing from the expansion lands on the module or usage lines
    expect(result.sourceMap.lineToNode(doc.indexOf('  tape-echo') + 1)).toBe(null);
  });

  it('an unknown setting is an error on its own line', () => {
    const doc = [...ECHO, 'oscillator lead', '  tape-echo', '    speed 2'];
    const { result } = parse(doc);
    expect(result.errors).toEqual([expect.objectContaining({ line: doc.length, message: expect.stringContaining('time, amount') })]);
  });

  it('an error inside the module lands on the module line that has it', () => {
    const doc = ['module grit', '  distortion', '    amount banana', 'oscillator', '  grit'];
    const { result } = parse(doc);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0].line).toBe(3);
  });

  it('a module can use another', () => {
    const { result, store } = parse([...ECHO, 'module dub', '  tape-echo', '    time 800', '  reverb', 'oscillator lead', '  dub']);
    expect(result.errors).toEqual([]);
    expect(delays(store)).toHaveLength(1);
  });

  it('a module that uses itself is stopped', () => {
    const { result } = parse(['module loop-de-loop', '  loop-de-loop', 'oscillator', '  loop-de-loop']);
    expect(result.errors.some((e) => /too deeply/.test(e.message))).toBe(true);
  });

  it('names: two of one, a built-in, a bad one', () => {
    expect(parse(['module a', '  reverb', 'module a', '  reverb']).result.errors[0].message).toMatch(/already exists/);
    expect(parse(['module delay', '  reverb']).result.errors[0].message).toMatch(/built-in/);
    expect(parse(['module', '  reverb']).result.errors[0].message).toMatch(/Name the module/);
  });

  it('a document without modules parses exactly as before', () => {
    const text = 'oscillator lead\n  wave square\nmaster\n  delay 1/8';
    expect(expandModules(text).changed).toBe(false);
  });
});

describe('use', () => {
  it('reads each kind of reference', () => {
    expect(readUse('nick/tape-echo 3f9a1c0b2e')).toMatchObject({ kind: 'community', handle: 'nick', name: 'tape-echo', version: '3f9a1c0b2e', key: 'm/nick/tape-echo/3f9a1c0b2e' });
    expect(readUse('nick/tape-echo')).toMatchObject({ kind: 'community', version: null, key: null });
    expect(readUse('hotmix.studio/i/3f9a1c0b2e')).toMatchObject({ kind: 'id', id: '3f9a1c0b2e' });
    expect(readUse('tape-echo.hot')).toMatchObject({ kind: 'file', name: 'tape-echo' });
    expect(readUse('nick/tape-echo latest').error).toMatch(/version/);
    expect(readUse('').error).toBeTruthy();
  });

  it('pulls a module in without pasting it', () => {
    const source = (use) => (use.ref === 'nick/tape-echo' ? { text: ECHO.join('\n'), version: '3f9a1c0b2e' } : { error: 'no' });
    const { result, store } = parse(['use nick/tape-echo 3f9a1c0b2e', 'oscillator lead', '  tape-echo', '    time 900'], source);
    expect(result.errors).toEqual([]);
    expect(delays(store)).toHaveLength(1);
  });

  it('a file saved in this browser', () => {
    const source = (use) => (use.kind === 'file' && use.name === 'echoes' ? ECHO.join('\n') : { error: 'There is no echoes.hot in this browser.' });
    expect(parse(['use echoes.hot', 'oscillator', '  tape-echo'], source).result.errors).toEqual([]);
    expect(parse(['use nope.hot', 'oscillator'], source).result.errors[0]).toMatchObject({ line: 1 });
  });

  it('while fetching it says so, and errors in its lines belong to the use line', () => {
    expect(parse(['use nick/tape-echo', 'oscillator'], () => ({ pending: true })).result.warnings[0].message).toMatch(/Fetching nick\/tape-echo/);
    const broken = 'module fuzz\n  distortion\n    amount banana';
    const { result } = parse(['use nick/fuzz', 'oscillator', '  fuzz'], () => broken);
    expect(result.errors[0].line).toBe(3);
  });

  it('a community reference takes only the module it names', () => {
    const two = [...ECHO, 'module other', '  reverb'].join('\n');
    const { result } = parse(['use nick/tape-echo', 'oscillator', '  other'], () => two);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe('locked', () => {
  it('is read by the editor and ignored by the parser, anywhere', () => {
    const { result, store } = parse(['oscillator lead', '  locked', '  wave square', 'master', '  locked']);
    expect(result.errors).toEqual([]);
    expect(store.getComponent('lead').attributes.wave).toBeDefined();
  });
});

describe('a copy', () => {
  it('is the block with where it came from', () => {
    const copy = moduleCopy([...ECHO, '', 'oscillator'].join('\n'), 'tape-echo', 'nick/tape-echo 3f9a1c0b2e');
    expect(copy.split('\n')[0]).toBe('# from nick/tape-echo 3f9a1c0b2e');
    expect(copy.split('\n').slice(1)).toEqual(ECHO);
    expect(readModules(copy).modules.has('tape-echo')).toBe(true);
  });
});
