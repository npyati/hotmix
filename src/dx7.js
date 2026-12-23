/**
 * DX7 patches as HOT MIX documents. A `.syx` file holds one voice (the
 * DX7's single-voice dump) or a bank of 32 (its 32-voice dump), as Dexed
 * and the M-VAVE FM-1 save them. Each voice becomes six oscillators:
 * carriers sound, modulators sit at `volume 0` and drive the oscillators
 * they modulate through `modulation` under pitch (FM, at audio rate in the
 * synth engine).
 *
 * An approximation, as docs/oscillators.html#dx7 says: the DX7's
 * four-rate, four-level envelopes become attack, decay, sustain and
 * release; its levels (0.75 dB a step) become volumes and FM amounts; key
 * scaling, rate scaling, the pitch envelope and the lfo's delay are left
 * out. Pure functions, no DOM.
 */

/** Voice names may hold any of these; others become spaces */
const PRINTABLE = /[^\x20-\x7e]/g;

// Each algorithm: which operators sound (carriers), which modulate which
// ([from, to]), and its feedback ([from, to]: to itself, or round a loop)
const ALGORITHMS = [
  null,
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 4], [6, 5]], fb: [6, 6] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 4], [6, 5]], fb: [2, 2] },
  { carriers: [1, 4], mods: [[2, 1], [3, 2], [5, 4], [6, 5]], fb: [6, 6] },
  { carriers: [1, 4], mods: [[2, 1], [3, 2], [5, 4], [6, 5]], fb: [4, 6] },
  { carriers: [1, 3, 5], mods: [[2, 1], [4, 3], [6, 5]], fb: [6, 6] },
  { carriers: [1, 3, 5], mods: [[2, 1], [4, 3], [6, 5]], fb: [5, 6] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 3], [6, 5]], fb: [6, 6] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 3], [6, 5]], fb: [4, 4] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 3], [6, 5]], fb: [2, 2] },
  { carriers: [1, 4], mods: [[2, 1], [3, 2], [5, 4], [6, 4]], fb: [3, 3] },
  { carriers: [1, 4], mods: [[2, 1], [3, 2], [5, 4], [6, 4]], fb: [6, 6] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 3], [6, 3]], fb: [2, 2] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 3], [6, 3]], fb: [6, 6] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 4], [6, 4]], fb: [6, 6] },
  { carriers: [1, 3], mods: [[2, 1], [4, 3], [5, 4], [6, 4]], fb: [2, 2] },
  { carriers: [1], mods: [[2, 1], [3, 1], [4, 3], [5, 1], [6, 5]], fb: [6, 6] },
  { carriers: [1], mods: [[2, 1], [3, 1], [4, 3], [5, 1], [6, 5]], fb: [2, 2] },
  { carriers: [1], mods: [[2, 1], [3, 1], [4, 1], [5, 4], [6, 5]], fb: [3, 3] },
  { carriers: [1, 4, 5], mods: [[2, 1], [3, 2], [6, 4], [6, 5]], fb: [6, 6] },
  { carriers: [1, 2, 4], mods: [[3, 1], [3, 2], [5, 4], [6, 4]], fb: [3, 3] },
  { carriers: [1, 2, 4, 5], mods: [[3, 1], [3, 2], [6, 4], [6, 5]], fb: [3, 3] },
  { carriers: [1, 3, 4, 5], mods: [[2, 1], [6, 3], [6, 4], [6, 5]], fb: [6, 6] },
  { carriers: [1, 2, 4, 5], mods: [[3, 2], [6, 4], [6, 5]], fb: [6, 6] },
  { carriers: [1, 2, 3, 4, 5], mods: [[6, 3], [6, 4], [6, 5]], fb: [6, 6] },
  { carriers: [1, 2, 3, 4, 5], mods: [[6, 4], [6, 5]], fb: [6, 6] },
  { carriers: [1, 2, 4], mods: [[3, 2], [5, 4], [6, 4]], fb: [6, 6] },
  { carriers: [1, 2, 4], mods: [[3, 2], [5, 4], [6, 4]], fb: [3, 3] },
  { carriers: [1, 3, 6], mods: [[2, 1], [4, 3], [5, 4]], fb: [5, 5] },
  { carriers: [1, 2, 3, 5], mods: [[4, 3], [6, 5]], fb: [6, 6] },
  { carriers: [1, 2, 3, 6], mods: [[4, 3], [5, 4]], fb: [5, 5] },
  { carriers: [1, 2, 3, 4, 5], mods: [[6, 5]], fb: [6, 6] },
  { carriers: [1, 2, 3, 4, 5, 6], mods: [], fb: [6, 6] },
];

// ---------------------------------------------------------------------------
// Reading the file
// ---------------------------------------------------------------------------

const VCED_SIZE = 155; // one voice, unpacked
const VMEM_SIZE = 128; // one voice, packed, in a bank of 32
const BANK_SIZE = 32 * VMEM_SIZE;

/** A single-voice dump (unpacked, 155 bytes) */
function readVced(d) {
  const ops = [];
  for (let i = 0; i < 6; i++) {
    const o = d.slice(i * 21, i * 21 + 21);
    ops[5 - i] = {
      rates: [o[0], o[1], o[2], o[3]], levels: [o[4], o[5], o[6], o[7]],
      breakPoint: o[8], leftDepth: o[9], rightDepth: o[10], leftCurve: o[11], rightCurve: o[12],
      rateScaling: o[13], ams: o[14], velocity: o[15], level: o[16],
      fixed: o[17] === 1, coarse: o[18], fine: o[19], detune: o[20],
    };
  }
  return {
    ops,
    pitchEg: { rates: [...d.slice(126, 130)], levels: [...d.slice(130, 134)] },
    algorithm: (d[134] & 31) + 1,
    feedback: d[135] & 7,
    lfo: { speed: d[137], delay: d[138], pmd: d[139], amd: d[140], sync: d[141], wave: d[142], pms: d[143] & 7 },
    transpose: d[144],
    name: nameOf(d.slice(145, 155)),
  };
}

/** One voice of a bank (packed, 128 bytes) */
function readVmem(d) {
  const ops = [];
  for (let i = 0; i < 6; i++) {
    const o = d.slice(i * 17, i * 17 + 17);
    ops[5 - i] = {
      rates: [o[0], o[1], o[2], o[3]], levels: [o[4], o[5], o[6], o[7]],
      breakPoint: o[8], leftDepth: o[9], rightDepth: o[10], leftCurve: o[11] & 3, rightCurve: (o[11] >> 2) & 3,
      rateScaling: o[12] & 7, detune: (o[12] >> 3) & 15, ams: o[13] & 3, velocity: (o[13] >> 2) & 7,
      level: o[14], fixed: (o[15] & 1) === 1, coarse: (o[15] >> 1) & 31, fine: o[16],
    };
  }
  return {
    ops,
    pitchEg: { rates: [...d.slice(102, 106)], levels: [...d.slice(106, 110)] },
    algorithm: (d[110] & 31) + 1,
    feedback: d[111] & 7,
    lfo: { speed: d[112], delay: d[113], pmd: d[114], amd: d[115], sync: d[116] & 1, wave: (d[116] >> 1) & 7, pms: (d[116] >> 4) & 7 },
    transpose: d[117],
    name: nameOf(d.slice(118, 128)),
  };
}

function nameOf(bytes) {
  return String.fromCharCode(...bytes).replace(PRINTABLE, ' ').trim();
}

/**
 * The voices in a .syx file's bytes: { voices: [...] } or { error }. Takes
 * a single-voice dump (F0 43 0n 00 01 1B ...), a 32-voice bank (F0 43 0n
 * 09 20 00 ...), or a bank's 4096 bytes with no sysex around them.
 */
export function readSysex(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length === BANK_SIZE) return { voices: bank(bytes) };
  // The first DX7 voice message in the file (a file may hold several)
  for (let at = bytes.indexOf(0xf0); at >= 0 && at < bytes.length; at = bytes.indexOf(0xf0, at + 1)) {
    if (bytes[at + 1] !== 0x43 || (bytes[at + 2] & 0xf0) !== 0) continue;
    const format = bytes[at + 3];
    const size = (bytes[at + 4] << 7) | bytes[at + 5];
    const data = bytes.subarray(at + 6, at + 6 + size);
    if (data.length < size) return { error: 'the DX7 voice data stops short' };
    if (format === 0 && size === VCED_SIZE) return { voices: [readVced(data)] };
    if (format === 9 && size === BANK_SIZE) return { voices: bank(data) };
  }
  return { error: 'no DX7 voice in it (a single voice or a 32-voice bank)' };
}

function bank(data) {
  return Array.from({ length: 32 }, (_, i) => readVmem(data.subarray(i * VMEM_SIZE, (i + 1) * VMEM_SIZE)));
}

/** Whether a file looks like sysex: its name, or its first byte */
export function isSysexFile(name, firstByte) {
  return /\.syx$/i.test(String(name || '')) || firstByte === 0xf0;
}

// ---------------------------------------------------------------------------
// The DX7's numbers as HOT MIX's
// ---------------------------------------------------------------------------

// Output and envelope levels: below 20 a table, then a step each, every
// step 0.75 dB (as Dexed scales them)
const LOW_LEVELS = [0, 5, 9, 13, 17, 20, 23, 25, 27, 29, 31, 33, 35, 37, 39, 41, 42, 43, 45, 46];
const scaled = (level) => {
  const l = Math.max(0, Math.min(99, Math.round(level)));
  return l >= 20 ? 28 + l : LOW_LEVELS[l];
};
/** A level as amplitude, 1 at 99 */
export const levelAmp = (level) => (level <= 0 ? 0 : 2 ** ((scaled(level) - 127) / 8));

/** Seconds an envelope stage of `rate` takes over its whole range (Dexed's increments) */
function fullTime(rate) {
  const q = Math.min(63, (Math.max(0, Math.min(99, rate)) * 41) >> 6);
  const perBlock = (4 + (q & 3)) * 2 ** (8 + (q >> 2));
  return (2 ** 28 / perBlock) * 64 / 44100;
}

/**
 * Milliseconds a stage takes from one level to another. The DX7 moves in
 * decibels and HOT MIX's envelopes in amplitude, so only the part that
 * can be heard counts (about 48 dB), and a straight fall in amplitude,
 * which the ear hears as longer, is made shorter; a rise goes about twice
 * as fast, as the DX7's attack does.
 */
function stageMs(rate, from, to) {
  const distance = Math.min(Math.abs(scaled(from) - scaled(to)), 64) / 127;
  const rising = to > from;
  const ms = fullTime(rate) * distance * (rising ? 0.5 : 0.6) * 1000;
  return Math.round(Math.min(ms, rising ? 10000 : 20000));
}

/** The four-rate, four-level envelope as attack, decay, sustain and release (ms, %) */
export function envelopeOf(op) {
  const [r1, r2, r3, r4] = op.rates;
  const [l1, l2, l3, l4] = op.levels;
  const peak = Math.max(l1, l2, l3);
  const peakAmp = levelAmp(peak);
  return {
    peak: peakAmp,
    attack: stageMs(r1, l4, l1),
    decay: stageMs(r2, l1, l2) + stageMs(r3, l2, l3),
    sustain: peakAmp > 0 ? Math.round((levelAmp(l3) / peakAmp) * 100) : 0,
    // (from where a key is usually let go: the sustain, or on the way down to it)
    release: stageMs(r4, Math.max(l2, l3), Math.min(l4, l3)),
  };
}

const C4_HZ = 261.6255653;

/**
 * Where an operator sits: { cents, fixed }. A ratio is cents above the
 * note; a fixed frequency is cents from c4, with the key's pitch taken
 * back out (`modulation key * -12`).
 */
export function pitchOf(op, transpose = 24) {
  const shift = (transpose - 24) * 100 + (op.detune - 7);
  if (op.fixed) {
    const hz = 10 ** (op.coarse & 3) * Math.exp(Math.LN10 * op.fine / 100);
    return { cents: Math.round(1200 * Math.log2(hz / C4_HZ)), fixed: true, hz };
  }
  const ratio = (op.coarse === 0 ? 0.5 : op.coarse) * (1 + op.fine / 100);
  return { cents: Math.round(1200 * Math.log2(ratio)) + shift, fixed: false, ratio };
}

/** An lfo speed (0..99) in Hz, as Dexed counts it */
export function lfoHz(speed) {
  let sr = speed === 0 ? 1 : (165 * speed) >> 6;
  sr *= sr < 160 ? 11 : 11 + ((sr - 160) >> 4);
  return 25190424 * sr / 2 ** 32;
}

// The most an lfo moves pitch at each pitch-modulation sensitivity, in cents
const PMS_CENTS = [0, 10, 20, 33, 55, 92, 153, 255].map(v => (v * 1200) / 255);
// How much of amd each amplitude-modulation sensitivity takes
const AMS_SHARE = [0, 0.25, 0.5, 1];
const LFO_WAVES = ['triangle', 'sawtooth', 'sawtooth', 'square', 'sine', null];

const round = (n, places = 2) => Number(n.toFixed(places));

// ---------------------------------------------------------------------------
// A voice as a document
// ---------------------------------------------------------------------------

/**
 * One voice as HOT MIX text. `source` names the file it came from (for
 * the first comment line).
 */
export function voiceToDocument(voice, { source = '' } = {}) {
  const algo = ALGORITHMS[voice.algorithm] || ALGORITHMS[1];
  const op = (n) => voice.ops[n - 1];
  const carriers = new Set(algo.carriers);

  // Only operators that are heard: carriers with a level, and modulators
  // that reach one
  const heard = new Set(algo.carriers.filter(n => op(n).level > 0));
  for (let grew = true; grew;) {
    grew = false;
    for (const [from, to] of algo.mods) {
      if (heard.has(to) && !heard.has(from) && op(from).level > 0) {
        heard.add(from);
        grew = true;
      }
    }
  }
  const sounding = [...heard].filter(n => carriers.has(n));

  const lfo = voice.lfo || {};
  const vibrato = lfo.pmd > 0 && lfo.pms > 0 ? round(PMS_CENTS[lfo.pms] * lfo.pmd / 99 / 100) : 0;
  const tremolo = (n) => (lfo.amd > 0 ? round(AMS_SHARE[op(n).ams] * lfo.amd / 99 * 0.5) : 0);
  const usesLfo = vibrato > 0 || [...heard].some(n => tremolo(n) > 0);
  const lfoName = LFO_WAVES[lfo.wave] === null ? 'wander' : 'vibrato';

  const out = [];
  const title = voice.name || 'DX7 voice';
  out.push(`# ${title}: a DX7 voice, algorithm ${voice.algorithm}${source ? `, from ${source}` : ''}`);
  out.push('');

  for (let n = 1; n <= 6; n++) {
    if (!heard.has(n)) continue;
    const o = op(n);
    const env = envelopeOf(o);
    const amp = levelAmp(o.level) * env.peak;
    const pitch = pitchOf(o, voice.transpose);
    const lines = [`oscillator op${n}`, '  wave sine'];

    // A carrier sounds, the carriers sharing the level; a modulator is
    // silent and drives the operators below it, harder at higher velocity
    // when it is velocity sensitive
    const sens = carriers.has(n) ? 0 : o.velocity / 8;
    if (carriers.has(n)) {
      lines.push(`  volume ${Math.max(1, Math.round((80 * amp) / Math.sqrt(sounding.length)))}`);
    } else {
      lines.push('  volume 0');
    }
    if (sens > 0) lines.push(`    modulation velocity * ${round(sens / (1 - sens))}`);
    if (tremolo(n) > 0) lines.push(`    modulation ${lfoName} * ${tremolo(n)}`);

    // Pitch: whole octaves past what pitch takes go into octave
    let cents = pitch.cents;
    let octave = 0;
    while (cents > 4800) { cents -= 1200; octave++; }
    while (cents < -4800) { cents += 1200; octave--; }
    if (octave) lines.push(`  octave ${Math.max(-6, Math.min(6, octave))}`);
    const note = pitch.fixed ? `# fixed ${round(pitch.hz, 1)} Hz` : `# ratio ${round(pitch.ratio, 2)}`;
    lines.push(`  pitch ${cents}  ${note}`);
    if (pitch.fixed) lines.push('    modulation key * -12');
    // Its modulators: FM, the index from their level (4 pi at 99) and envelope peak
    for (const [from, to] of algo.mods) {
      if (to !== n || !heard.has(from)) continue;
      const m = op(from);
      const index = 4 * Math.PI * levelAmp(m.level) * envelopeOf(m).peak * (1 - m.velocity / 8);
      lines.push(`    modulation op${from} * ${round(index)}`);
    }
    const [fbFrom, fbTo] = algo.fb;
    if (fbTo === n && voice.feedback > 0 && heard.has(fbFrom)) {
      const f = op(fbFrom);
      const amount = 2 * Math.PI * 2 ** (voice.feedback - 7) * levelAmp(f.level) * envelopeOf(f).peak;
      lines.push(`    modulation op${fbFrom} * ${round(amount)}  # feedback`);
    }
    if (vibrato > 0) lines.push(`    modulation ${lfoName} * ${vibrato}`);

    lines.push(`  attack ${env.attack}`, `  decay ${env.decay}`, `  sustain ${env.sustain}`, `  release ${env.release}`);
    out.push(...lines, '');
  }

  if (usesLfo) {
    const wave = LFO_WAVES[lfo.wave];
    const hz = round(Math.min(20, lfoHz(lfo.speed)));
    if (wave === null) {
      out.push(`noise ${lfoName}`, `  rate ${hz}`, '  depth 100', '');
    } else {
      // (the DX7's saw down is a sawtooth upside down)
      out.push(`lfo ${lfoName}`, `  wave ${wave}`, `  rate ${hz}`, `  depth ${lfo.wave === 1 ? -100 : 100}`, '');
    }
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

/** A voice's name for the library: its own, or the file's */
export function voiceTitle(voice, fallback = 'DX7 voice') {
  return voice.name || fallback;
}
