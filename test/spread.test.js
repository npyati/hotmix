/**
 * Spread (src/ui/spread.js): the document's top-level blocks in columns by type.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { spreadColumns, spreadColumnOf } from '../src/ui/spread.js';
import { SEED_DOCUMENT } from '../src/seed-document.js';
import { PRESETS } from '../src/presets.js';
const TOUR = PRESETS.find(p => p.name === 'Full tour').doc;

describe('spread', () => {
  it('sorts each kind into its column', () => {
    expect(['variable', 'oscillator', 'sample', 'instrument', 'lfo', 'envelope', 'noise'].map(spreadColumnOf))
      .toEqual(['variables', 'sound', 'sound', 'sound', 'motion', 'motion', 'motion']);
    expect(['lowpass', 'highpass', 'bandpass', 'notch'].map(spreadColumnOf)).toEqual(Array(4).fill('filters'));
    expect(['delay', 'reverb', 'distortion', 'pan', 'compressor'].map(spreadColumnOf)).toEqual(Array(5).fill('effects'));
    expect(['master', 'play', 'bass', 'key', 'note', 'pad', 'cc', 'loop', 'song', 'whatever'].map(spreadColumnOf))
      .toEqual(Array(10).fill('sections'));
  });

  it('keeps blocks as written, comments included, and leaves out empty columns', () => {
    const doc = [
      '# a lone comment, not above anything',
      '',
      'variable depth = 20 [0, 60]',
      '',
      '# the lead',
      'oscillator lead',
      '  wave saw   # bright',
      '',
      '  volume 40',
      '',
      'master',
      '  volume 80',
      '',
    ].join('\n');
    const columns = spreadColumns(doc);
    expect(columns.map(c => c.id)).toEqual(['variables', 'sound', 'sections']);
    expect(columns[1].blocks).toEqual([{ header: 5, text: '# the lead\noscillator lead\n  wave saw   # bright\n\n  volume 40' }]);
    expect(columns[2].blocks[0]).toEqual({ header: 10, text: 'master\n  volume 80' });
  });

  it('shows the whole Full tour, every line in some block', () => {
    const columns = spreadColumns(TOUR);
    expect(columns.map(c => c.id)).toEqual(['variables', 'sound', 'motion', 'filters', 'effects', 'sections']);
    const shown = columns.flatMap(c => c.blocks.map(b => b.text)).join('\n');
    for (const line of TOUR.split('\n')) {
      if (line.trim() && !line.startsWith('#')) expect(shown).toContain(line);
    }
    const lines = TOUR.split('\n');
    for (const block of columns.flatMap(c => c.blocks)) expect(block.text).toContain(lines[block.header]);
  });

  it('shows the short seed: its filter and effects sit inside their blocks', () => {
    const columns = spreadColumns(SEED_DOCUMENT);
    expect(columns.map(c => c.id)).toEqual(['variables', 'sound', 'sections']);
  });

  it('is empty for an empty document', () => {
    expect(spreadColumns('')).toEqual([]);
  });

  it('has a link in the header, and the file buttons beside it', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    for (const action of ['spread', 'open', 'save']) expect(html).toContain(`data-action="${action}"`);
  });
});
