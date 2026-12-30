/**
 * What a rendered note is compared by, over stretches of a tenth of a
 * second: level (dB) and brightness (the size of the sample-to-sample
 * change against the size of the signal, dB), for left and right; and the
 * largest jump from one sample to the next in the whole note.
 */
const STRETCH = 4800;

const db = (x) => Math.round(Math.max(-120, 20 * Math.log10(x)) * 1000) / 1000;

function channel(x) {
  const level = [];
  const bright = [];
  let jump = 0;
  for (let from = 0; from + STRETCH <= x.length; from += STRETCH) {
    let sum = 0;
    let change = 0;
    for (let i = Math.max(1, from); i < from + STRETCH; i++) {
      const d = x[i] - x[i - 1];
      sum += x[i] * x[i];
      change += d * d;
      jump = Math.max(jump, Math.abs(d));
    }
    level.push(db(Math.sqrt(sum / STRETCH)));
    bright.push(sum > 1e-9 ? db(Math.sqrt(change / sum)) : null);
  }
  return { level, bright, jump: Math.round(jump * 1e4) / 1e4 };
}

export function measure(l, r) {
  return { left: channel(l), right: channel(r) };
}
