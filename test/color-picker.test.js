import { describe, it, expect } from 'vitest';
import {
  oklchToRgb, rgbToOklch, hexToRgb, rgbToHex, normalizeHex, oklchHex,
  inGamut, maxChroma, toGamut, contrastRatio, tintsAndShades, colourWord, FAINT_RATIO,
} from '../src/ui/color-picker.js';

describe('the any-colour picker works in OKLCH', () => {
  it('sRGB round-trips through OKLCH', () => {
    for (const hex of ['#000000', '#ffffff', '#ff0000', '#00ff00', '#0000ff', '#3e9bdb', '#f2b22e', '#808080', '#123456']) {
      const { l, c, h } = rgbToOklch(hexToRgb(hex));
      expect(rgbToHex(oklchToRgb(l, c, h))).toBe(hex);
    }
  });

  it('knows the reference values (white is L 1, pure red is about L 0.628 C 0.258 H 29)', () => {
    const w = rgbToOklch([1, 1, 1]);
    expect(w.l).toBeCloseTo(1, 3);
    expect(w.c).toBeLessThan(1e-3);
    const red = rgbToOklch([1, 0, 0]);
    expect(red.l).toBeCloseTo(0.628, 2);
    expect(red.c).toBeCloseTo(0.258, 2);
    expect(red.h).toBeCloseTo(29.2, 0);
  });

  it('brings a colour a screen cannot show back in by lowering chroma, keeping L and H', () => {
    expect(inGamut(oklchToRgb(0.5, 0.37, 150))).toBe(false);
    const g = toGamut(0.5, 0.37, 150);
    expect(g.l).toBe(0.5);
    expect(g.h).toBe(150);
    expect(g.c).toBeLessThan(0.37);
    expect(inGamut(oklchToRgb(g.l, g.c, g.h))).toBe(true);
    expect(g.c).toBeCloseTo(maxChroma(0.5, 150), 6);
    // a colour already inside is left alone
    expect(toGamut(0.6, 0.05, 200)).toEqual({ l: 0.6, c: 0.05, h: 200 });
    // and every hex it writes is a real one
    expect(oklchHex(0.5, 0.37, 150)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('black and white carry no chroma', () => {
    expect(maxChroma(0, 100)).toBe(0);
    expect(maxChroma(1, 100)).toBe(0);
  });

  it('lighter and darker keep the hue and step the lightness', () => {
    const base = rgbToOklch(hexToRgb('#3e9bdb'));
    const row = tintsAndShades(base);
    expect(row).toHaveLength(9);
    expect(row[4]).toBe('#3e9bdb');
    const ls = row.map(h => rgbToOklch(hexToRgb(h)).l);
    for (let i = 1; i < ls.length; i++) expect(ls[i]).toBeLessThan(ls[i - 1]);
    for (const h of row) {
      const c = rgbToOklch(hexToRgb(h));
      if (c.c > 0.03) expect(Math.abs(c.h - base.h)).toBeLessThan(6);
    }
  });

  it('measures contrast as WCAG does, and calls yellow on the day paper faint', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#ffff00', '#f5f3ee')).toBeLessThan(FAINT_RATIO);
    expect(contrastRatio('#0000ff', '#f5f3ee')).toBeGreaterThan(FAINT_RATIO);
    expect(contrastRatio('#0000ff', '#161513')).toBeLessThan(FAINT_RATIO);
  });

  it('writes a palette name when the colour is one, otherwise the hex', () => {
    const palette = { blue: '#0000FF', yellow: ' #FFFF00' };
    expect(colourWord('#0000ff', palette)).toBe('blue');
    expect(colourWord('#ff0', palette)).toBe('yellow');
    expect(colourWord('#0000fe', palette)).toBe('#0000fe');
    expect(colourWord('#ABCDEF', {})).toBe('#abcdef');
  });

  it('reads short and long hex, and nothing else', () => {
    expect(normalizeHex('#abc')).toBe('#aabbcc');
    expect(normalizeHex('ABCDEF')).toBe('#abcdef');
    expect(normalizeHex('teal')).toBe(null);
    expect(hexToRgb('#12345')).toBe(null);
  });
});
