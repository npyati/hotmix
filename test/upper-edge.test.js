import { describe, it, expect } from 'vitest';
import { Oscillator } from '../src/engine/dsp/kernel.js';

// Corey's upper edge (CL-97, Dec 24): high saws, squares and pulses spread
// each jump over four samples, so far less folds back as a whistle
const SR = 48000;
const GIBBS = 1.178979744;

// The two-sample step the oscillator used before, for comparison
function blep(t, dt) {
  if (t < dt) { const x = t / dt; return x + x - x * x - 1; }
  if (t > 1 - dt) { const x = (t - 1) / dt; return x * x + x + x + 1; }
  return 0;
}
const wrap = (p) => p - Math.floor(p);
function oldSquare(hz, n) {
  const out = new Float64Array(n);
  const dt = hz / SR;
  let p = 0;
  for (let i = 0; i < n; i++) {
    out[i] = ((p < 0.5 ? 1 : -1) + blep(p, dt) - blep(wrap(p + 0.5), dt)) / GIBBS;
    p = wrap(p + dt);
  }
  return out;
}
function power(signal, f) {
  let re = 0, im = 0;
  for (let i = 0; i < signal.length; i++) {
    const a = (2 * Math.PI * f * i) / SR;
    re += signal[i] * Math.cos(a);
    im -= signal[i] * Math.sin(a);
  }
  return (re * re + im * im) / signal.length ** 2;
}

describe('the top octave', () => {
  it('a 7 kHz square keeps its fundamental and folds back far less', () => {
    const hz = 7043;
    const n = SR;
    const osc = new Oscillator(SR, 'square');
    const now = new Float64Array(n);
    for (let i = 0; i < n; i++) now[i] = osc.tick(hz);
    osc.free();
    const before = oldSquare(hz, n);
    // the fifth harmonic, 35,215 Hz, folds back to 12,785 Hz
    const fold = SR - 5 * hz;
    expect(power(now, fold)).toBeLessThan(power(before, fold) / 10);
    const change = 10 * Math.log10(power(now, hz) / power(before, hz));
    expect(Math.abs(change)).toBeLessThan(0.01);
  });

  it('low notes are untouched', () => {
    const hz = 440;
    const osc = new Oscillator(SR, 'square');
    const before = oldSquare(hz, 4800);
    for (let i = 0; i < 4800; i++) expect(osc.tick(hz)).toBeCloseTo(before[i], 9);
    osc.free();
  });
});
