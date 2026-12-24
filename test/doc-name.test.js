/**
 * The name line (Nick, Dec 24: "no metadata, nothing stored outside of
 * file text. Everything travels in content of file.")
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { readName, writeName, nameChange, findNameLine, cleanName } from '../src/doc-name.js';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { PRESETS } from '../src/presets.js';
import { fileNameFor } from '../src/instrument-file.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const parse = (text) => new Parser(SCHEMAS, new InstanceStore()).parse(text);

describe('reading the name', () => {
  it('reads the first name line at the margin', () => {
    expect(readName('name my bells\noscillator a')).toBe('my bells');
    expect(readName('# HOT MIX release 3\nname pad # a comment\nmaster')).toBe('pad');
    expect(readName('oscillator a\n  wave sine')).toBe(null);
    expect(readName('name\noscillator a')).toBe(null);
    expect(readName('oscillator a\n  name x')).toBe(null); // indented: not the instrument's
    expect(readName('named things\nnamex')).toBe(null);
  });
});

describe('writing the name', () => {
  it('rewrites the line where it is', () => {
    expect(writeName('oscillator a\nname old\nmaster', 'new')).toBe('oscillator a\nname new\nmaster');
  });
  it('writes it at the top, under a release stamp', () => {
    expect(writeName('oscillator a', 'bells')).toBe('name bells\noscillator a');
    expect(writeName('# HOT MIX release 2\noscillator a', 'bells')).toBe('# HOT MIX release 2\nname bells\noscillator a');
    expect(writeName('', 'bells')).toBe('name bells\n');
  });
  it('takes the line away for an empty name, and keeps names to one line', () => {
    expect(writeName('name old\noscillator a', '')).toBe('oscillator a');
    expect(writeName('oscillator a', '  ')).toBe('oscillator a');
    expect(cleanName('two\nlines # and a comment')).toBe('two lines');
  });
  it('gives the editor one small change', () => {
    expect(nameChange('name old\nmaster', 'new')).toEqual({ from: 5, to: 8, insert: 'new' });
    expect(nameChange('master', 'pad')).toEqual({ from: 0, to: 0, insert: 'name pad\n' });
    expect(nameChange('name pad\nmaster', 'pad')).toBe(null);
    const text = 'oscillator a\nname x\nmaster';
    const c = nameChange(text, 'longer name');
    expect(text.slice(0, c.from) + c.insert + text.slice(c.to)).toBe(writeName(text, 'longer name'));
  });
  it('names the file after it', () => {
    expect(fileNameFor(readName('name dusk pad\nmaster'))).toBe('dusk pad.hot');
    expect(findNameLine('master\nname x')).toEqual({ index: 1, name: 'x' });
  });
});

describe('the parser', () => {
  it('takes a name line without a word of complaint and reports the name', () => {
    const result = parse('name my bells\noscillator a\n  wave sine');
    expect(result.errors).toEqual([]);
    expect(result.name).toBe('my bells');
    expect(parse('oscillator a').name).toBe(null);
  });
  it('asks for one name line, and for the name after the word', () => {
    expect(parse('name a\nname b\noscillator x').errors[0].message).toMatch(/already named on line 1/);
    expect(parse('name\noscillator x').errors[0].message).toMatch(/name my bells/);
  });
});

describe('starters', () => {
  it('each carries its name as its name line', () => {
    for (const preset of PRESETS) {
      expect(readName(preset.doc), preset.name).toBe(preset.name);
      expect(parse(preset.doc).name).toBe(preset.name);
    }
  });
});

describe('the Worker', () => {
  it("keeps the same name rules as the app (its copy is generated)", () => {
    const copy = readFileSync(new URL('../home/worker/doc-name.js', import.meta.url), 'utf8');
    expect(copy).toContain(readFileSync(new URL('../src/doc-name.js', import.meta.url), 'utf8'));
  });
});
