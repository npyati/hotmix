/**
 * More things that modulate (CL-59): random, steps, slew, an envelope's
 * delay, hold, curve and repeat, an lfo's falling and random waves, phase
 * and retrigger, and a controller's knob or pad read directly.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
  externalSource, stepValuesOf,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { sourceValue, lfoShape } from '../src/engine/modulation.js';
import { envelopeAt, scheduleEnvelope, EnvelopeTracker, bend } from '../src/engine/envelopes.js';
import { lfoCoefficients } from '../src/engine/lfo-wave.js';
import { slewFrequency } from '../src/engine/component-factory.js';
import { buildPatch } from '../src/engine/synth-patch.js';
import { encodePatch, controlIndex } from '../src/engine/dsp/patch-format.js';
import { Synth } from '../src/engine/dsp/kernel.js';
import { HELD_BASE_RATE } from '../src/engine/noise.js';
import { _setChosen } from '../src/engine/dsp/next.js';
import { fakeContext, fakeParam, manualTransport } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const lines = (...l) => l.join('\n');

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  _setChosen('classic');
});
afterEach(() => _setChosen('new'));

function parse(doc) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(doc);
  return { store, result };
}

function setup(doc) {
  const { store, result } = parse(doc);
  const ctx = fakeContext();
  const audio = new AudioEngine(ctx, store);
  audio.setTransport(manualTransport(ctx));
  audio.applySnapshot();
  return { ctx, engine: audio, store, result };
}

const clean = (doc) => {
  const { result } = parse(doc);
  expect({ errors: result.errors, warnings: result.warnings }).toEqual({ errors: [], warnings: [] });
};

describe('the language', () => {
  it('reads random, steps, slew and the new envelope and lfo lines without a mistake', () => {
    clean(lines(
      'oscillator a', '  wave sawtooth',
      '  detune 0', '    modulation wander', '    modulation melody', '    modulation vib',
      '  volume 50', '    modulation swell',
      'random wander', '  rate 1 beat', '  depth 20', '  slew 30',
      'steps melody', '  values 0 700 1200 500', '  rate 1/8', '  depth 100',
      'lfo vib', '  wave down', '  phase 90', '  retrigger off', '  rate 5', '  depth 10',
      'envelope swell', '  delay 100', '  attack 200', '  hold 50', '  decay 300', '  sustain 40',
      '  release 400', '  curve 60', '  repeat on', '  depth 30',
    ));
  });

  it('takes a knob or a pad as a modulation source, and says when the number is out of range', () => {
    clean(lines('oscillator a', '  volume 50', '    modulation cc74', '  detune 0', '    modulation pad3'));
    expect(externalSource('cc74')).toEqual({ kind: 'cc', number: 74 });
    expect(externalSource('pad3')).toEqual({ kind: 'pad', number: 3 });
    expect(externalSource('cc200')).toBe(null);
    const { result } = parse(lines('oscillator a', '  volume 50', '    modulation cc200'));
    expect(result.errors.map(e => e.message).join(' ')).toMatch(/0 to 127/);
  });

  it('checks a steps row', () => {
    const { result } = parse(lines('steps s', '  values 0 fifty 100', 'oscillator a', '  detune 0', '    modulation s'));
    expect(result.errors.map(e => e.message).join(' ')).toMatch(/numbers in order/);
    expect(stepValuesOf('0 -50 12.5')).toEqual([0, -50, 12.5]);
  });

  it('an envelope repeats with `repeat`, not `loop` (a line starting loop begins a loop)', () => {
    expect(COMPONENT_SCHEMAS.envelope.attributes.repeat.values).toEqual(['off', 'on']);
  });
});

describe('values as a note starts', () => {
  const info = (at, extra = {}) => ({ origin: 0, at, velocity: 100, midi: 60, seed: 0.5, ...extra });

  it('steps plays its row in order at the tempo, round and round', () => {
    const { store } = parse(lines('master', '  tempo 120', 'steps s', '  values 0 50 100 25', '  rate 1/8',
      'oscillator a', '  detune 0', '    modulation s'));
    // 1/8 bar at 120 bpm is 0.25 s
    const at = (t) => sourceValue(store, 's', null, info(t));
    expect([at(0), at(0.26), at(0.51), at(0.76), at(1.01)]).toEqual([0, 50, 100, 25, 0]);
  });

  it('random holds a value for each step of its rate', () => {
    const { store } = parse(lines('random r', '  rate 2', '  depth 10', 'oscillator a', '  detune 0', '    modulation r'));
    const a = sourceValue(store, 'r', null, info(0.1));
    expect(sourceValue(store, 'r', null, info(0.4))).toBe(a);
    expect(Math.abs(a)).toBeLessThanOrEqual(10);
    const later = [0.6, 1.1, 1.6, 2.1].map(t => sourceValue(store, 'r', null, info(t)));
    expect(new Set([a, ...later]).size).toBeGreaterThan(1);
  });

  it('an lfo at a phase, falling, or running freely', () => {
    const doc = (...extra) => parse(lines('lfo l', '  rate 1', '  depth 10', ...extra,
      'oscillator a', '  detune 0', '    modulation l')).store;
    expect(sourceValue(doc('  phase 90'), 'l', null, info(0))).toBeCloseTo(10);
    expect(sourceValue(doc('  wave down'), 'l', null, info(0.25))).toBeCloseTo(-5);
    // Free-running: a note started at 10.25 s joins the cycle at its top
    expect(sourceValue(doc('  retrigger off'), 'l', null, info(10.25, { origin: 10.25 }))).toBeCloseTo(10);
    expect(lfoShape('down', 0.25)).toBeCloseTo(-0.5);
  });

  it('a knob read directly counts as depth 100', () => {
    const { store } = parse(lines('oscillator a', '  volume 50', '    modulation cc74'));
    expect(sourceValue(store, 'cc74', null, info(0, { control: () => 0.5 }))).toBe(50);
  });
});

describe('the envelope shape', () => {
  const shape = { attack: 0.1, decay: 0.2, sustain: 0.5, delay: 0.05, hold: 0.1 };

  it('waits, rises, holds, falls and sustains', () => {
    expect(envelopeAt(0.04, shape)).toBe(0);
    expect(envelopeAt(0.1, shape)).toBeCloseTo(0.5);
    expect(envelopeAt(0.2, shape)).toBe(1);
    expect(envelopeAt(0.35, shape)).toBeCloseTo(0.75);
    expect(envelopeAt(2, shape)).toBe(0.5);
  });

  it('repeats from its sustain level up to the top while held', () => {
    const r = { ...shape, repeat: true };
    const period = 0.1 + 0.1 + 0.2;
    expect(envelopeAt(0.05 + period + 0.05, r)).toBeCloseTo(0.75);
    expect(envelopeAt(0.05 + 3 * period + 0.15, r)).toBe(1);
  });

  it('a curve bends each stage, keeping its ends', () => {
    expect(bend(0, 60)).toBe(0);
    expect(bend(1, 60)).toBeCloseTo(1);
    expect(bend(0.5, 60)).toBeGreaterThan(0.5);
    expect(bend(0.5, -60)).toBeLessThan(0.5);
    expect(bend(0.5, 0)).toBe(0.5);
  });

  it('is scheduled as drawn: every breakpoint on the shape, no NaN', () => {
    for (const s of [shape, { ...shape, curve: 70 }, { ...shape, repeat: true, curve: -40 }]) {
      const param = fakeParam(0);
      const tracker = new EnvelopeTracker(param);
      scheduleEnvelope(tracker, s, 1);
      for (const { t, v } of tracker.points) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeCloseTo(envelopeAt(t - 1, s), 5);
      }
      if (s.repeat) expect(tracker.points.length).toBeGreaterThan(100);
    }
  });
});

describe('the nodes', () => {
  it('an lfo with a phase or falling is drawn as a PeriodicWave at its phase', () => {
    const { ctx, engine } = setup(lines('oscillator a', '  detune 0', '    modulation l',
      'lfo l', '  wave down', '  phase 90', '  rate 2', '  depth 10'));
    engine.noteOn(60);
    const lfo = ctx.nodesOf('oscillator').find(o => o.periodicWave);
    expect(lfo.periodicWave.options.disableNormalization).toBe(true);
    const { real, imag } = lfoCoefficients('down', 0.25);
    expect(lfo.periodicWave.real).toEqual(real);
    expect(lfo.periodicWave.imag).toEqual(imag);
  });

  it('the harmonics draw the same wave the note-time reading does', () => {
    for (const wave of ['sine', 'square', 'sawtooth', 'triangle', 'down']) {
      const { real, imag } = lfoCoefficients(wave, 0.3);
      for (const p of [0.02, 0.1, 0.35, 0.6, 0.8]) {
        let v = 0;
        for (let n = 1; n < real.length; n++) {
          v += real[n] * Math.cos(2 * Math.PI * n * p) + imag[n] * Math.sin(2 * Math.PI * n * p);
        }
        // (band-limited: away from a jump, within a few percent)
        expect(v).toBeCloseTo(lfoShape(wave, p + 0.3), 1);
      }
    }
  });

  it('random and steps play held buffers at their rate', () => {
    const { ctx, engine } = setup(lines('master', '  tempo 120', 'oscillator a', '  detune 0',
      '    modulation r', '    modulation s',
      'random r', '  rate 4', '  depth 10', 'steps s', '  values 0 100', '  rate 1/4'));
    engine.noteOn(60);
    const sources = ctx.nodesOf('buffer').filter(b => b.loop);
    const rates = sources.map(b => b.playbackRate.value).sort((a, b) => a - b);
    // steps: 1/4 bar at 120 bpm = 0.5 s a value, 2 a second; random 4 a second
    expect(rates).toEqual([2 / HELD_BASE_RATE, 4 / HELD_BASE_RATE]);
    for (const b of sources) {
      expect(b.starts).toHaveLength(1);
      const data = b.buffer.getChannelData(0);
      expect(data.every(Number.isFinite)).toBe(true);
    }
  });

  it('slew smooths a modulator through a lowpass', () => {
    const { ctx, engine } = setup(lines('oscillator a', '  detune 0', '    modulation r',
      'random r', '  rate 4', '  depth 10', '  slew 100'));
    engine.noteOn(60);
    const smooth = ctx.nodesOf('biquad').find(b => b.type === 'lowpass' && b.Q.value === -3);
    expect(smooth.frequency.value).toBeCloseTo(slewFrequency(100));
    expect(slewFrequency(100)).toBeCloseTo(6.75);
  });

  it('a knob drives every note through one shared node', () => {
    const { ctx, engine } = setup(lines('oscillator a', '  volume 50', '    modulation cc74'));
    engine.setControl('cc74', 0.5);
    engine.noteOn(60);
    engine.noteOn(64);
    const knob = ctx.nodesOf('constant').find(c => c.offset.value === 0.5);
    expect(knob).toBeTruthy();
    expect(knob.connections.length).toBe(2);
    engine.setControl('cc74', 1);
    expect(knob.offset.lastTarget).toBe(1);
  });

  it('an envelope with a delay and hold schedules them', () => {
    const { ctx, engine } = setup(lines('oscillator a', '  volume 50', '    modulation e',
      'envelope e', '  delay 100', '  attack 100', '  hold 200', '  decay 100', '  sustain 50', '  depth 50'));
    engine.noteOn(60, { when: 1 });
    const shape = ctx.nodesOf('constant').find(c => c.offset.events.some(e => e[0] === 'ramp' && e[1] === 1));
    const ramps = shape.offset.events.filter(e => e[0] === 'ramp');
    expect(ramps.map(e => [e[1], +e[2].toFixed(3)])).toEqual([[0, 1.1], [1, 1.2], [1, 1.4], [0.5, 1.5]]);
  });
});

describe('the synth engine', () => {
  const patchOf = (doc) => {
    const { store } = parse(doc);
    const components = { oscillators: store.components.global.oscillators };
    return buildPatch({ store, components, scopeKey: null, env: { velocity: 100, midi: 69 } });
  };
  /** Render a patch's note a second in the Rust synth; the left channel */
  const play = (built, { before = (s) => {} } = {}) => {
    const synth = new Synth(48000, 7);
    synth.setEncodedPatch(encodePatch(built.patch), 0);
    before(synth);
    synth.noteOn(1, 440, { velocity: 100, midi: 69 });
    const l = new Float32Array(48000);
    const r = new Float32Array(48000);
    synth.render(l, r);
    synth.free();
    return l;
  };
  const finite = (x) => x.every(Number.isFinite);

  it('plays every new modulator itself, with no NaN', () => {
    for (const mod of [
      ['random r', '  rate 2', '  depth 50'], ['steps r', '  values 0 100 50', '  rate 1/8'],
      ['lfo r', '  wave down'], ['lfo r', '  wave random', '  rate 3'], ['lfo r', '  phase 90', '  retrigger off'],
      ['envelope r', '  delay 50', '  hold 50', '  curve 50', '  repeat on'], ['noise r', '  slew 50'],
    ]) {
      const built = patchOf(lines('oscillator a', '  detune 0', '    modulation r', ...mod));
      expect(built).not.toBe(null);
      expect(finite(play(built))).toBe(true);
    }
  });

  it('a steps row reaches the synth in order', () => {
    const built = patchOf(lines('master', '  tempo 120', 'oscillator a', '  detune 0', '    modulation s',
      'steps s', '  values 0 1200', '  rate 1/4'));
    expect(built.patch.modulators[0]).toMatchObject({ kind: 'steps', rate: 2, values: [0, 1200] });
    const data = encodePatch(built.patch);
    expect(data[6]).toBe(1); // the extension follows
    expect([...data.slice(-2)]).toEqual([0, 1200]);
  });

  it('a knob read directly reaches the synth', () => {
    const built = patchOf(lines('oscillator a', '  detune 0', '    modulation cc74 * 12'));
    expect(built.patch.modulators[0]).toEqual({ kind: 'control', source: 'cc74' });
    expect(controlIndex('cc74')).toBe(74);
    expect(controlIndex('pad1')).toBe(128);
    const up = play(built, { before: (s) => s.setControl(74, 1) });
    const still = play(built);
    // An octave up (12 x 100 cents): twice the zero crossings
    const crossings = (x) => x.reduce((n, v, i) => n + (i && x[i - 1] <= 0 && v > 0 ? 1 : 0), 0);
    expect(crossings(up) / crossings(still)).toBeCloseTo(2, 1);
  });
});

describe('with FM (CL-58)', () => {
  it('an FM link and a steps modulator play together through the Rust synth', () => {
    const { store, result } = parse(lines(
      'master', '  tempo 120',
      'oscillator carrier', '  wave sine', '  volume 50',
      '  pitch 0', '    modulation op2 * 2', '    modulation tune',
      'oscillator op2', '  wave sine', '  volume 0', '  detune 0', '    modulation wob',
      'steps tune', '  values 0 1200', '  rate 1/4',
      'lfo wob', '  wave down', '  rate 3', '  depth 5',
    ));
    expect(result.errors).toEqual([]);
    const components = { oscillators: store.components.global.oscillators };
    const built = buildPatch({ store, components, scopeKey: null, env: { velocity: 100, midi: 69 } });
    expect(built).not.toBe(null);
    expect(built.patch.routes.some(r => r.from === 'oscillator')).toBe(true);
    expect(built.patch.modulators.map(m => m.kind).sort()).toEqual(['lfo', 'steps']);
    const data = encodePatch(built.patch);
    expect(data[6]).toBe(1);
    // The steps row is last, after the oscillator routes
    expect([...data.slice(-2)]).toEqual([0, 1200]);
    const synth = new Synth(48000, 7);
    synth.setEncodedPatch(data, 0);
    synth.noteOn(1, 220, { velocity: 100, midi: 57 });
    const l = new Float32Array(48000);
    const r = new Float32Array(48000);
    synth.render(l, r);
    synth.free();
    expect(l.every(Number.isFinite)).toBe(true);
    expect(Math.max(...l.map(Math.abs))).toBeGreaterThan(0.05);
  });
});
