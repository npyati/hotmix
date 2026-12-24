// Timing: p99 (median of trials) of one 128-frame render as a share of its
// deadline, for builds A and B, alternating order each trial.
// node scripts/synth-bench/bench.mjs <rev> [trials]  (against this checkout)
import { engine, chord } from './patches.mjs';

const [a = 'HEAD', trialsArg = '6', b = 'current'] = process.argv.slice(2);
const trials = Number(trialsArg);
const builds = { [a]: await engine(a), [b]: await engine(b) };
const N = 128;
const cases = [
  { name: '14 notes 48k Linden', kind: 'Linden', rate: 48000, voices: 14, mode: 'held' },
  { name: '14 notes 48k LindenFM', kind: 'LindenFM', rate: 48000, voices: 14, mode: 'held' },
  { name: '64 held 96k Linden', kind: 'Linden', rate: 96000, voices: 64, mode: 'held' },
  { name: '64 held 96k LindenFM', kind: 'LindenFM', rate: 96000, voices: 64, mode: 'held' },
  { name: '64 struck 96k Linden', kind: 'Linden', rate: 96000, voices: 64, mode: 'attack' },
  { name: '64 struck 96k LindenFM', kind: 'LindenFM', rate: 96000, voices: 64, mode: 'attack' },
];

function p(xs, q) { const s = [...xs].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; }

function trial(mod, c) {
  const l = new Float32Array(N), r = new Float32Array(N);
  const times = [];
  if (c.mode === 'held') {
    const s = chord(mod.Synth, c);
    for (let i = 0; i < 192; i++) s.render(l, r);
    for (let i = 0; i < 600; i++) { const t = performance.now(); s.render(l, r); s.takeEnded(); times.push(performance.now() - t); }
    s.free();
  } else {
    // 25 fresh strikes of 24 blocks each (the attack is where layers are live)
    for (let g = 0; g < 25; g++) {
      const s = chord(mod.Synth, c);
      for (let i = 0; i < 24; i++) { const t = performance.now(); s.render(l, r); s.takeEnded(); times.push(performance.now() - t); }
      s.free();
    }
  }
  const deadline = (N / c.rate) * 1000;
  return { p99: p(times, 0.99) / deadline * 100, p50: p(times, 0.5) / deadline * 100 };
}

const out = [];
for (const c of cases) {
  const res = { [a]: [], [b]: [] };
  for (let t = 0; t < trials; t++) {
    const order = t % 2 ? [b, a] : [a, b];
    for (const label of order) res[label].push(trial(builds[label], c));
  }
  const med = (xs, k) => +p(xs.map(x => x[k]), 0.5).toFixed(2);
  const row = { case: c.name, [a]: { p99: med(res[a], 'p99'), p50: med(res[a], 'p50') }, [b]: { p99: med(res[b], 'p99'), p50: med(res[b], 'p50') } };
  out.push(row);
  console.error(`${c.name.padEnd(26)} p99 ${a} ${row[a].p99}%  ${b} ${row[b].p99}%   median ${a} ${row[a].p50}%  ${b} ${row[b].p50}%`);
}
console.log(JSON.stringify(out));
