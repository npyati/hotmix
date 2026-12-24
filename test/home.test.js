// The homepage (home/site/index.html) links to the four places it promises,
// and every local file it names exists
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const site = resolve(import.meta.dirname, '..', 'home', 'site');
const html = readFileSync(resolve(site, 'index.html'), 'utf8');
const css = readFileSync(resolve(site, 'site.css'), 'utf8');

describe('homepage', () => {
  it('links to the instrument, the docs and the source', () => {
    expect(html).toContain('href="https://play.hotmix.studio/"');
    expect(html).toContain('href="https://play.hotmix.studio/docs/"');
    expect(html).toContain('href="https://github.com/npyati/clarity"');
  });

  it('links the community to the catalogue of starters', () => {
    expect(html).toMatch(/<a class="section" href="\/i\/">[\s\S]*?The community[\s\S]*?hotmix\.studio\/i</);
  });

  it('carries the tagline', () => {
    expect(html).toContain('A synth you write.');
  });

  it('makes the brightness line a working slider', () => {
    expect(html).toMatch(/<span class="part slide" role="slider" tabindex="0"[^>]*aria-valuemin="300" aria-valuemax="9000" aria-valuenow="3200"/);
    expect(html).toContain('<script src="/line.js" defer></script>');
    const js = readFileSync(resolve(site, 'line.js'), 'utf8');
    expect(js).toContain('pointerdown');
    expect(js).toContain('ArrowRight');
  });

  it('names only files that exist', () => {
    const local = [...html.matchAll(/(?:href|src)="(\/[^"]+)"/g), ...css.matchAll(/url\('(\/[^']+)'\)/g)]
      .map((m) => m[1]);
    expect(local.length).toBeGreaterThan(3);
    for (const path of local) expect(existsSync(resolve(site, '.' + path)), path).toBe(true);
  });
});
