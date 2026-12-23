#!/usr/bin/env node
/**
 * Cut a release: freeze what's on main now as release <current>, and make
 * main the next one. Run on an up-to-date, clean main:
 *
 *   node scripts/cut-release.mjs
 *
 * It tags HEAD release-<n>, then commits releases.json with current n+1
 * and n added to `archived`. It pushes nothing; it prints the two pushes
 * (the tag first, so its build is attached before Cloudflare assembles it).
 * See docs/RELEASES.md.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const here = resolve(import.meta.dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: here, encoding: 'utf8' }).trim();
const path = resolve(here, 'releases.json');
const manifest = JSON.parse(readFileSync(path, 'utf8'));
const n = manifest.current;

if (git('status', '--porcelain')) throw new Error('commit or set aside your changes first');
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') throw new Error('cut releases from main');
if (git('tag', '--list', `release-${n}`)) throw new Error(`release-${n} is already tagged`);

git('tag', '-a', `release-${n}`, '-m', `HOT MIX release ${n}`);
const date = new Date().toISOString().slice(0, 10);
const next = {
  ...manifest,
  current: n + 1,
  archived: [...(manifest.archived || []), { release: n, tag: `release-${n}`, date }],
};
writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
git('commit', '-m', `Release ${n + 1} begins; release ${n} is kept at v/${n}/`, '--', 'releases.json');

console.log(`Tagged release-${n} and began release ${n + 1}. Now:

  git push origin release-${n}     # GitHub builds it and attaches hotmix-release-${n}.tar.gz
  gh run watch                     # wait for the Release workflow to finish
  git push origin main             # Cloudflare builds main with v/${n}/ in it
`);
