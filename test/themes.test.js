import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { findTheme, initTheme, currentTheme, contrast, RULED_TOKENS, NIGHT_TOKENS } from '../src/ui/themes.js';

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const ruledCss = readFileSync(new URL('../ruled.css', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function memoryStorage() {
  const map = new Map();
  return { getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}

describe('one look: ruled (CL-80)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.stubGlobal('document', {
      documentElement: { dataset: {}, style: { setProperty() {} } },
      querySelector: () => null,
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is the only theme there is', () => {
    expect(findTheme('ruled')?.ruled).toBe(true);
    for (const id of ['spray', 'riso-blue-pink', 'riso-night', 'dark', 'light']) expect(findTheme(id)).toBe(null);
  });

  it('a look saved before it was retired falls back to ruled, and is forgotten', () => {
    localStorage.setItem('hotmix.theme', 'riso-night');
    initTheme();
    expect(currentTheme().id).toBe('ruled');
    expect(document.documentElement.dataset.theme).toBe('ruled');
    expect(localStorage.getItem('hotmix.theme')).toBe(null);
  });

  it('keeps no styles for the old looks, and none of their fonts', () => {
    expect(css + ruledCss).not.toMatch(/data-theme="(riso|dark|light)"|data-egg|not\(\[data-theme="ruled"\]\)/);
    expect(css + ruledCss).not.toMatch(/Archivo|Fredoka|Pixelify|Silkscreen/);
    // the one-bit easter egg's two pixel fonts (Dec 24) live in src/ui/classic.css,
    // loaded only when the egg is on
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['@fontsource/inter', '@fontsource/jetbrains-mono', '@fontsource/pixelify-sans', '@fontsource/silkscreen']);
  });

  it('text reads on the paper, by day and by night', () => {
    for (const tk of [RULED_TOKENS, { ...RULED_TOKENS, ...NIGHT_TOKENS }]) {
      expect(contrast(tk['--text'], tk['--paper'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tk['--text-body'], tk['--paper'])).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('no misregistration (CL-86)', () => {
  it('no offset colour copies behind numbers or labels', () => {
    expect(RULED_TOKENS).not.toHaveProperty('--split');
    expect(css + ruledCss).not.toMatch(/--split|text-shadow/);
  });
});
