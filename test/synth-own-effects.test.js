/**
 * An oscillator's own effects on the Rust synth (CL-46): distortion, pan,
 * filters and crush run per note inside the synth, after the envelope and
 * before the volume, as the browser's nodes run them (osc-effects.js and
 * voice.js: osc -> filter -> envelope -> effects -> volume). The browser's
 * new engine runs the distortion and crush in the same Rust processors
 * (hotmix-drive, hotmix-crush), so the synth's note must be the plain
 * note through those processors, sample for sample.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { SynthVoice } from '../src/engine/synth-voice.js';
import { Voice } from '../src/engine/voice.js';
import { buildPatch, VOICE_FX } from '../src/engine/synth-patch.js';
import { Synth, Drive, Crush } from '../src/engine/dsp/kernel.js';
import { _markLoaded, _setChosen } from '../src/engine/dsp/next.js';
import { fakeContext, manualTransport, installFakeWorklet } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const SR = 48000;
const N = 9600;

let uninstall;
beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  uninstall = installFakeWorklet();
});
afterAll(() => {
  uninstall();
  _setChosen('synth');
  vi.restoreAllMocks();
});

function parse(doc) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(doc.join('\n'));
  return { store, result };
}

function patchOf(doc) {
  const { store, result } = parse(doc);
  expect(result.errors).toEqual([]);
  const ctx = fakeContext();
  const engine = new AudioEngine(ctx, store);
  const { components } = engine._componentsForNote('note_a3', null);
  return buildPatch({ store, components, scopeKey: 'note_a3', env: { velocity: 127, midi: 57 } });
}

/** The patch played for a held note at 220 Hz, no drift */
function render(built) {
  const synth = new Synth(SR, 1);
  synth.setPatch({ ...built.patch, drift: 0 }, 0);
  synth.noteOn(1, 220, { frame: 0 });
  const l = new Float32Array(N);
  const r = new Float32Array(N);
  synth.render(l, r);
  synth.free();
  return { l, r };
}

const HELD = ['master', '  attack 0', '  decay 0', '  sustain 100', '  release 50'];

describe('An oscillator\'s own effects on the Rust synth', () => {
  it('distortion: the plain note through the browser\'s own drive, then the volume', () => {
    // (at full volume, the plain note is what reaches the effect)
    const plain = render(patchOf(['oscillator tone', '  wave sawtooth', '  volume 100', ...HELD]));
    const built = patchOf(['oscillator tone', '  wave sawtooth', '  volume 40', '  effect grit', 'distortion grit', '  amount 55', ...HELD]);
    expect(built.patch.oscillators[0].effects).toEqual([{ kind: 'distortion', amount: 55, mix: 100 }]);
    const wet = render(built);
    const drive = new Drive();
    const want = new Float32Array(N);
    drive.process(plain.l, want, 55);
    drive.free?.();
    let worst = 0;
    for (let i = 0; i < N; i++) worst = Math.max(worst, Math.abs(wet.l[i] - want[i] * 0.4));
    expect(worst).toBeLessThan(1e-5);
    expect([...wet.r]).toEqual([...wet.l]); // one oscillator, no copies: one channel
  });

  it('crush: the plain note through the browser\'s own crusher', () => {
    const plain = render(patchOf(['oscillator tone', '  wave sine', '  volume 100', ...HELD]));
    const wet = render(patchOf(['oscillator tone', '  wave sine', '  volume 100', '  effect lofi', 'crush lofi', '  bits 5', '  rate 8000', ...HELD]));
    const crush = new Crush(SR);
    const want = new Float32Array(N);
    crush.process(plain.l, want, 5, 8000);
    let worst = 0;
    for (let i = 0; i < N; i++) worst = Math.max(worst, Math.abs(wet.l[i] - want[i]));
    expect(worst).toBeLessThan(1e-5);
  });

  it('pan: one oscillator is placed as a mono sound is, equal power', () => {
    const plain = render(patchOf(['oscillator tone', '  wave sine', ...HELD]));
    const panned = render(patchOf(['oscillator tone', '  wave sine', '  effect side', 'pan side', '  position 60', ...HELD]));
    const x = ((0.6 + 1) / 2) * Math.PI / 2;
    for (let i = 0; i < N; i += 97) {
      expect(panned.l[i]).toBeCloseTo(plain.l[i] * Math.cos(x), 5);
      expect(panned.r[i]).toBeCloseTo(plain.l[i] * Math.sin(x), 5);
    }
  });

  it('a lowpass of its own darkens the note; its band reaches the synth as centre and Q', () => {
    const built = patchOf(['oscillator tone', '  wave sawtooth', '  effect dark', 'lowpass dark', '  frequency 400', ...HELD]);
    expect(built.patch.oscillators[0].effects[0]).toMatchObject({ kind: 'filter', mode: 'lowpass', cutoff: 400 });
    const band = patchOf(['oscillator tone', '  wave sawtooth', '  effect thin', 'bandpass thin', '  low 400', '  high 1600', ...HELD]);
    expect(band.patch.oscillators[0].effects[0]).toMatchObject({ kind: 'filter', mode: 'bandpass', cutoff: 800 });
    const plain = render(patchOf(['oscillator tone', '  wave sawtooth', ...HELD]));
    const dark = render(built);
    const rough = (x) => {
      let d = 0;
      let e = 0;
      for (let i = 4800; i < N; i++) { d += (x[i] - x[i - 1]) ** 2; e += x[i] ** 2; }
      return d / e;
    };
    expect(rough(dark.l)).toBeLessThan(0.2 * rough(plain.l));
  });

  it('effects in order: distortion then pan', () => {
    const built = patchOf(['oscillator tone', '  wave sine', '  effect grit side', 'distortion grit', '  amount 30', 'pan side', '  position -100', ...HELD]);
    expect(built.patch.oscillators[0].effects.map(e => e.kind)).toEqual(['distortion', 'pan']);
    const { l, r } = render(built);
    expect(Math.max(...r.map(Math.abs))).toBeLessThan(1e-6); // hard left
    expect(Math.max(...l.map(Math.abs))).toBeGreaterThan(0.1);
  });

  it('what it can\'t run yet stays on browser voices: a chorus, a modulated setting, too many', () => {
    expect(patchOf(['oscillator tone', '  wave sine', '  effect wide', 'chorus wide'])).toBeNull();
    expect(patchOf(['lfo wob', '  rate 3', 'oscillator tone', '  wave sine', '  effect side', 'pan side', '  position 0',
      '    modulation wob'])).toBeNull();
    const many = ['pan a', 'pan b', 'pan c', 'pan d'];
    expect(patchOf(['oscillator tone', '  wave sine', '  effect a b c d', ...many])).toBeNull();
    expect(VOICE_FX).toBe(4);
  });

  it('in the engine: a note with a distortion of its own is a synth note, not browser nodes', () => {
    _setChosen('synth');
    const { store } = parse(['oscillator', '  wave sawtooth', '  distortion 30']);
    const ctx = fakeContext();
    _markLoaded(ctx);
    const engine = new AudioEngine(ctx, store);
    engine.setTransport(manualTransport(ctx));
    engine.applySnapshot();
    engine.noteOn(60, { velocity: 100 });
    const [voice] = [...engine.voices.values()];
    expect(voice).toBeInstanceOf(SynthVoice);
    expect(voice).not.toBeInstanceOf(Voice);
  });

  it('every effect at once: no NaN, and the release dies away', () => {
    const built = patchOf([...HELD, 'oscillator', '  wave sawtooth', '  effect grit dark wide',
      'distortion grit', '  amount 80', 'lowpass dark', '  frequency 900', 'pan wide', '  position 40']);
    expect(built).not.toBeNull();
    const synth = new Synth(SR, 1);
    synth.setPatch({ ...built.patch, drift: 0 }, 0);
    synth.noteOn(1, 220, { frame: 0 });
    const l = new Float32Array(SR), r = new Float32Array(SR);
    for (let k = 0; k < SR; k += 128) {
      if (k === 4800 - 4800 % 128) synth.noteOff(1, 4800);
      synth.render(l.subarray(k, k + 128), r.subarray(k, k + 128));
    }
    expect([...l, ...r].some(Number.isNaN)).toBe(false);
    const rms = (x, a, b) => Math.sqrt(x.slice(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
    expect(rms(r, 2400, 4800)).toBeGreaterThan(0.05);
    expect(rms(l, SR - 4800, SR) + rms(r, SR - 4800, SR)).toBeLessThan(1e-4);
    expect(synth.active).toBe(0);
    synth.free();
  });
});
