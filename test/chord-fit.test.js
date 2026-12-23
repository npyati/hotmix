import { describe, it, expect } from 'vitest';
import { chordHTML, fitChordSize } from '../src/ui/readout.js';

describe('the playing chord fits its cell (CL-77)', () => {
  it('shows each of several chords as root and quality', () => {
    const html = chordHTML('e major, d# major');
    expect(html.match(/chord-root/g)).toHaveLength(2);
    expect(html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')).toMatch(/E ?maj ?\+ ?D# ?maj/);
    expect(html).not.toContain('data-t=');
    expect(html).toContain('chord-sep');
  });
  it('keeps one chord as before', () => {
    expect(chordHTML('c minor').replace(/<[^>]+>/g, '')).toMatch(/C ?min/);
  });
  it('keeps full size when it fits, shrinks in proportion, stops at the floor', () => {
    expect(fitChordSize(300, 400, 88, 40)).toBe(88);
    expect(fitChordSize(800, 400, 88, 40)).toBe(44);
    expect(fitChordSize(2000, 400, 88, 40)).toBe(40);
    expect(fitChordSize(0, 400, 88, 40)).toBe(88);
  });
});
