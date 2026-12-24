// The Rust synth's timing and exactness harness (after Corey Bricker's
// audit/oscillators in github.com/dasbeardo/clarity, branch cbx/hot-mix-engine).
//
//   node scripts/synth-bench/check.mjs <rev>       sample-exact against <rev>
//   node scripts/synth-bench/bench.mjs <rev> [n]   p99 block time against <rev>
//
// <rev> is any commit: its src/engine/dsp (with its built kernel) is taken
// out into a temporary folder. Patches are built by this checkout's parser
// and buildPatch from .mix text, the same for both. Linden is Corey's study
// voice (Linden.mix, his); LindenFM swaps its board layer for an oscillator
// that drives heart's pitch, so it plays on the linked (FM) render path.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WT = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
const { buildPatch } = await import(WT + '/src/engine/synth-patch.js');
const schemas = await import(WT + '/src/dsl/schemas.js');
const { InstanceStore } = await import(WT + '/src/dsl/instance-store.js');
const { Parser } = await import(WT + '/src/dsl/parser.js');
schemas.initializeChordValues();

const linden = readFileSync(new URL('Linden.mix', import.meta.url), 'utf8');
const fm = linden.replace('  pitch 0\n    modulation knock\n', '  pitch 0\n    modulation knock\n    modulation op * 2.5\n')
  .replace(/oscillator board[\s\S]*?release 23\n/, 'oscillator op\n  wave sine\n  volume 0\n  pitch 1200\n');

function store(doc) {
  const s = new InstanceStore();
  const { errors } = new Parser(schemas, s).parse(doc);
  assert.deepEqual(errors, []);
  return s;
}
const stores = { Linden: store(linden), LindenFM: store(fm) };

export function patchFor(kind, midi = 60) {
  const s = stores[kind];
  const r = buildPatch({ store: s, components: s.getAllComponentsInScope('global'), scopeKey: 'note_c4', env: { midi, velocity: 86 } });
  assert.ok(r, kind + ' did not build');
  return r;
}


/** The synth at `rev` ('current': this checkout) */
export async function engine(rev) {
  if (rev === 'current') return import(WT + '/src/engine/dsp/kernel.js');
  const dir = mkdtempSync(join(tmpdir(), 'synth-bench-'));
  mkdirSync(dir, { recursive: true });
  const tar = execFileSync('git', ['-C', WT, 'archive', rev, 'src/engine/dsp']);
  execFileSync('tar', ['-xf', '-', '-C', dir], { input: tar });
  return import(join(dir, 'src/engine/dsp/kernel.js'));
}

/** A synth with `voices` notes of `kind` started at `frame` */
export function chord(Synth, { rate, voices, kind, frame = 0, seed = 37 }) {
  const s = new Synth(rate, seed);
  s.setPatch(patchFor(kind).patch);
  for (let i = 0; i < voices; i++) {
    const midi = 42 + ((i * 7) % 37);
    s.noteOn(i + 1, 440 * 2 ** ((midi - 69) / 12), { midi, gain: 0.02, velocity: 86, frame, overrides: patchFor(kind, midi).overrides });
  }
  return s;
}
