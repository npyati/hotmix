/**
 * CL-91: rough edges found writing the device starters (Dec 23). Each
 * item from the card has its own block.
 */
import { describe, it, expect } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };

function parse(lines) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(Array.isArray(lines) ? lines.join('\n') : lines);
  return { result, store };
}
const clean = (result) => ({ errors: result.errors, warnings: result.warnings });
const auto = (result, type) => result.autoNames.find(a => a.type === type)?.name;

describe('2: a short-form header\'s main setting takes a modulation line', () => {
  it('moves the main setting, a variable or a number, and keeps the settings under it', () => {
    for (const main of ['cutoff', '800']) {
      const { result, store } = parse([
        'variable cutoff = 420 [150, 3000]', 'envelope squelch', '  depth 500',
        'oscillator', '  lowpass ' + main, '    modulation squelch', '    resonance 14',
      ]);
      expect(clean(result)).toEqual({ errors: [], warnings: [] });
      const f = store.getComponent(auto(result, 'lowpass')).attributes;
      expect(f.frequency.modulation).toMatchObject({ value: 'squelch', componentType: 'envelope' });
      expect(f.resonance.value).toBe(14);
    }
  });
});

describe('4: every movement effect, the crusher, tape and shift have a main setting', () => {
  it.each([
    ['chorus 0.3', 'chorus', 'rate', 0.3],
    ['flanger 0.2', 'flanger', 'rate', 0.2],
    ['phaser 0.5', 'phaser', 'rate', 0.5],
    ['crush 6', 'crush', 'bits', 6],
    ['tape 40', 'tape', 'wobble', 40],
    ['shift -700', 'shift', 'pitch', -700],
  ])('%s', (line, type, setting, value) => {
    const { result, store } = parse(['oscillator', '  wave sawtooth', 'master', '  ' + line]);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getComponent(auto(result, type)).attributes[setting].value).toBe(value);
  });

  it('a word there is still a name', () => {
    const { result, store } = parse(['chorus wide', '  depth 60', 'master', '  effect wide']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getComponent('wide').type).toBe('chorus');
  });
});

describe('5: the short form under a mix', () => {
  it('is the mix\'s filter, read as the long form', () => {
    const { result, store } = parse(['mix drift', '  feedback 30', '  lowpass 1800', '    resonance 3', 'oscillator', '  into drift']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const name = auto(result, 'lowpass');
    expect(store.getComponent('drift').attributes.filter.value).toMatchObject({ value: name });
    expect(store.getComponent(name).attributes.frequency.value).toBe(1800);
  });
});

describe('10: a steps modulator can hold each value for bars', () => {
  it('reads rate 2 inside its slider\'s range', () => {
    const { result, store } = parse(['steps ratio', '  values 0 700', '  rate 2']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const schema = SchemaUtils.getAttributeSchema('steps', 'rate');
    const rate = store.getComponent('ratio').attributes.rate.value;
    expect(rate).toBe(2);
    expect(rate).toBeGreaterThanOrEqual(schema.min);
    expect(rate).toBeLessThanOrEqual(schema.max);
  });
});
