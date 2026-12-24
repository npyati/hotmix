// The catalogue at hotmix.studio/i (home/build-catalogue.mjs): a page per
// starter, links that resolve, Play links that open the exact starter text,
// and committed output that matches a fresh build
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { PRESETS } from '../src/presets.js';
import { decodeShare, sharePayload } from '../src/share.js';
import { buildCatalogue, buildWorkerFiles, starters, slugify, describe as describeStarter, controllers, CATALOGUE_DIR, WORKER_DIR } from '../home/build-catalogue.mjs';
import { withFrom } from '../home/worker/ids.js';

// Addresses the community Worker answers (home/worker/index.js), not files
const WORKER_ROUTES = new Set(['/publish']);

const site = resolve(import.meta.dirname, '..', 'home', 'site');
const read = (path) => readFileSync(resolve(CATALOGUE_DIR, path), 'utf8');
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function filesUnder(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [relative(CATALOGUE_DIR, path)];
  });
}

// The compressed payload may differ between zlib builds; Play links are
// checked by decoding instead
const withoutPayloads = (html) => html.replace(/#doc=[^"]*/g, '#doc=…');

describe('catalogue', () => {
  it('has a page for every starter', async () => {
    const list = await starters();
    expect(list).toHaveLength(PRESETS.length);
    for (const s of list) {
      const page = read(`${s.slug}/index.html`);
      expect(page).toContain(`>${s.name.replace(/&/g, '&amp;')}<`);
      expect(read('index.html')).toContain(`href="/i/${s.slug}/"`);
    }
  });

  it('makes lowercase hyphenated slugs', () => {
    expect(slugify('First Light · Full Song')).toBe('first-light-full-song');
    expect(slugify('Chord Box')).toBe('chord-box');
  });

  it('describes a starter by its first comment line, and names its controller', () => {
    expect(describeStarter({ doc: '# Hold a pad. Then play.\n\noscillator a\n' })).toBe('Hold a pad.');
    expect(describeStarter({ doc: 'oscillator a\n', description: 'Fallback.' })).toBe('Fallback.');
    expect(controllers('device pads = launchpad\ndevice fm = fm-1\n')).toEqual(['launchpad', 'fm-1']);
  });

  it('escapes the text', async () => {
    const files = await buildCatalogue([{ name: 'A <b> & "c"', doc: '# x <y> & z\nnote c4\n' }]);
    const page = files.get('a-b-c/index.html');
    expect(page).toContain('A &lt;b&gt; &amp; &quot;c&quot;');
    expect(page).toContain('# x &lt;y&gt; &amp; z');
    expect(page).not.toContain('<b>');
  });

  it('names only local files that exist', () => {
    const pages = ['index.html', ...filesUnder(CATALOGUE_DIR).map((f) => join('i', f))];
    const links = new Set();
    for (const page of pages) {
      const html = readFileSync(resolve(site, page), 'utf8');
      for (const m of html.matchAll(/(?:href|src)="(\/[^"#?]*)"/g)) links.add(m[1]);
    }
    expect(links.has('/i/')).toBe(true);
    for (const link of links) {
      if (WORKER_ROUTES.has(link)) continue;
      const path = resolve(site, '.' + link);
      const file = link.endsWith('/') ? join(path, 'index.html') : path;
      expect(existsSync(file), link).toBe(true);
    }
  });

  it('opens the exact starter text from every Play link', async () => {
    const list = await starters();
    for (const s of list) {
      const page = read(`${s.slug}/index.html`);
      const href = /<a class="play" href="([^"]+)"/.exec(page)[1];
      const url = unescape(href);
      expect(url.startsWith('https://play.hotmix.studio/#doc=')).toBe(true);
      expect(await decodeShare(sharePayload(new URL(url).hash))).toBe(s.doc);
      // The text is split into foldable line spans; without the tags it is exact
      const pre = /<pre id="text"[^>]*>([\s\S]*?)<\/pre>/.exec(page)[1];
      expect(unescape(pre.replace(/<[^>]*>/g, ''))).toBe(s.doc);
    }
  });

  it('copies a starter with a # from line naming it', async () => {
    for (const s of await starters()) {
      const href = /<a class="copy" href="([^"]+)"/.exec(read(`${s.slug}/index.html`))[1];
      expect(await decodeShare(sharePayload(new URL(unescape(href)).hash))).toBe(withFrom(s.doc, s.slug));
    }
  });

  it("keeps the Worker's copies of the starters and share.js up to date", async () => {
    for (const [name, content] of await buildWorkerFiles()) {
      expect(readFileSync(resolve(WORKER_DIR, name), 'utf8'), name).toBe(content);
    }
  });

  it('is up to date (run npm run build:catalogue)', async () => {
    const files = await buildCatalogue();
    expect(filesUnder(CATALOGUE_DIR).sort()).toEqual([...files.keys()].sort());
    for (const [path, content] of files) {
      expect(withoutPayloads(read(path)), path).toBe(withoutPayloads(content));
    }
  });
});
