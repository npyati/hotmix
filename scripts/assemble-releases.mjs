#!/usr/bin/env node
/**
 * After `vite build`: put every earlier release kept live (releases.json,
 * `archived`) into dist/v/<n>/, so play.hotmix.studio/v/<n>/ serves it.
 *
 * Each release's built site is a GitHub release asset,
 * <source>/release-<n>/hotmix-release-<n>.tar.gz, made by
 * .github/workflows/release.yml when the tag release-<n> is pushed
 * (docs/RELEASES.md). The repo is public, so no token is needed.
 *
 *   HOTMIX_RELEASES_DIR=<folder>   read hotmix-release-<n>.tar.gz from a folder instead
 *   HOTMIX_RELEASES_STRICT=1       fail the build when a release can't be had
 *   HOTMIX_RELEASES_SKIP=1         assemble nothing (the release workflow's own build)
 *
 * A release that can't be had is left out with a warning: the app checks
 * an earlier release is there before sending a document to it. What was
 * assembled is listed in dist/releases.json.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const here = resolve(import.meta.dirname, '..');
const dist = resolve(here, process.argv[2] || 'dist');
const manifest = JSON.parse(readFileSync(resolve(here, 'releases.json'), 'utf8'));
const strict = process.env.HOTMIX_RELEASES_STRICT === '1';

export const assetName = (n) => `hotmix-release-${n}.tar.gz`;

async function fetchArchive(n, into) {
  const file = join(into, assetName(n));
  const local = process.env.HOTMIX_RELEASES_DIR;
  if (local) {
    const from = resolve(local, assetName(n));
    if (!existsSync(from)) throw new Error(`${from} is missing`);
    return from;
  }
  const url = `${manifest.source}/release-${n}/${assetName(n)}`;
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

async function main() {
  if (process.env.HOTMIX_RELEASES_SKIP === '1') return;
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`${dist} has no build: run vite build first`);
  const live = [];
  const work = mkdtempSync(join(tmpdir(), 'hotmix-releases-'));
  try {
    for (const { release: n } of manifest.archived || []) {
      if (!Number.isInteger(n) || n >= manifest.current) {
        console.warn(`releases.json: archived release ${n} isn't an earlier release; skipped`);
        continue;
      }
      const target = join(dist, 'v', String(n));
      try {
        const archive = await fetchArchive(n, work);
        rmSync(target, { recursive: true, force: true });
        mkdirSync(target, { recursive: true });
        execFileSync('tar', ['-xzf', archive, '-C', target]);
        if (!existsSync(join(target, 'index.html'))) throw new Error(`${assetName(n)} has no index.html`);
        // Headers and routes are the current release's alone, and an old
        // build never carries releases of its own
        for (const extra of ['_headers', '_redirects', 'v', 'releases.json']) {
          rmSync(join(target, extra), { recursive: true, force: true });
        }
        live.push(n);
        console.log(`release ${n} → dist/v/${n}/`);
      } catch (e) {
        rmSync(target, { recursive: true, force: true });
        const message = `release ${n} could not be assembled: ${e.message}`;
        if (strict) throw new Error(message);
        console.warn(`warning: ${message}`);
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  writeFileSync(join(dist, 'releases.json'), `${JSON.stringify({ current: manifest.current, live }, null, 2)}\n`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
