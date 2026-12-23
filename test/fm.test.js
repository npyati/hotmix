/**
 * CL-58: oscillators that drive each other (FM under pitch, ring under
 * volume, `sync`), and noise you can hear (`wave noise`, `wave noise pink`)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { buildPatch } from '../src/engine/synth-patch.js';
import { readWave } from '../src/dsl/wave-shape.js';
import { Synth, encodePatch } from '../src/engine/dsp/kernel.js';
import { _markLoaded, _setChosen } from '../src/engine/dsp/next.js';
import { fakeContext, manualTransport, installFakeWorklet } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const lines = (...l) => l.join('\n');
const SR = 48000;

let uninstall;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  uninstall = installFakeWorklet();
});
afterEach(() => {
  uninstall();
  _setChosen('new');
});

function parse(doc) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(doc);
  return { store, result };
}

function patchOf(doc) {
  const { store, result } = parse(doc);
  return { result, built: buildPatch({ store, components: store.components.global, scopeKey: null, env: { velocity: 127, midi: 60 } }) };
}

const FM = lines(
  'oscillator carrier',
  '  wave sine',
  '  volume 80',
  '  pitch 0',
  '    modulation op2 * 3',
  '',
  'oscillator op2',
  '  wave sine',
  '  volume 0',
  '  pitch 1200',
);

describe('the language', () => {
  it('takes an oscillator under pitch, detune and volume, and nowhere else', () => {
    expect(parse(FM).result.errors).toEqual([]);
    const ring = FM.replace('  pitch 0\n    modulation op2 * 3', '  volume 80\n    modulation op2');
    expect(parse(ring.replace('  volume 80\n  volume 80', '  volume 80')).result.errors).toEqual([]);
    const cutoff = lines(FM, '', 'lowpass tone', '  frequency 800', '    modulation op2');
    const { result } = parse(cutoff);
    expect(result.errors.map(e => e.message).join()).toMatch(/oscillator can drive only an oscillator's pitch or detune \(FM\) or its volume/);
  });

  it('lets an oscillator drive itself (feedback) or one that drives it', () => {
    const doc = lines(
      'oscillator a',
      '  pitch 0',
      '    modulation a * 1.5',
      '    modulation b',
      'oscillator b',
      '  volume 0',
      '  pitch 0',
      '    modulation a',
    );
    expect(parse(doc).result.errors).toEqual([]);
  });

  it('reads `sync` as another oscillator, and `wave noise` with its colour', () => {
    const doc = lines(
      'oscillator lead', '  wave sawtooth', '  sync base', '  pitch 700',
      'oscillator base', '  volume 0',
      'oscillator hiss', '  wave noise pink', '  volume 20',
    );
    expect(parse(doc).result.errors).toEqual([]);
    expect(parse(lines('oscillator a', '  sync tone', 'lowpass tone')).result.errors.length).toBe(1);
    expect(readWave('noise')).toEqual({ kind: 'noise', color: 'white' });
    expect(readWave('noise pink')).toEqual({ kind: 'noise', color: 'pink' });
    expect(readWave('noise blue').error).toMatch(/noise pink/);
    // `color` stays the section's colour
    expect(parse(lines('oscillator hiss', '  wave noise', '  color pink')).result.errors).toEqual([]);
  });
});

describe('the patch', () => {
  it('routes an oscillator under pitch as FM and under volume as ring, last', () => {
    const doc = lines(FM, '  volume 0', '    modulation wobble', '', 'lfo wobble',
      '', 'oscillator ringer', '  volume 50', '    modulation op2 * 0.5');
    const { result, built } = patchOf(doc.replace('  pitch 1200\n  volume 0', '  pitch 1200'));
    expect(result.errors).toEqual([]);
    const { routes } = built.patch;
    expect(routes).toContainEqual({ source: 1, target: { oscillator: 0, param: 'detune' }, unit: 'absolute', amount: 3, from: 'oscillator' });
    expect(routes).toContainEqual({ source: 1, target: { oscillator: 2, param: 'volume' }, unit: 'absolute', amount: 0.5, from: 'oscillator' });
    // In the flat form, oscillator routes come after the modulators' with field 6 set
    const data = encodePatch(built.patch);
    const at = 8 + 3 * 16 + built.patch.modulators.length * 8;
    const flags = [];
    for (let r = 0; r < routes.length; r++) flags.push(data[at + r * 8 + 6]);
    expect(flags).toEqual([...flags].sort());
    expect(flags.filter(f => f === 1).length).toBe(2);
  });

  it('routes sync, and plays noise as noise', () => {
    const { built } = patchOf(lines(
      'oscillator lead', '  wave sawtooth', '  sync base',
      'oscillator base', '  volume 0',
      'oscillator hiss', '  wave noise pink',
    ));
    expect(built.patch.routes).toEqual([{ source: 1, target: { oscillator: 0, param: 'sync' }, unit: 'absolute', amount: 1, from: 'oscillator' }]);
    expect(built.patch.oscillators[2]).toMatchObject({ wave: 'noise', color: 'pink' });
    const data = encodePatch(built.patch);
    expect(data[8 + 2 * 16]).toBe(6);
    expect(data[8 + 3 * 16 + 3]).toBe(7); // the sync param
  });

  it('an oscillator that does not sound in this part drives nothing', () => {
    const { built } = patchOf(FM.replace('  volume 0', '  volume 0\n  part bass'));
    expect(built.patch.routes).toEqual([]);
  });
});

describe('the synth plays it', () => {
  const play = (patch, n = 9600) => {
    const synth = new Synth(SR);
    synth.setPatch(patch);
    synth.noteOn(1, 220, { frame: 0 });
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    synth.render(l, r);
    synth.free();
    return l;
  };

  it('FM from the document matches phase modulation', () => {
    const { built } = patchOf(FM.replace('  pitch 1200', '  pitch 0'));
    const patch = { ...built.patch, drift: 0 };
    patch.oscillators = patch.oscillators.map(o => ({ ...o, envelope: { attack: 0, decay: 0, sustain: 1, release: 0.1 } }));
    const y = play(patch);
    for (let n = 2000; n < 9600; n += 37) {
      const ph = (n * 220 / SR) % 1;
      const want = 0.8 * Math.sin(2 * Math.PI * ph + 3 * Math.sin(2 * Math.PI * ph));
      expect(Math.abs(y[n] - want)).toBeLessThan(2e-3);
    }
  });

  it('a modulator at volume 0 is silent on its own', () => {
    const { built } = patchOf(FM);
    const alone = { ...built.patch, routes: [], oscillators: [{ ...built.patch.oscillators[1] }] };
    expect(play(alone).every(v => v === 0)).toBe(true);
  });
});

describe('the browser engines', () => {
  it('play `wave noise` from a looped buffer and ignore oscillator sources', () => {
    _setChosen('new');
    const { store } = parse(lines(FM, '', 'oscillator hiss', '  wave noise', '  volume 20'));
    const ctx = fakeContext();
    _markLoaded(ctx);
    const audio = new AudioEngine(ctx, store);
    audio.setTransport(manualTransport(ctx));
    audio.applySnapshot();
    expect(() => audio.noteOn(60, 0.5)).not.toThrow();
    expect(console.warn).not.toHaveBeenCalledWith(expect.stringContaining('No modulator builder'));
  });
});
