/**
 * The synth's patch in its flat form (dsp/PATCH.md), and a note's own
 * note-time values. Plain JavaScript with no WebAssembly, so the page can
 * describe sounds without loading the synth itself.
 */
const WAVES = { sine: 0, square: 1, sawtooth: 2, triangle: 3, pulse: 4, noise: 5 };
const PINK_NOISE = 6;
const MODES = { lowpass: 0, highpass: 1, bandpass: 2, notch: 3 };
const MOD_KINDS = {
  lfo: 0, noise: 1, envelope: 2, velocity: 3, key: 4, bend: 5, pressure: 6, random: 7, steps: 8, control: 9,
};
const LFO_WAVES = { sine: 0, square: 1, sawtooth: 2, triangle: 3, down: 4, random: 5 };
const MOD_EXT_FIELDS = 8;
/** An oscillator's own effects (the effects extension, dsp/PATCH.md) */
export const SYNTH_MAX_FX = 3;
const FX_FIELDS = 4;
const FX_KINDS = { distortion: 0, pan: 1, filter: 2, crush: 3 };
/** The kinds with room for five values: each one's number, and its settings as the language names them, in the order the synth reads them */
const FX_WIDE_FIELDS = 6;
const FX_WIDE = {
  chorus: [4, ['rate', 'depth', 'mix']],
  flanger: [5, ['rate', 'depth', 'mix']],
  phaser: [6, ['rate', 'depth', 'mix']],
  eq: [7, ['low', 'mid', 'high', 'tilt']],
  tape: [8, ['wobble', 'flutter', 'hiss', 'saturation']],
  shift: [9, ['pitch', 'mix']],
  compressor: [10, ['threshold', 'ratio', 'knee', 'attack', 'release']],
};
/** The settings the synth reads of one of those effects, or null for another kind */
export const effectSettings = (kind) => (Object.hasOwn(FX_WIDE, kind) ? FX_WIDE[kind][1] : null);
/** Values a steps modulator holds at most */
export const SYNTH_MAX_STEPS = 64;

/** A control's index in the synth: cc 0..127, pad n at 127 + n, knob n at 191 + n, slider n at 255 + n, wheel 320, a phone's tilt 321 and lean 322; null for any other name */
export function controlIndex(name) {
  const single = { wheel: 320, tilt: 321, lean: 322 }[String(name)];
  if (single) return single;
  const m = /^(cc|pad|knob|slider)(\d+)$/.exec(String(name));
  if (!m) return null;
  const n = parseInt(m[2], 10);
  if (m[1] === 'cc') return n <= 127 ? n : null;
  if (n < 1 || n > 64) return null;
  return { pad: 127, knob: 191, slider: 255 }[m[1]] + n;
}

/** Whether a modulator needs the extension (dsp/PATCH.md): anything past the first form */
function extended(m) {
  return ['random', 'steps', 'control'].includes(m.kind) || m.wave === 'down' || m.wave === 'random'
    || !!(m.slew || m.phase || m.free || m.delay || m.hold || m.curve || m.repeat);
}
const UNITS = { absolute: 0, cents: 1, percentage: 2, frequency: 3, steps: 4 };
export const OSC_PARAMS = { detune: 0, volume: 1, cutoff: 2, resonance: 3, spread: 4, width: 5, duty: 6, sync: 7 };
export const MOD_PARAMS = { rate: 0, depth: 1 };
const PATCH_HEADER = 8;
const OSC_FIELDS = 16;
const MOD_FIELDS = 8;
const ROUTE_FIELDS = 8;

/** The synth's limits and the per-note values it takes (dsp/PATCH.md) */
export const SYNTH_MAX_OSCS = 8;
export const SYNTH_MAX_PATCHES = 32;
export const SYNTH_MAX_SAMPLES = 64;
export const OVERRIDE_FIELDS = 6;
const OVERRIDE_NAMES = ['octave', 'attack', 'decay', 'sustain', 'release', 'unison'];

/**
 * A note's own note-time values, per oscillator: [{ octave, attack, decay,
 * sustain, release, unison }] (seconds, sustain 0..1), each optional; what
 * is left out is the patch's
 */
export function encodeOverrides(list) {
  const data = new Float32Array(Math.min(list.length, SYNTH_MAX_OSCS) * OVERRIDE_FIELDS).fill(NaN);
  list.slice(0, SYNTH_MAX_OSCS).forEach((o, i) => {
    OVERRIDE_NAMES.forEach((name, f) => {
      if (o && Number.isFinite(o[name])) data[i * OVERRIDE_FIELDS + f] = o[name];
    });
  });
  return data;
}

/** A patch object (dsp/PATCH.md) in the flat form the Rust synth reads */
export function encodePatch(patch) {
  const oscs = patch.oscillators || [];
  const mods = patch.modulators || [];
  // Routes from an oscillator (audio rate: FM, ring, sync) go last, so a
  // modulator's route keeps its index for setParam
  const fromOsc = (r) => r.from === 'oscillator';
  const routes = [...(patch.routes || []).filter(r => !fromOsc(r)), ...(patch.routes || []).filter(fromOsc)];
  // The modulator extension follows all the routes when any modulator needs it
  const ext = mods.some(extended);
  const steps = ext ? mods.filter(m => m.kind === 'steps').reduce((n, m) => n + Math.min(SYNTH_MAX_STEPS, (m.values || []).length), 0) : 0;
  // The effects extension follows when any oscillator has effects of its own
  const fx = oscs.some(o => o.effects?.length);
  const fxOf = (o) => (o.effects || []).slice(0, SYNTH_MAX_FX);
  const fxFields = (e) => (effectSettings(e.kind) ? FX_WIDE_FIELDS : FX_FIELDS);
  const fxLength = fx ? oscs.reduce((n, o) => n + 1 + fxOf(o).reduce((m, e) => m + fxFields(e), 0), 0) : 0;
  const data = new Float32Array(PATCH_HEADER + oscs.length * OSC_FIELDS + mods.length * MOD_FIELDS + routes.length * ROUTE_FIELDS
    + (ext ? mods.length * MOD_EXT_FIELDS + steps : 0) + fxLength);
  data.set([1, oscs.length, mods.length, routes.length, patch.drift ?? 0, patch.bendRange ?? 0, ext ? 1 : 0, fx ? 1 : 0]);
  let at = PATCH_HEADER;
  const env = (e = {}) => [e.attack ?? 0, e.decay ?? 0, e.sustain ?? 1, e.release ?? 0];
  for (const o of oscs) {
    const f = o.filter;
    data.set([
      o.wave === 'noise' && o.color === 'pink' ? PINK_NOISE : (WAVES[o.wave] ?? 0), o.octave ?? 0, o.detune ?? 0, o.volume ?? 100,
      o.unison ?? 1, o.spread ?? 20, o.width ?? 100,
      f ? (MODES[f.mode] ?? 0) : -1, f?.cutoff ?? 20000, f?.resonance ?? 0,
      ...env(o.envelope),
      // A sample oscillator: its slot + 1 (0: not loaded), and 1 (+2 looped);
      // a wave: field 14 is a pulse's duty
      o.sample ? (Number.isInteger(o.sample.slot) ? o.sample.slot + 1 : 0) : (o.duty ?? 50),
      o.sample ? 1 + (o.sample.loop ? 2 : 0) : 0,
    ], at);
    at += OSC_FIELDS;
  }
  for (const m of mods) {
    if (!(m.kind in MOD_KINDS)) throw new Error(`unknown modulator kind: ${m.kind}`);
    const which = m.kind === 'control' ? (controlIndex(m.source) ?? 0) : (LFO_WAVES[m.wave] ?? 0);
    data.set([MOD_KINDS[m.kind], which, m.rate ?? 0, m.depth ?? 100,
      ...(m.kind === 'envelope' ? env(m) : [0, 0, 0, 0])], at);
    at += MOD_FIELDS;
  }
  for (const r of routes) {
    const t = r.target || {};
    const toOsc = t.oscillator !== undefined;
    data.set([
      r.source, toOsc ? 0 : 1, toOsc ? t.oscillator : t.modulator,
      toOsc ? (OSC_PARAMS[t.param] ?? 0) : (MOD_PARAMS[t.param] ?? 0),
      UNITS[r.unit] ?? 0, r.amount ?? 1, fromOsc(r) ? 1 : 0,
    ], at);
    at += ROUTE_FIELDS;
  }
  if (ext) {
    for (const m of mods) {
      data.set([m.slew ?? 0, m.phase ?? 0, m.free ? 0 : 1, m.delay ?? 0, m.hold ?? 0, m.curve ?? 0, m.repeat ? 1 : 0,
        m.kind === 'steps' ? Math.min(SYNTH_MAX_STEPS, (m.values || []).length) : 0], at);
      at += MOD_EXT_FIELDS;
    }
    for (const m of mods) {
      if (m.kind !== 'steps') continue;
      const values = (m.values || []).slice(0, SYNTH_MAX_STEPS);
      data.set(values, at);
      at += values.length;
    }
  }
  if (fx) {
    // Each oscillator: how many, then each [kind, three values]:
    // distortion [amount, mix %], pan [position], filter [mode, cutoff, resonance], crush [bits, rate, mix %];
    // or, for the wide kinds, [kind, five values]
    for (const o of oscs) {
      data[at++] = fxOf(o).length;
      for (const e of fxOf(o)) {
        const settings = effectSettings(e.kind);
        if (settings) {
          data.set([FX_WIDE[e.kind][0], ...settings.map(name => e[name] ?? 0)], at);
          at += FX_WIDE_FIELDS;
          continue;
        }
        const values = e.kind === 'filter' ? [MODES[e.mode] ?? 0, e.cutoff ?? 20000, e.resonance ?? 0]
          : e.kind === 'pan' ? [e.position ?? 0, 0, 0]
            : e.kind === 'crush' ? [e.bits ?? 8, e.rate ?? 12000, e.mix ?? 100]
              : [e.amount ?? 25, e.mix ?? 100, 0];
        data.set([FX_KINDS[e.kind] ?? 0, ...values], at);
        at += FX_FIELDS;
      }
    }
  }
  return data;
}
