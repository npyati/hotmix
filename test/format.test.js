import { describe, it, expect } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { SEED_DOCUMENT } from '../src/seed-document.js';
import { PRESETS } from '../src/presets.js';
import { formatDocument } from '../src/editor/format.js';

initializeChordValues();

// What the parser makes of a document, without line numbers
function instrumentOf(text) {
  const store = new InstanceStore();
  const parser = new Parser(
    { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils },
    store
  );
  const result = parser.parse(text);
  const strip = (key, value) => (/^(line|lineNumber|sourceLine|from|to)$/.test(key) ? undefined : value);
  return {
    errors: result.errors.length,
    store: JSON.parse(JSON.stringify({ c: store.components, v: store.variables }, strip)),
  };
}

// Same document, badly typed: tabs, four-space and three-space indents,
// extra spaces, stray blank lines
function mess(text) {
  return text.split('\n').map((line, i) => {
    const m = /^( *)(.*)$/.exec(line);
    const depth = m[1].length / 2;
    const indent = ['\t', '    ', '   '][i % 3].repeat(depth);
    const body = m[2].replace(/ /g, i % 2 ? '   ' : ' ');
    return indent + body + (i % 4 === 0 ? '  ' : '') + (i % 5 === 0 ? '\n\n' : '');
  }).join('\n');
}

const docs = [['seed document', SEED_DOCUMENT], ...PRESETS.map(p => [p.name, p.doc])];

describe('Format Document', () => {
  for (const [name, doc] of docs) {
    it(`keeps "${name}" the same instrument`, () => {
      expect(instrumentOf(formatDocument(doc))).toEqual(instrumentOf(doc));
    });

    it(`recovers "${name}" from messy typing`, () => {
      const messy = mess(doc);
      const formatted = formatDocument(messy);
      expect(instrumentOf(formatted)).toEqual(instrumentOf(doc));
      const code = formatted.split('\n').filter(l => !l.trim().startsWith('#')).join('\n');
      expect(code).not.toMatch(/\t| +$|\S {2,}/m);
      expect(formatted).not.toMatch(/\n\n\n/);
    });

    it(`is stable on "${name}"`, () => {
      const once = formatDocument(mess(doc));
      expect(formatDocument(once)).toBe(once);
    });
  }

  it('indents by nesting at two spaces a level', () => {
    expect(formatDocument('oscillator a\n\t\tpitch 0\n\t\t\t\tmodulation v\n')).toBe(
      'oscillator a\n  pitch 0\n    modulation v\n');
  });

  it('separates different kinds of section and keeps same-kind groups tight', () => {
    const out = formatDocument('variable a = 1\nvariable b = 2\noscillator x\n  volume 1\npad 1\n  chord major\npad 2\n  chord minor\n');
    expect(out).toBe('variable a = 1\nvariable b = 2\n\noscillator x\n  volume 1\n\npad 1\n  chord major\npad 2\n  chord minor\n');
  });

  it('keeps comments with the section below them', () => {
    const out = formatDocument('oscillator x\n  volume 1\n# the filter\nlowpass f\n  frequency 900\n');
    expect(out).toBe('oscillator x\n  volume 1\n\n# the filter\nlowpass f\n  frequency 900\n');
  });

  it('indents attribute lines typed at the left edge under their section', () => {
    expect(formatDocument('pad 1\n  chord major\npad 2\nchord minor\n')).toBe(
      'pad 1\n  chord major\npad 2\n  chord minor\n');
    expect(formatDocument('oscillator a\nwave sine\npitch 0\nmodulation vib\nlfo vib\nrate 5\n')).toBe(
      'oscillator a\n  wave sine\n  pitch 0\n    modulation vib\n\nlfo vib\n  rate 5\n');
  });

  it('turns an unindented attribute into the instrument it was meant to be', () => {
    const fixed = formatDocument('pad 2\nchord minor\n');
    expect(instrumentOf(fixed)).toEqual(instrumentOf('pad 2\n  chord minor\n'));
  });
  // CL-82: the device starters, typed messily, came back wrong
  describe('ragged short form', () => {
    it("reads a delay's mix under master as the delay's setting, not a mix", () => {
      expect(formatDocument('oscillator a\nmaster\n\tdelay 1/8\n    \t feedback 30\n\t\tmix 18\n')).toBe(
        'oscillator a\n\nmaster\n  delay 1/8\n    feedback 30\n    mix 18\n');
    });

    it("puts a setting only the oscillator takes back under it, after its short-form filter", () => {
      expect(formatDocument('oscillator a\n\tlowpass 800\n        resonance 4\n    send hall 30\n\nreverb hall\n')).toBe(
        'oscillator a\n  lowpass 800\n    resonance 4\n  send hall 30\n\nreverb hall\n');
    });

    it("keeps a filter typed under an instrument's oscillator as that oscillator's own", () => {
      expect(formatDocument('instrument hat\n\toscillator\n        wave noise\n\t\thighpass 6000\n   oscillator\n')).toBe(
        'instrument hat\n  oscillator\n    wave noise\n    highpass 6000\n  oscillator\n');
    });

    it("puts a track's pattern line with the track", () => {
      expect(formatDocument('pattern a\n  1 c2\nloop g\n\ttrack b\n    volume 60\n\t\t\tpattern a\n')).toBe(
        'pattern a\n  1 c2\n\nloop g\n  track b\n    volume 60\n    pattern a\n');
    });
  });
});
