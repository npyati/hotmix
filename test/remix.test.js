import { describe, it, expect } from 'vitest';
import { sectionsOf, piecesFor, takeSection, withFromLine, sourceNameFromFile } from '../src/remix.js';
import { formatDocument } from '../src/editor/format.js';
import { Parser } from '../src/dsl/parser.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { SEED_DOCUMENT } from '../src/seed-document.js';

const SOURCE = [
  '# Dusk pad',
  '',
  'variable depth = 20 [0, 60]',
  '',
  'oscillator pad',
  '  wave sawtooth',
  '  pitch 0',
  '    modulation vibrato * 0.5',
  '  filter tone',
  '',
  'lfo vibrato',
  '  rate 5',
  '  depth depth',
  '',
  'lowpass tone',
  '  frequency 1800',
  '',
  'reverb room',
  '  mix 30',
  '',
  'master',
  '  volume 70',
  '  effect room',
  '',
  'key 1',
  '  chord minor7',
  '',
].join('\n');

const MINE = [
  'oscillator lead',
  '  wave square',
  '',
  'lfo vibrato',
  '  rate 2',
  '',
  'master',
  '  volume 80',
  '',
].join('\n');

const source = { name: 'dusk pad', text: SOURCE };

initializeChordValues();
function parses(text) {
  const parser = new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, new InstanceStore());
  return parser.parse(text).errors.map(e => e.message);
}

describe('remix: the sections of a source', () => {
  it('(the parse check sees a broken document)', () => {
    expect(parses('oscillator a\n  pitch 0\n    modulation nowhere\n').length).toBeGreaterThan(0);
  });

  it('lists every section by its header, a variable by its name', () => {
    expect(sectionsOf(SOURCE).map(s => s.label)).toEqual([
      'variable depth', 'oscillator pad', 'lfo vibrato', 'lowpass tone', 'reverb room', 'master', 'key 1',
    ]);
  });

  it('takes what a section names, and what that names in turn', () => {
    expect(piecesFor(SOURCE, 'oscillator pad').map(s => s.key))
      .toEqual(['oscillator pad', 'variable depth', 'lfo vibrato', 'lowpass tone']);
    expect(piecesFor(SOURCE, 'master').map(s => s.key)).toEqual(['master', 'reverb room']);
    expect(piecesFor(SOURCE, 'key 1').map(s => s.key)).toEqual(['key 1']);
    expect(piecesFor(SOURCE, 'nothing')).toEqual([]);
  });
});

describe('remix: taking a section', () => {
  it('brings its components, renames a clashing name in what it takes, and says where it came from', () => {
    const out = takeSection(MINE, source, 'oscillator pad', { head: MINE.length });
    expect(out.renamed).toEqual([['vibrato', 'vibrato_2']]);
    expect(out.text.split('\n')[0]).toBe('# from dusk pad');
    expect(out.text).toContain('    modulation vibrato_2 * 0.5');
    expect(out.text).toContain('lfo vibrato_2\n  rate 5\n  depth depth');
    expect(out.text).toContain('lfo vibrato\n  rate 2'); // mine is untouched
    expect(out.text).toContain('lowpass tone');
    expect(out.text).toContain('variable depth = 20 [0, 60]');
    expect(parses(out.text)).toEqual([]);
    // the caret at the end of the taken header
    expect(out.text.slice(0, out.caret).endsWith('oscillator pad')).toBe(true);
  });

  it('shares a component the document already has word for word', () => {
    const mine = `${MINE}\nlowpass tone\n  frequency 1800\n`;
    const out = takeSection(mine, source, 'oscillator pad', { head: 0 });
    expect(out.shared).toEqual(['lowpass tone']);
    expect(out.text.match(/^lowpass tone$/gm)).toHaveLength(1);
    expect(parses(out.text)).toEqual([]);
  });

  it('replaces a section there can be only one of', () => {
    const out = takeSection(MINE, source, 'master', { head: 0 });
    expect(out.replaced).toEqual(['master']);
    expect(out.text.match(/^master$/gm)).toHaveLength(1);
    expect(out.text).toContain('master\n  volume 70\n  effect room');
    expect(out.text).not.toContain('volume 80');
    expect(out.text).toContain('reverb room');
    expect(parses(out.text)).toEqual([]);
  });

  it('drops in front of a gap line when dragged', () => {
    const out = takeSection(MINE, source, 'key 1', { at: 3 });
    const lines = out.text.split('\n');
    const at = lines.indexOf('key 1');
    expect(lines[at + 2]).toBe('');
    expect(lines[at + 3]).toBe('lfo vibrato');
  });

  it('writes the from line once, however often it takes from the same source', () => {
    const once = takeSection(MINE, source, 'key 1', { head: 0 }).text;
    const twice = takeSection(once, source, 'reverb room', { head: once.length }).text;
    expect(twice.match(/^# from dusk pad$/gm)).toHaveLength(1);
    const other = takeSection(twice, { name: 'night', text: 'pan wide\n  position 20\n' }, 'pan wide', { head: 0 }).text;
    expect(other.split('\n').slice(0, 2)).toEqual(['# from dusk pad', '# from night']);
  });

  it('keeps a header-first document from adopting the from line as its own comment', () => {
    expect(withFromLine('oscillator a\n  wave sine\n', 'x').text).toBe('# from x\n\noscillator a\n  wave sine\n');
    expect(withFromLine(SEED_DOCUMENT, 'x').text.startsWith('# from x\n# Play notes')).toBe(true);
  });

  it('keeps the from line through Format', () => {
    const out = takeSection(MINE, source, 'oscillator pad', { head: MINE.length }).text;
    expect(formatDocument(out).split('\n')[0]).toBe('# from dusk pad');
  });

  it('leaves one blank line before what it takes, even under a comment', () => {
    const out = takeSection(SEED_DOCUMENT, source, 'key 1', { head: 0 });
    expect(out.text).not.toMatch(/\n\n\n/);
    expect(out.text.slice(0, out.caret).endsWith('key 1')).toBe(true);
  });

  it('names a file source without its extension', () => {
    expect(sourceNameFromFile('dusk pad.mix')).toBe('dusk pad');
  });
});
