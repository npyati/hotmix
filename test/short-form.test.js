// CL-65 (Nick, Dec 23): the short form. A component without a name gets
// one from the name pool; one written under an oscillator or master,
// without a name, is defined and used there in one go, its main setting on
// the header line. The parsed model is the long form's: ordinary named
// components plus the settings that name them.
import { describe, it, expect } from 'vitest';
import { Text } from '@codemirror/state';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { formatDocument } from '../src/editor/format.js';
import { writeBackLine, writeBackChange, writeBackQuery } from '../src/ui/write-back.js';
import { autoNamePlacements } from '../src/editor/auto-names.js';

initializeChordValues();

function parse(lines) {
  const store = new InstanceStore();
  const parser = new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, store);
  const result = parser.parse(Array.isArray(lines) ? lines.join('\n') : lines);
  return { result, store };
}

const clean = (result) => ({ errors: result.errors, warnings: result.warnings });
const ref = (value, componentType) => ({ type: 'component_ref', value, componentType });

describe('a component without a name', () => {
  it('is given the first free name from the pool, reported with its line', () => {
    const { result, store } = parse(['oscillator', '  wave square']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(result.autoNames).toEqual([{ line: 1, name: 'acorn', type: 'oscillator' }]);
    expect(store.getComponent('acorn').attributes.wave.value).toBe('square');
    expect(result.sourceMap.lineToNode(1)).toMatchObject({ kind: 'component', name: 'acorn', auto: true });
  });

  it('never takes a name the document declares, even further down', () => {
    const { result } = parse(['oscillator', '  pitch 0', '    modulation acorn', 'lfo acorn', 'variable brook = 2', 'oscillator']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(result.autoNames.map(a => a.name)).toEqual(['cedar', 'dew']);
  });

  it('leaves a component with a name meaning what it did', () => {
    const { result, store } = parse(['oscillator sine', 'lowpass c5', '  frequency 300', 'master', '  filter c5']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(result.autoNames).toEqual([]);
    expect(store.getComponent('sine').type).toBe('oscillator');
    expect(store.getComponent('c5').attributes.frequency.value).toBe(300);
  });

  it('still names a bad name as one', () => {
    const { result } = parse(['oscillator 5', 'oscillator my lead']);
    expect(result.errors.map(e => e.line)).toEqual([1, 2]);
  });
});

describe('a filter or effect written where it is used', () => {
  it('reads the same as the long form', () => {
    const short = parse([
      'variable brightness = 2400 [300, 9000]',
      'oscillator lead',
      '  wave sawtooth',
      '  lowpass brightness',
      '    resonance 4',
      '  volume 40',
      'master',
      '  delay 1/8',
      '    feedback 50',
      '  reverb 2s',
    ]);
    const names = short.result.autoNames.map(a => a.name);
    expect(names).toEqual(['acorn', 'brook', 'cedar']);
    const long = parse([
      'variable brightness = 2400 [300, 9000]',
      'oscillator lead',
      '  wave sawtooth',
      '  filter acorn',
      '  volume 40',
      'lowpass acorn',
      '  frequency brightness',
      '  resonance 4',
      'delay brook',
      '  time 1/8 bar',
      '  feedback 50',
      'reverb cedar',
      '  decay 2s',
      'master',
      '  effect brook cedar',
    ]);
    expect(clean(short.result)).toEqual({ errors: [], warnings: [] });
    expect(clean(long.result)).toEqual({ errors: [], warnings: [] });
    expect(short.store.components).toEqual(long.store.components);
    expect(short.store.variables).toEqual(long.store.variables);
  });

  it('under an oscillator: the first goes to filter, more to effect', () => {
    const { result, store } = parse(['oscillator', '  lowpass 800', '  highpass 100', '  distortion 40']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const [osc, low, high, grit] = result.autoNames.map(a => a.name);
    expect(store.getComponent(osc).attributes.filter.value).toEqual(ref(low, 'lowpass'));
    expect(store.getComponent(osc).attributes.effect.value).toEqual([ref(high, 'highpass'), ref(grit, 'distortion')]);
    expect(store.getComponent(low).attributes.frequency.value).toBe(800);
    expect(store.getComponent(grit).attributes.amount.value).toBe(40);
  });

  it('after it, the oscillator\'s own settings carry on', () => {
    const { result, store } = parse(['oscillator lead', '  lowpass 800', '    resonance 3', '  volume 30']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getComponent('lead').attributes.volume.value).toBe(30);
    expect(store.getComponent(result.autoNames[0].name).attributes.resonance.value).toBe(3);
  });

  it('under master: filters and effects in the order written, with the named ones', () => {
    const { result, store } = parse([
      'oscillator lead',
      'reverb room',
      'master',
      '  lowpass 1200',
      '  delay 300',
      '  effect room',
      '  pan -40',
    ]);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const [low, echo, pan] = result.autoNames.map(a => a.name);
    expect(store.getTriggerAttribute('master', 'filter')).toEqual(ref(low, 'lowpass'));
    expect(store.getTriggerAttribute('master', 'effect')).toEqual([ref(echo, 'delay'), ref('room', 'reverb'), ref(pan, 'pan')]);
    expect(store.getComponent(echo).attributes.time.value).toBe(300);
    // ordinary components at the margin's scope
    expect(store.getComponent(echo).scope).toBe('global');
  });

  it('a fraction on the header is a length in bars; a unit or "bar" works as on its own line', () => {
    const { result, store } = parse(['master', '  delay 1/8', '  delay 1/4d', '  delay 1/2 bar', '  delay 0.3s', '  reverb 3s']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const [a, b, c, d, e] = result.autoNames.map(x => store.getComponent(x.name).attributes);
    expect(a.time.value.sync).toEqual({ bars: 0.125, as: 'ms' });
    expect(b.time.value.sync.bars).toBeCloseTo(0.375);
    expect(c.time.value.sync.bars).toBe(0.5);
    expect(d.time.value).toBe(300);
    expect(e.decay.value).toBe(3000);
  });

  it('an lfo takes its rate on the header', () => {
    const { result, store } = parse(['oscillator', '  pitch 0', '    modulation wobble', 'lfo wobble', '  depth 20', 'lfo 1/4']);
    expect(result.warnings.map(w => w.message)).toEqual([]);
    expect(store.getComponent(result.autoNames[1].name).attributes.rate.value.sync.bars).toBe(0.25);
  });

  it('a modulation right under the header moves the main setting', () => {
    const { result, store } = parse(['oscillator', '  lowpass 600', '    modulation sweep', 'envelope sweep', '  decay 300']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const filter = store.getComponent(result.autoNames[1].name);
    expect(filter.attributes.frequency.value).toBe(600);
    expect(filter.attributes.frequency.modulation).toMatchObject({ type: 'component_ref', value: 'sweep' });
  });

  it('a named filter under master keeps the long form: defined there, used by name', () => {
    const { result, store } = parse(['oscillator lead', 'master', '  lowpass tone', '    frequency 500', '  filter tone']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getTriggerAttribute('master', 'filter')).toEqual(ref('tone', 'lowpass'));
    expect(store.getComponent('tone').scope).toBe('trigger');
  });

  it('master\'s compressor line is still its setting', () => {
    const { result } = parse(['oscillator lead', 'compressor squash', 'master', '  compressor squash']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(result.autoNames).toEqual([]);
  });

  it('in a note section an unnamed component belongs to that note, as a named one does', () => {
    const { result, store } = parse(['oscillator lead', 'note c4', '  delay 200']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const name = result.autoNames[0].name;
    expect(store.getComponent(name)).toMatchObject({ type: 'delay', scope: 'trigger', scopeKey: 'note_c4' });
    expect(store.getComponent(name).attributes.time.value).toBe(200);
  });

  it('a named component under an oscillator is defined and used there (CL-91)', () => {
    const { result, store } = parse(['oscillator lead', '  lowpass tone']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getComponent('lead').attributes.filter.value).toEqual(ref('tone', 'lowpass'));
  });
});

describe('the editor and the panel', () => {
  it('a slider writes the main setting back onto the header line', () => {
    const text = ['oscillator', '  lowpass 800 # warm', '    resonance 2'];
    const { result } = parse(text);
    const name = result.autoNames[1].name;
    const query = writeBackQuery('lowpass', name, 'frequency', Object.keys(TRIGGER_SCHEMAS));
    const line = writeBackLine(result.sourceMap.lines, query);
    expect(line).toBe(2);
    const from = text[0].length + 1;
    const change = writeBackChange({ from, to: from + text[1].length, text: text[1], number: 2 }, 'attribute', 1200);
    const doc = text.join('\n');
    expect(doc.slice(0, change.from) + change.insert + doc.slice(change.to)).toContain('  lowpass 1200 # warm');
  });

  it('places each faint name at the end of its header, before a comment', () => {
    const lines = ['oscillator', '  lowpass 800   # warm', '  volume 40'];
    const { result } = parse(lines);
    const doc = Text.of(lines);
    expect(autoNamePlacements(result, doc)).toEqual([
      { pos: 'oscillator'.length, name: 'acorn' },
      { pos: doc.line(2).from + '  lowpass 800'.length, name: 'brook' },
    ]);
  });

  it('Format Document never rewrites short into long', () => {
    const doc = 'variable brightness = 2400 [300, 9000]\n\noscillator\n  wave sawtooth\n  lowpass brightness\n    resonance 4\n\nmaster\n  delay 1/8\n  reverb\n';
    expect(formatDocument(doc)).toBe(doc);
  });

  it('Format Document places a ragged short form as the parser reads it', () => {
    // (three-space indents: a ragged block, placed by what each row is)
    const messy = 'oscillator\n   wave sawtooth\n   lowpass 800\n      resonance 4\n   volume 40\n';
    const tidy = formatDocument(messy);
    expect(tidy).toBe('oscillator\n  wave sawtooth\n  lowpass 800\n    resonance 4\n  volume 40\n');
    const a = parse(messy);
    const b = parse(tidy);
    expect(b.store.components).toEqual(a.store.components);
  });
});
