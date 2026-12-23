/**
 * DX7 sysex built by hand for the import tests, from the DX7's own
 * layouts (not from src/dx7.js): a single voice (VCED, 155 bytes) and a
 * bank of 32 (VMEM, 128 packed bytes each).
 */

/** One operator: rates, levels, output level, coarse, fine, detune and the rest */
export function op(extra = {}) {
  return {
    rates: [99, 60, 40, 50], levels: [99, 80, 70, 0],
    breakPoint: 39, leftDepth: 0, rightDepth: 0, leftCurve: 0, rightCurve: 0,
    rateScaling: 0, ams: 0, velocity: 0, level: 99,
    fixed: 0, coarse: 1, fine: 0, detune: 7,
    ...extra,
  };
}

/** A voice: six operators, op1 first */
export function voice(extra = {}) {
  return {
    ops: [op(), op(), op(), op(), op(), op()],
    pitchEg: { rates: [99, 99, 99, 99], levels: [50, 50, 50, 50] },
    algorithm: 1, feedback: 0,
    lfo: { speed: 35, delay: 0, pmd: 0, amd: 0, sync: 1, wave: 0, pms: 3 },
    transpose: 24, name: 'TEST VOICE',
    ...extra,
  };
}

const name10 = (name) => [...name.padEnd(10, ' ').slice(0, 10)].map(c => c.charCodeAt(0));

function checksum(data) {
  const sum = data.reduce((s, b) => s + b, 0);
  return (128 - (sum & 127)) & 127;
}

/** VCED: operators 6 down to 1, 21 bytes each, then the voice */
export function vced(v) {
  const bytes = [];
  for (let n = 6; n >= 1; n--) {
    const o = v.ops[n - 1];
    bytes.push(...o.rates, ...o.levels, o.breakPoint, o.leftDepth, o.rightDepth, o.leftCurve, o.rightCurve,
      o.rateScaling, o.ams, o.velocity, o.level, o.fixed, o.coarse, o.fine, o.detune);
  }
  const l = v.lfo;
  bytes.push(...v.pitchEg.rates, ...v.pitchEg.levels, v.algorithm - 1, v.feedback, 1,
    l.speed, l.delay, l.pmd, l.amd, l.sync, l.wave, l.pms, v.transpose, ...name10(v.name));
  return bytes;
}

/** VMEM: the same, packed into 128 bytes */
export function vmem(v) {
  const bytes = [];
  for (let n = 6; n >= 1; n--) {
    const o = v.ops[n - 1];
    bytes.push(...o.rates, ...o.levels, o.breakPoint, o.leftDepth, o.rightDepth,
      (o.rightCurve << 2) | o.leftCurve, (o.detune << 3) | o.rateScaling, (o.velocity << 2) | o.ams,
      o.level, (o.coarse << 1) | o.fixed, o.fine);
  }
  const l = v.lfo;
  bytes.push(...v.pitchEg.rates, ...v.pitchEg.levels, v.algorithm - 1, (1 << 3) | v.feedback,
    l.speed, l.delay, l.pmd, l.amd, (l.pms << 4) | (l.wave << 1) | l.sync, v.transpose, ...name10(v.name));
  return bytes;
}

/** A single-voice dump: F0 43 00 00 01 1B, the voice, its checksum, F7 */
export function singleSysex(v) {
  const data = vced(v);
  return new Uint8Array([0xf0, 0x43, 0x00, 0x00, 0x01, 0x1b, ...data, checksum(data), 0xf7]);
}

/** A 32-voice dump: F0 43 00 09 20 00, the voices, its checksum, F7 */
export function bankSysex(voices) {
  const data = voices.flatMap(vmem);
  return new Uint8Array([0xf0, 0x43, 0x00, 0x09, 0x20, 0x00, ...data, checksum(data), 0xf7]);
}
