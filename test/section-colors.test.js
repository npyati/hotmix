import { readFileSync } from 'node:fs';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { sectionColors, nextColor, PALETTE } from '../src/ui/section-colors.js';

initializeChordValues();

let store;
let parser;
beforeEach(() => {
  store = new InstanceStore();
  parser = new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, store);
});
const colorsOf = (lines) => {
  const result = parser.parse(lines.join('\n'));
  return { result, colors: sectionColors(store, result.sourceMap) };
};

describe('Section colours', () => {
  it('parses a color line on components and sections without warnings', () => {
    const { result, colors } = colorsOf([
      'oscillator lead', '  color pink',
      'key q', '  chord minor', '  color #123456',
    ]);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(colors.get('component:lead')).toMatchObject({ name: 'pink', css: 'var(--spray-pink)', explicit: true });
    expect(colors.get('trigger:key_q')).toMatchObject({ css: '#123456', explicit: true });
  });

  it('colours the rest automatically, avoiding colours already taken', () => {
    const { colors } = colorsOf([
      'oscillator a', '  color yellow',
      'oscillator b',
      'lfo c',
      'pad 1', '  chord major',
    ]);
    const names = ['component:b', 'component:c', 'trigger:pad_1'].map(k => colors.get(k).name);
    expect(names).not.toContain('yellow');
    expect(new Set(names).size).toBe(3);
    expect(names.every(n => PALETTE.includes(n))).toBe(true);
  });

  it('offers the least used colour for a new section', () => {
    const { colors } = colorsOf(['oscillator a', '  color yellow', 'oscillator b', '  color blue']);
    expect(['yellow', 'blue']).not.toContain(nextColor(colors));
  });
});

describe("Ruled's palette", () => {
  it('gives each colour name a colour that looks like its name', () => {
    const css = readFileSync(new URL('../ruled.css', import.meta.url), 'utf8');
    const hue = (hex) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b); const d = max - Math.min(r, g, b);
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    const ranges = { red: [0, 14], orange: [15, 44], yellow: [45, 69], green: [80, 160], blue: [200, 250], pink: [290, 345] };
    for (const name of PALETTE) {
      const h = hue(css.match(new RegExp(`--spray-${name}: (#[0-9A-Fa-f]{6})`))[1]);
      expect(h, name).toBeGreaterThanOrEqual(ranges[name][0]);
      expect(h, name).toBeLessThanOrEqual(ranges[name][1]);
    }
  });
});
