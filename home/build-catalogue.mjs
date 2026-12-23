/**
 * The catalogue at hotmix.studio/i: the starter instruments (src/presets.js)
 * as static pages, each with Play (a share link into the instrument) and its
 * text. Generated here and committed, not built on Cloudflare:
 *
 *   npm run build:catalogue
 *
 * test/catalogue.test.js regenerates it in memory and fails if the committed
 * files are stale.
 */

import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PRESETS } from '../src/presets.js';
import { encodeShare } from '../src/share.js';

const here = dirname(fileURLToPath(import.meta.url));
export const CATALOGUE_DIR = resolve(here, 'site', 'i');
export const PLAY = 'https://play.hotmix.studio/';

const escapeHtml = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** "First Light · Full Song" → "first-light-full-song" */
export function slugify(name) {
  return String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'starter';
}

/** The opening comment's first sentence, or the starter's own description */
export function describe(preset) {
  const lines = preset.doc.split('\n');
  const start = lines.findIndex((l) => l.trim() !== '');
  const comment = [];
  for (let i = start; i >= 0 && i < lines.length && /^\s*#/.test(lines[i]); i++) {
    comment.push(lines[i].replace(/^\s*#\s?/, '').trim());
  }
  const text = comment.join(' ').trim();
  if (text) {
    const sentence = /^.*?[.!?](?=\s|$)/.exec(text);
    return sentence ? sentence[0] : text;
  }
  return preset.description || '';
}

/** What a starter's `device <name> = <match>` lines name: ["launchpad"] */
export function controllers(doc) {
  return [...doc.matchAll(/^device\s+[^\s=]+\s*=\s*(.+?)\s*$/gm)].map((m) => m[1]);
}

/** Every starter with its slug, number, description, controllers and Play link */
export async function starters(presets = PRESETS) {
  const seen = new Set();
  const out = [];
  for (const [i, preset] of presets.entries()) {
    let slug = slugify(preset.name);
    for (let n = 2; seen.has(slug); n++) slug = `${slugify(preset.name)}-${n}`;
    seen.add(slug);
    out.push({
      name: preset.name,
      slug,
      no: `2.${i + 1}`,
      description: describe(preset),
      controllers: controllers(preset.doc),
      doc: preset.doc,
      play: `${PLAY}#doc=${await encodeShare(preset.doc)}`,
    });
  }
  return out;
}

const head = (title, description, url) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="https://play.hotmix.studio/og.png">
  <meta property="og:url" content="${escapeHtml(url)}">
  <link rel="icon" type="image/png" href="/favicon.png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="preload" as="font" type="font/woff2" crossorigin href="/fonts/inter-latin-400-normal.woff2">
  <link rel="preload" as="font" type="font/woff2" crossorigin href="/fonts/inter-latin-700-normal.woff2">
  <link rel="stylesheet" href="/site.css">
</head>
<body>
  <div class="page">`;

const running = (no) => `
    <header class="running rule-heavy">
      <a class="strong" href="/">HOT MIX</a>
      <span class="muted">Section 2, The community</span>
      <span class="mono">${escapeHtml(no)}</span>
    </header>`;

const foot = `
    <footer class="running rule-heavy foot">
      <a class="mono" href="/i/">hotmix.studio/i</a>
      <span class="mono">December 2026</span>
    </footer>
  </div>
</body>
</html>
`;

export function cataloguePage(list) {
  const rows = list.map((s) => `
      <li>
        <a class="entry" href="/i/${escapeHtml(s.slug)}/">
          <span class="no">${escapeHtml(s.no)}</span>
          <span class="name">${escapeHtml(s.name)}</span>
          <span class="desc">${escapeHtml(s.description)}</span>
          <span class="device">${escapeHtml(s.controllers.join(', '))}</span>
        </a>
      </li>`).join('');
  return head('HOT MIX: starters', 'The starter instruments, to play and copy.', 'https://hotmix.studio/i/')
    + running('2.0') + `

    <section class="cat-head">
      <h1 class="cat-title">Starters</h1>
      <p class="cat-note">The instruments HOT MIX opens with, to play and copy. Publishing your own is not open yet.</p>
    </section>

    <ol class="catalogue rule">${rows}
    </ol>
` + foot;
}

export function starterPage(s) {
  const device = s.controllers.length
    ? `\n        <p class="device">Controller: <span class="mono">${escapeHtml(s.controllers.join(', '))}</span></p>`
    : '';
  return head(`${s.name}: a HOT MIX starter`, s.description, `https://hotmix.studio/i/${s.slug}/`)
    + running(s.no) + `

    <section class="starter">
      <div class="starter-head">
        <span class="no">${escapeHtml(s.no)}</span>
        <h1 class="starter-title">${escapeHtml(s.name)}</h1>
        <p class="starter-desc">${escapeHtml(s.description)}</p>${device}
      </div>
      <div class="actions">
        <a class="play" href="${escapeHtml(s.play)}">Play</a>
        <button class="copy" type="button">Copy text</button>
        <a class="back mono" href="/i/">All starters</a>
      </div>
    </section>

    <section class="text rule">
      <pre id="text">${escapeHtml(s.doc)}</pre>
    </section>
    <script>
      document.querySelector('.copy').addEventListener('click', async (e) => {
        try { await navigator.clipboard.writeText(document.getElementById('text').textContent); e.target.textContent = 'Copied'; }
        catch { e.target.textContent = 'Select the text to copy'; }
        setTimeout(() => { e.target.textContent = 'Copy text'; }, 1600);
      });
    </script>
` + foot;
}

/** Every file of the catalogue, by its path under home/site/i */
export async function buildCatalogue(presets = PRESETS) {
  const list = await starters(presets);
  const files = new Map([['index.html', cataloguePage(list)]]);
  for (const s of list) files.set(`${s.slug}/index.html`, starterPage(s));
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const files = await buildCatalogue();
  rmSync(CATALOGUE_DIR, { recursive: true, force: true });
  for (const [path, content] of files) {
    const file = resolve(CATALOGUE_DIR, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  console.log(`Wrote ${files.size} files to home/site/i`);
}
