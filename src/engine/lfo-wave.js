/**
 * An lfo's wave started at any point of its cycle, as a PeriodicWave: the
 * browser's own oscillator types always start at phase 0, so a `phase`, a
 * falling ramp (`down`) or a free-running lfo (`retrigger off`, which
 * joins its cycle where it has got to) is drawn from its harmonics, each
 * turned by the phase. The shapes match modulation.js lfoShape.
 */
const HARMONICS = 48;

/** The sine-series strength of harmonic n of each wave */
function strength(wave, n) {
  switch (wave) {
    case 'square': return n % 2 ? 4 / (n * Math.PI) : 0;
    case 'sawtooth': return (2 / (n * Math.PI)) * (n % 2 ? 1 : -1);
    case 'down': return -(2 / (n * Math.PI)) * (n % 2 ? 1 : -1);
    case 'triangle': return (8 * Math.sin((n * Math.PI) / 2)) / (n * n * Math.PI * Math.PI);
    default: return n === 1 ? 1 : 0;
  }
}

/** Coefficients of `wave` started `phase` cycles in (0..1, or any number) */
export function lfoCoefficients(wave, phase = 0) {
  const real = new Float32Array(HARMONICS + 1);
  const imag = new Float32Array(HARMONICS + 1);
  const p = (phase - Math.floor(phase)) * 2 * Math.PI;
  for (let n = 1; n <= HARMONICS; n++) {
    const b = strength(wave, n);
    if (!b) continue;
    // sin(n(wt + p)) = sin(nwt)cos(np) + cos(nwt)sin(np)
    imag[n] = b * Math.cos(n * p);
    real[n] = b * Math.sin(n * p);
  }
  return { real, imag };
}

export function lfoWave(ctx, wave, phase = 0) {
  const { real, imag } = lfoCoefficients(wave, phase);
  return ctx.createPeriodicWave(real, imag, { disableNormalization: true });
}
