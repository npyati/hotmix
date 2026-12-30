/**
 * More effects (CL-61): chorus, flanger, phaser, crush, eq, tape and
 * shift, and freeze on delay and reverb. Each is a component like the
 * others; every number of every one takes a modulation line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { tapeLevel } from '../src/engine/component-factory.js';
import { _markLoaded, _setChosen } from '../src/engine/dsp/next.js';
import { fakeContext, manualTransport, installFakeWorklet } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const lines = (...l) => l.join('\n');
const EFFECTS = ['chorus', 'flanger', 'phaser', 'crush', 'eq', 'tape', 'shift'];
const NUMERIC = new Set(['number', 'integer', 'percentage', 'time_ms', 'frequency']);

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

function setup(doc, { engine = 'new', loaded = true } = {}) {
  _setChosen(engine);
  const store = new InstanceStore();
  const parser = new Parser(SCHEMAS, store);
  const result = parser.parse(doc);
  const ctx = fakeContext();
  if (loaded) _markLoaded(ctx);
  const audio = new AudioEngine(ctx, store);
  audio.setTransport(manualTransport(ctx));
  audio.applySnapshot();
  const reparse = (text) => {
    parser.parse(text);
    return audio.applySnapshot();
  };
  return { ctx, engine: audio, result, reparse };
}

const allParamsFinite = (ctx) => {
  for (const node of ctx.created) {
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object' && 'events' in value && 'value' in value) {
        expect(Number.isFinite(value.value)).toBe(true);
        for (const e of value.events) expect(e.slice(1).every(Number.isFinite)).toBe(true);
      }
    }
    for (const p of node.parameters?.values?.() || []) expect(Number.isFinite(p.value)).toBe(true);
  }
};

describe('each effect', () => {
  for (const type of EFFECTS) {
    it(`${type}: on master and on an oscillator, parsing clean, its numbers finite`, () => {
      for (const where of ['master', 'osc']) {
        const doc = lines('oscillator a', '  wave sawtooth', ...(where === 'osc' ? ['  effect fx'] : []),
          `${type} fx`, ...(where === 'master' ? ['master', '  effect fx'] : []));
        for (const engine of ['new', 'classic']) {
          const { ctx, engine: audio, result } = setup(doc, { engine });
          expect({ errors: result.errors, warnings: result.warnings }).toEqual({ errors: [], warnings: [] });
          audio.noteOn(60);
          allParamsFinite(ctx);
        }
      }
    });

    it(`${type}: every number takes a modulation, connected live`, () => {
      const attrs = Object.entries(COMPONENT_SCHEMAS[type].attributes)
        .filter(([, a]) => NUMERIC.has(a.type))
        .map(([name]) => name);
      expect(attrs.length).toBeGreaterThan(0);
      for (const attr of attrs) {
        const doc = lines('oscillator a', `${type} fx`, `  ${attr} ${COMPONENT_SCHEMAS[type].attributes[attr].default ?? 0}`,
          '    modulation wob', 'lfo wob', '  rate 1', '  depth 10', 'master', '  effect fx');
        const { engine, result } = setup(doc);
        expect(result.errors).toEqual([]);
        const fx = engine.busProcessors.find(p => p.name === 'fx').processor;
        expect({ attr, modulated: fx.modulators.length }).toEqual({ attr, modulated: 1 });
      }
    });
  }
});

describe('the sound of each', () => {
  it('chorus and flanger sway two delays in opposite directions', () => {
    const { ctx } = setup(lines('oscillator a', 'chorus c', '  depth 50', 'master', '  effect c'));
    const delays = ctx.nodesOf('delay');
    expect(delays).toHaveLength(2);
    const swings = ctx.nodesOf('gain').filter(g => g.connections.some(c => delays.some(d => d.delayTime === c)));
    expect(swings.map(g => g.gain.value).sort()).toEqual([-0.004, 0.004]);
  });

  it('phaser sweeps four allpass stages', () => {
    const { ctx } = setup(lines('oscillator a', 'phaser p', 'master', '  effect p'));
    expect(ctx.nodesOf('biquad').filter(b => b.type === 'allpass')).toHaveLength(4);
  });

  it('eq turns its bands up or down, and a tilt moves both ends', () => {
    const { ctx, reparse } = setup(lines('oscillator a', 'eq e', '  low 6', '  high -3', '  tilt 4', 'master', '  effect e'));
    const shelf = ctx.nodesOf('biquad').filter(b => b.type === 'lowshelf' || b.type === 'highshelf');
    expect(shelf.map(b => [b.type, b.frequency.value, b.gain.value])).toEqual([
      ['lowshelf', 200, 6], ['highshelf', 4000, -3], ['lowshelf', 1000, -2], ['highshelf', 1000, 2],
    ]);
    reparse(lines('oscillator a', 'eq e', '  low 6', '  high -3', '  tilt -4', 'master', '  effect e'));
    expect(shelf[3].gain.lastTarget).toBe(-2);
    expect(shelf[2].gain.lastTarget).toBe(2);
  });

  it('crush and shift are HOT MIX\'s own processors, in either engine once loaded', () => {
    for (const engine of ['new', 'classic']) {
      const { ctx } = setup(lines('oscillator a', 'crush c', '  bits 4', 'shift s', '  pitch -1200', 'master', '  effect c s'), { engine });
      expect(ctx.created.find(n => n.kind === 'worklet:hotmix-crush').parameters.get('bits').value).toBe(4);
      expect(ctx.created.find(n => n.kind === 'worklet:hotmix-shift').parameters.get('pitch').value).toBe(-1200);
    }
    // Before the worklet: the bits by a waveshaper, the shift silent
    const { ctx } = setup(lines('oscillator a', 'crush c', 'master', '  effect c'), { loaded: false });
    expect(ctx.nodesOf('waveshaper')).toHaveLength(1);
  });

  it('tape changes the colour, not the volume: a sound at half of full scale stays within 1.5 dB at any saturation', () => {
    const rms = (f) => Math.sqrt(Array.from({ length: 1000 }, (_, i) => f(i / 500 - 1) ** 2).reduce((a, b) => a + b) / 1000);
    for (const saturation of [0, 10, 30, 50, 75, 100]) {
      const taped = rms(x => Math.tanh(x * 0.5 * (1 + 0.05 * saturation)) * tapeLevel(saturation));
      expect(Math.abs(20 * Math.log10(taped / rms(x => x * 0.5)))).toBeLessThan(1.5);
    }
    // ...and that is the level the effect is built with
    const { ctx } = setup(lines('oscillator a', 'tape t', '  saturation 60', 'master', '  effect t'));
    const shaper = ctx.nodesOf('waveshaper')[0];
    expect(shaper.connections[0].gain.value).toBeCloseTo(tapeLevel(60), 6);
  });

  it('tape wobbles, flutters, hisses and saturates', () => {
    const { ctx } = setup(lines('oscillator a', 'tape t', '  hiss 50', 'master', '  effect t'));
    const loops = ctx.nodesOf('buffer').filter(b => b.loop);
    expect(loops).toHaveLength(1); // the hiss
    expect(ctx.nodesOf('oscillator').filter(o => o.starts.length).length).toBeGreaterThanOrEqual(2);
    expect(ctx.nodesOf('waveshaper')).toHaveLength(1);
  });
});

describe('freeze', () => {
  it('a delay frozen takes nothing new and loops its echoes', () => {
    const doc = (f) => lines('oscillator a', 'delay d', `  freeze ${f}`, 'master', '  effect d');
    const { ctx, reparse } = setup(doc('off'));
    const delay = ctx.nodesOf('delay')[0];
    const loop = ctx.nodesOf('gain').find(g => g.connections.includes(delay) && delay.connections.includes(g));
    expect(loop.gain.value).toBe(0);
    expect(reparse(doc('on'))).toBe(false); // no rebuild: it glides
    expect(loop.gain.lastTarget).toBe(1);
  });

  it('a reverb frozen tells the room', () => {
    const doc = (f) => lines('oscillator a', 'reverb r', `  freeze ${f}`, 'master', '  effect r');
    const { ctx, reparse } = setup(doc('on'));
    const room = ctx.created.find(n => n.kind === 'worklet:hotmix-reverb');
    expect(room.parameters.get('freeze').value).toBe(1);
    reparse(doc('off'));
    expect(room.parameters.get('freeze').lastTarget).toBe(0);
  });
});
