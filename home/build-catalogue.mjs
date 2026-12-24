/**
 * The catalogue at hotmix.studio/i: the starter instruments (src/presets.js)
 * as static pages, each with Play (a share link into the instrument) and its
 * text. Generated here and committed, not built on Cloudflare:
 *
 *   npm run build:catalogue
 *
 * It also writes what the community Worker (home/worker/) needs and can't
 * import from src/ without a build step: the starters as data (the roots of
 * every family tree) and copies of src/share.js and src/doc-name.js.
 *
 * test/catalogue.test.js regenerates it in memory and fails if the committed
 * files are stale.
 */

import { writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PRESETS } from '../src/presets.js';
import { encodeShare } from '../src/share.js';
import { withFrom } from './worker/ids.js';
import { escapeHtml, head, running, foot } from './worker/html.js';
import { listPage, foldableText, FOLD_SCRIPT } from './worker/pages.js';

const here = dirname(fileURLToPath(import.meta.url));
export const CATALOGUE_DIR = resolve(here, 'site', 'i');
export const WORKER_DIR = resolve(here, 'worker');
export const PLAY = 'https://play.hotmix.studio/';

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
      copy: `${PLAY}#doc=${await encodeShare(withFrom(preset.doc, slug))}`,
    });
  }
  return out;
}

/** The static list: the Worker renders /i/ with what's published too, and falls back to this */
export const cataloguePage = (list) => listPage({ starters: list });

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
        <a class="copy" href="${escapeHtml(s.copy)}">Copy to my instrument</a>
        <button class="copy" type="button" data-copy-text>Copy text</button>
        <a class="back mono" href="/i/">All instruments</a>
      </div>
    </section>

    <section class="made rule" data-children="${escapeHtml(s.slug)}" hidden>
      <h2 class="made-title">Made from it</h2>
      <ol class="family"></ol>
    </section>

    <section class="text rule">
      <pre id="text" class="foldable">${foldableText(s.doc)}</pre>
    </section>
    <script src="/children.js" defer></script>
    <script>
      document.querySelector('[data-copy-text]').addEventListener('click', async (e) => {
        try { await navigator.clipboard.writeText(document.getElementById('text').textContent); e.target.textContent = 'Copied'; }
        catch { e.target.textContent = 'Select the text to copy'; }
        setTimeout(() => { e.target.textContent = 'Copy text'; }, 1600);
      });
${FOLD_SCRIPT}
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

/** The Worker's generated files, by name under home/worker */
export async function buildWorkerFiles(presets = PRESETS) {
  const list = (await starters(presets)).map(({ play, copy, ...s }) => s);
  const banner = '// Generated by home/build-catalogue.mjs (npm run build:catalogue). Do not edit.\n';
  const share = readFileSync(resolve(here, '..', 'src', 'share.js'), 'utf8');
  const docName = readFileSync(resolve(here, '..', 'src', 'doc-name.js'), 'utf8');
  return new Map([
    ['starters.js', `${banner}export const STARTERS = ${JSON.stringify(list, null, 1)};\n`],
    ['share.js', `${banner}// A copy of src/share.js: the Worker deploys without a build step.\n${share}`],
    ['doc-name.js', `${banner}// A copy of src/doc-name.js: the Worker deploys without a build step.\n${docName}`],
  ]);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  for (const [name, content] of await buildWorkerFiles()) writeFileSync(resolve(WORKER_DIR, name), content);
  const files = await buildCatalogue();
  rmSync(CATALOGUE_DIR, { recursive: true, force: true });
  for (const [path, content] of files) {
    const file = resolve(CATALOGUE_DIR, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  console.log(`Wrote ${files.size} files to home/site/i`);
}
