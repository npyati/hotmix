/**
 * The Rust synth's performance budget: a heavy instrument (32 notes, each
 * two oscillators with three unison copies, a resonant filter, vibrato
 * and a filter envelope) rendered offline in the audio thread's 128-frame
 * blocks must stay well inside real time. On the audio thread it shares
 * the CPU with the browser, so the budget is a quarter of real time; a
 * change that makes the synth several times slower fails here before it
 * is heard as crackle.
 */
import { describe, it, expect } from 'vitest';
import { Synth } from '../src/engine/dsp/kernel.js';

const SR = 48000;
const BLOCK = 128;
const SECONDS = 1;
const NOTES = 32;
const BUDGET = 0.25; // of real time

const heavyPatch = {
  oscillators: [
    { wave: 'sawtooth', volume: 40, unison: 3, spread: 12, width: 60, filter: { mode: 'lowpass', cutoff: 1200, resonance: 6 }, envelope: { attack: 0.01, decay: 0.3, sustain: 0.7, release: 0.4 } },
    { wave: 'square', volume: 25, unison: 3, spread: 8, width: 40, filter: { mode: 'lowpass', cutoff: 900, resonance: 4 }, envelope: { attack: 0.02, decay: 0.3, sustain: 0.6, release: 0.4 } },
  ],
  modulators: [
    { kind: 'lfo', wave: 'sine', rate: 5, depth: 20 },
    { kind: 'envelope', attack: 0.01, decay: 0.4, sustain: 0.2, release: 0.3, depth: 80 },
  ],
  routes: [
    { source: 0, target: { oscillator: 0, param: 'detune' }, unit: 'cents', amount: 1 },
    { source: 0, target: { oscillator: 1, param: 'detune' }, unit: 'cents', amount: 1 },
    { source: 1, target: { oscillator: 0, param: 'cutoff' }, unit: 'frequency', amount: 1 },
    { source: 1, target: { oscillator: 1, param: 'cutoff' }, unit: 'frequency', amount: 1 },
  ],
};

/** Seconds of wall time to render `seconds` of audio with `notes` held */
function renderTime(notes, seconds) {
  const synth = new Synth(SR);
  synth.setPatch(heavyPatch);
  for (let i = 0; i < notes; i++) synth.noteOn(i + 1, 110 * 2 ** (i / 12), { frame: 0 });
  const l = new Float32Array(BLOCK);
  const r = new Float32Array(BLOCK);
  const blocks = Math.ceil((seconds * SR) / BLOCK);
  const start = performance.now();
  for (let b = 0; b < blocks; b++) synth.render(l, r);
  const elapsed = (performance.now() - start) / 1000;
  return { elapsed, active: synth.active, peak: Math.max(...l.map(Math.abs)) };
}

/**
 * The same machine's speed right now: a plain JavaScript bank of sine
 * oscillators, one per note copy (32 notes x 2 oscillators x 3 copies)
 * for the same second. A loaded test machine slows both alike, so the
 * synth's time over this one holds still when the absolute time doesn't.
 */
function referenceTime(seconds) {
  const copies = NOTES * 2 * 3;
  const phase = new Float64Array(copies);
  const step = new Float64Array(copies).map((_, i) => (2 * Math.PI * (110 + i)) / SR);
  const out = new Float32Array(BLOCK);
  const blocks = Math.ceil((seconds * SR) / BLOCK);
  const start = performance.now();
  for (let b = 0; b < blocks; b++) {
    out.fill(0);
    for (let c = 0; c < copies; c++) {
      let p = phase[c];
      const s = step[c];
      for (let i = 0; i < BLOCK; i++) { out[i] += Math.sin(p); p += s; }
      phase[c] = p;
    }
  }
  return { elapsed: (performance.now() - start) / 1000, sum: out[0] };
}

// The synth renders each copy band-limited, filtered and enveloped, with
// its modulation, in about the time of a bare Math.sin per sample (1.6 to
// 1.7 times it, Dec 23, M-series Mac, about 9% of real time). A third
// slower fails here: the FM merge's 2.1 would have. CI's shared Linux
// machines, whose ratio isn't known yet, get more room
const RELATIVE_BUDGET = process.env.CI ? 3 : 2;

describe('the Rust synth stays inside its time budget', () => {
  it(`renders ${NOTES} heavy notes well inside real time`, () => {
    renderTime(4, 0.1); // warm up (the WebAssembly compiles on first use)
    referenceTime(0.1);
    // the best of five of each, taken in turn, so a busy moment (the other
    // test files run alongside) doesn't fail it by chance
    const runs = [];
    const refs = [];
    for (let i = 0; i < 5; i++) {
      runs.push(renderTime(NOTES, SECONDS / 2));
      refs.push(referenceTime(SECONDS / 2).elapsed);
    }
    const synth = Math.min(...runs.map(r => r.elapsed)) * 2;
    const reference = Math.min(...refs) * 2;
    expect(runs[0].active).toBe(NOTES);
    expect(runs[0].peak).toBeGreaterThan(0);
    expect(synth / reference).toBeLessThan(RELATIVE_BUDGET);
    // and in absolute terms, generously (a test machine shares its CPU)
    expect(synth / SECONDS).toBeLessThan(BUDGET * 4);
  });
});
