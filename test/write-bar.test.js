/**
 * The phone's write bar (src/ui/write-bar.js): what it offers at the cursor
 * and how its indent keys change a line.
 */
import { describe, it, expect } from 'vitest';
import { barItems, indentChange } from '../src/ui/write-bar.js';

const DOC = 'oscillator lead\n  wave sawtooth\n  volume 50\n\nmaster\n';

describe('The write bar', () => {
  it('offers the kinds of section and component outside every block', () => {
    const labels = barItems(DOC, DOC.length).map(i => i.label);
    expect(labels).toEqual(expect.arrayContaining(['master', 'oscillator', 'lfo', 'lowpass', 'delay', 'variable']));
  });

  it('offers a setting\'s values after its name', () => {
    const at = DOC.indexOf('wave ') + 5;
    const labels = barItems(DOC, at).map(i => i.label);
    expect(labels).toEqual(expect.arrayContaining(['sine', 'square', 'triangle']));
  });

  it('offers settings not yet written inside a block', () => {
    const at = DOC.indexOf('oscillator lead') + 'oscillator lead'.length;
    const labels = barItems(DOC, at).map(i => i.label);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels).not.toContain('oscillator');
  });

  it('indents by two spaces and outdents by up to two', () => {
    expect(indentChange('wave sine', 10, +1)).toEqual({ from: 10, insert: '  ' });
    expect(indentChange('    wave sine', 10, -1)).toEqual({ from: 10, to: 12, insert: '' });
    expect(indentChange(' wave', 10, -1)).toEqual({ from: 10, to: 11, insert: '' });
    expect(indentChange('wave', 10, -1)).toBe(null);
  });
});
