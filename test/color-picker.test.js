import { describe, it, expect } from 'vitest';
import {
  rgbToHex, hexToRGB, normalizeHex, getBrightness, rgbToHsl, hslToRgb, getScaleColors,
  brightnessHold, setBrightness, syncHslFromRgb, contrastRatio, colourWord, FAINT_RATIO,
} from '../src/ui/color-picker.js';

describe('the any-colour picker is Swatch\'s (R, G, B and Lt, or H, S, L)', () => {
  it('reads and writes hex as Swatch does', () => {
    expect(rgbToHex(62, 155, 219)).toBe('#3e9bdb');
    expect(hexToRGB('#3e9bdb')).toEqual([62, 155, 219]);
    expect(normalizeHex('ABC')).toBe('#aabbcc');
    expect(normalizeHex('teal')).toBe(null);
    expect(rgbToHex(300, -4, 12.6)).toBe('#ff000d');
  });

  it('Lt is anchored on the colour: down heads to black, up heads to white', () => {
    const rgb = [62, 155, 219];
    const hold = brightnessHold(rgb);
    expect(hold[3]).toBeCloseTo(getBrightness(...rgb) / 2.55, 6);
    // at the anchor, the colour itself
    expect(setBrightness(hold, hold[3])).toEqual(rgb);
    // the ends are black and white
    expect(setBrightness(hold, 0)).toEqual([0, 0, 0]);
    expect(setBrightness(hold, 100)).toEqual([255, 255, 255]);
    // half way down keeps the hue, at half the channels
    expect(setBrightness(hold, hold[3] / 2)).toEqual([31, 78, 110]);
    // half way up mixes toward white
    const up = setBrightness(hold, (hold[3] + 100) / 2);
    expect(up[0]).toBeGreaterThan(62);
    expect(up[2]).toBeGreaterThan(219);
  });

  it('HSL round-trips, and the hue is held through grey, black and white', () => {
    expect(hslToRgb(...rgbToHsl(62, 155, 219))).toEqual([62, 155, 219]);
    let hsl = [204, 70, 55];
    hsl = syncHslFromRgb(hsl, [0, 0, 0]);
    expect(hsl[0]).toBe(204);
    expect(hsl[1]).toBe(70);
    expect(hsl[2]).toBe(0);
    hsl = syncHslFromRgb(hsl, [128, 128, 128]);
    expect(hsl[0]).toBe(204);
    expect(hsl[1]).toBe(0);
  });

  it('tints and shades: four toward white, the colour, four toward black', () => {
    const row = getScaleColors([62, 155, 219]);
    expect(row).toHaveLength(9);
    expect(row[4]).toBe('#3e9bdb');
    expect(row[0]).toBe(rgbToHex(...[62, 155, 219].map(v => Math.round(v + (255 - v) * 0.8))));
    expect(row[8]).toBe(rgbToHex(...[62, 155, 219].map(v => Math.round(v * 0.2))));
  });

  it('measures contrast as WCAG does, and calls yellow on the day paper faint', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([255, 255, 0], hexToRGB('#faf9f6'))).toBeLessThan(FAINT_RATIO);
    expect(contrastRatio([0, 0, 255], hexToRGB('#faf9f6'))).toBeGreaterThan(FAINT_RATIO);
  });

  it('writes a palette name when the colour is one, otherwise the hex', () => {
    const palette = { blue: '#0000FF', yellow: ' #FFFF00' };
    expect(colourWord('#0000ff', palette)).toBe('blue');
    expect(colourWord('#ff0', palette)).toBe('yellow');
    expect(colourWord('#0000fe', palette)).toBe('#0000fe');
  });
});
