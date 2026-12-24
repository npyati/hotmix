// Exactness: both channels and the block of each completion, for builds A
// and B, over partial blocks, live edits, glides, bend, pressure, release
// caps, stops and retriggers. Any differing value fails.
// node scripts/synth-bench/check.mjs <rev>  (against this checkout)
import assert from 'node:assert/strict';
import { engine, chord, patchFor } from './patches.mjs';

const [a = 'HEAD', b = 'current'] = process.argv.slice(2);
const versions = [await engine(a), await engine(b)];

function waves(Synth, rate, kind) {
  const s = new Synth(rate, 37);
  const noise = kind === 'noise';
  const linked = kind === 'linked';
  const patch = {
    drift: 1.5, bendRange: 200,
    oscillators: [1, 2, 8].map((unison, i) => ({
      wave: noise && i === 1 ? 'noise' : linked ? 'sawtooth' : (noise ? 'pulse' : kind), color: 'pink', volume: 8, unison, width: 84, spread: 19, detune: i * 2, duty: 23,
      envelope: { attack: 0.003, decay: 0.003, sustain: i === 1 ? 0 : 0.4, release: 0.042 },
      filter: i === 2 ? { mode: 'lowpass', cutoff: 5000, resonance: 3 } : undefined,
      sample: kind === 'sample' ? { slot: 0, loop: true } : undefined,
    })),
    modulators: [{ kind: 'lfo', rate: 7 }, { kind: 'noise', rate: 3 }, { kind: 'envelope', attack: 0.01, decay: 0.05, sustain: 0, release: 0.02, depth: 40 }],
    routes: [
      ...[0, 1].map(source => ({ source, target: { oscillator: source, param: 'detune' }, amount: 0.02, unit: 'cents' })),
      { source: 2, target: { oscillator: 2, param: 'cutoff' }, amount: 1, unit: 'frequency' },
      { source: 0, target: { modulator: 2, param: 'depth' }, amount: 0.5, unit: 'absolute' },
      ...(linked ? [
        { source: 0, target: { oscillator: 1, param: 'detune' }, amount: 0.7, unit: 'absolute', from: 'oscillator' },
        { source: 1, target: { oscillator: 2, param: 'volume' }, amount: 0.5, unit: 'absolute', from: 'oscillator' },
        { source: 0, target: { oscillator: 2, param: 'sync' }, amount: 1, unit: 'absolute', from: 'oscillator' },
      ] : []),
    ],
  };
  if (kind === 'sample') s.setSample(0, Float32Array.from({ length: 256 }, (_, i) => Math.sin(i / 17)), 44100);
  s.setPatch(patch);
  s.noteOn(1, 293, { frame: 5 });
  s.noteOn(2, 487, { frame: 145, overrides: [{ unison: 8, octave: 1 }] });
  return s;
}

const kinds = ['Linden', 'LindenFM', 'sine', 'sample', 'triangle', 'pulse', 'square', 'sawtooth', 'noise', 'linked'];
let totalValues = 0;
for (const rate of [44100, 48000, 96000]) {
  for (const kind of kinds) {
    const instances = versions.map(({ Synth }) => kind.startsWith('Linden') ? chord(Synth, { rate, kind, voices: 14 }) : waves(Synth, rate, kind));
    const ids = kind.startsWith('Linden') ? 14 : 2;
    let changed = 0, total = 0;
    const ended = [];
    for (let step = 0; step < 580; step++) {
      const n = [127, 128, 129, 47, 256, 1, 9][step % 7];
      const rendered = instances.map(s => {
        if (step === 3) s.setParam('oscillator', 0, 'volume', 0);
        if (step === 9) s.setParam('oscillator', 2, 'width', 0);
        if (step === 18) s.setParam('oscillator', 2, 'spread', 41);
        if (step === 29) s.setParam('oscillator', 0, 'volume', 18);
        if (step === 33) s.setParam('modulator', 0, 'rate', 2);
        if (step === 40) s.glide(1, 277, s.frame + 3, 0);
        if (step === 70) s.glide(1, 812, s.frame + 13, 0.049);
        if (step === 90) s.setBend(0.4);
        if (step === 97) s.setPressure(0.7);
        if (step === 101) s.setNotePressure(2, 0.4);
        if (step === 150) s.setParam('oscillator', 0, 'duty', 81);
        if (step === 189) s.setParam('oscillator', 1, 'detune', 153);
        if (step === 200) s.setParam('route', 0, null, 0.3);
        if (step === 224) for (let i = 1; i <= ids; i++) s.noteOff(i, s.frame + i, 0.054);
        if (step === 380) s.noteOn(81, 411, { overrides: [{ unison: 2, octave: -1 }] });
        if (step === 434) s.stop(81);
        const l = new Float32Array(n), r = new Float32Array(n);
        s.render(l, r);
        return { l, r, ended: [...s.takeEnded()] };
      });
      assert.deepEqual(rendered[0].ended, rendered[1].ended, `${kind} ${rate} step ${step} ended`);
      ended.push(...rendered[0].ended);
      for (const ch of ['l', 'r']) {
        for (let i = 0; i < n; i++) {
          const x = rendered[0][ch][i], y = rendered[1][ch][i];
          if (!Object.is(x, y) && x !== y) changed++;
          total++;
        }
      }
    }
    for (const s of instances) { assert.equal(s.active, 0, `${kind} ${rate} still active`); s.free(); }
    assert.equal(ended.length, ids + 1, `${kind} ${rate} ended count`);
    totalValues += total;
    if (changed) { console.error(`DIFF ${kind} at ${rate}: ${changed} of ${total}`); process.exitCode = 1; }
  }
}
console.error(`compared ${totalValues} values across ${kinds.length * 3} cases${process.exitCode ? ': DIFFERENCES' : ': zero differences'}`);
