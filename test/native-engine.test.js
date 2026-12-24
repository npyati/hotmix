/**
 * The native engine (the iPhone app's 'native' choice): the synth engine's
 * commands go to the Rust synth running in the app, through a transport,
 * on the native engine's own sample clock; master goes as settings.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { SynthVoice } from '../src/engine/synth-voice.js';
import { _markLoaded, _setChosen, registerNativeSynth, usesSynth, nativeSynth } from '../src/engine/dsp/next.js';
import { NativeClock, nativeTransport, plainCommand } from '../src/engine/native-transport.js';
import { nativeMasterSettings, NATIVE_FILTER_NONE } from '../src/engine/native-master.js';
import { fakeContext, manualTransport, installFakeWorklet } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const lines = (...l) => l.join('\n');
const SIMPLE = lines('oscillator tone', '  wave sawtooth', '  volume 80', 'master', '  release 300');

let uninstall;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  uninstall = installFakeWorklet();
});
afterEach(() => {
  uninstall();
  registerNativeSynth(null);
  _setChosen('new');
});

/** An app that records what it's sent, on a clock the test moves */
function fakeApp() {
  const app = { sent: [], perf: 0, transports: [] };
  app.clock = new NativeClock({ now: () => app.perf });
  app.factory = (ctx) => {
    const t = nativeTransport(ctx, { post: (commands) => app.sent.push(...commands), clock: app.clock });
    app.transports.push(t);
    return t;
  };
  // The clock is the app's; ended ids go to the transport of the moment
  app.report = (data) => {
    if (app.transports.length) app.transports.at(-1).receive(data);
    else app.clock.native(data.frame, data.sampleRate);
  };
  return app;
}

function setup(doc, { engine = 'native', app = fakeApp() } = {}) {
  _setChosen(engine);
  if (app) registerNativeSynth(app.factory);
  const store = new InstanceStore();
  const parser = new Parser(SCHEMAS, store);
  parser.parse(doc);
  const ctx = fakeContext();
  _markLoaded(ctx);
  const audio = new AudioEngine(ctx, store);
  audio.setTransport(manualTransport(ctx));
  audio.applySnapshot();
  const reparse = (text) => { parser.parse(text); audio.applySnapshot(); };
  const flush = () => audio._synthHost?.flush();
  return { ctx, engine: audio, store, app, reparse, flush };
}

describe('The native clock', () => {
  it('maps a context time to the native frame through performance time', () => {
    let perf = 1000;
    const clock = new NativeClock({ now: () => perf });
    const ctx = { currentTime: 5 };
    expect(clock.frameOf(5.5, ctx)).toBe(0); // no report yet: play at once
    clock.native(48000, 48000); // one second rendered, at perf 1000 ms
    expect(clock.frameOf(5.5, ctx)).toBe(72000);
    perf = 1010;
    ctx.currentTime = 5.01;
    expect(clock.frameOf(5.25, ctx)).toBe(60000);
  });

  it('now (a key played) is at once: the start of the next native render', () => {
    let perf = 1000;
    const clock = new NativeClock({ now: () => perf });
    const ctx = { currentTime: 5 };
    clock.native(48000, 48000);
    expect(clock.frameOf(5, ctx)).toBe(0);
    expect(clock.frameOf(4.9, ctx)).toBe(0);
    expect(clock.frameOf(5.001, ctx)).toBe(48048);
  });

  it('keeps the most advanced reading: late reports and stepped context time don\'t jitter it', () => {
    let perf = 0;
    const clock = new NativeClock({ now: () => perf });
    const ctx = { currentTime: 0 };
    clock.native(0, 48000);
    clock.frameOf(0, ctx);
    // A report that arrived 4 ms late, and a context time not yet stepped
    perf = 20;
    clock.native(48000 * 0.016, 48000);
    ctx.currentTime = 0.0107; // three renders of 128 behind
    expect(clock.frameOf(1, ctx)).toBe(48000);
  });

  it('starts again after an interruption', () => {
    let perf = 0;
    const clock = new NativeClock({ now: () => perf });
    const ctx = { currentTime: 0 };
    clock.native(0, 48000);
    perf = 2000; // two seconds later, only half a second more rendered
    clock.native(24000, 48000);
    ctx.currentTime = 2;
    expect(clock.frameOf(2.5, ctx)).toBe(48000);
  });
});

describe('Commands for the app', () => {
  it('become plain: arrays, and null for what isn\'t a finite number', () => {
    expect(plainCommand(['off', 3, 960, Infinity])).toEqual(['off', 3, 960, null]);
    expect(plainCommand(['patch', 0, new Float32Array([1, 2.5])])).toEqual(['patch', 0, [1, 2.5]]);
    expect(plainCommand(['on', 1, 0, 440, 1, 100, 69, 0, new Float32Array([NaN, 2])]).at(-1)).toEqual([null, 2]);
  });
});

describe('The native engine choice', () => {
  it('plays the default engine where no native synth is registered (the web)', () => {
    const { ctx, engine } = setup(SIMPLE, { app: null });
    expect(nativeSynth(ctx)).toBe(null);
    engine.noteOn(60);
    expect(engine._synthHost.native).toBe(false);
    expect(ctx.nodesOf('worklet:hotmix-synth')).toHaveLength(1);
  });

  it('sends notes to the app on its clock, and nothing to a worklet node', () => {
    const { ctx, engine, app, flush } = setup(SIMPLE);
    expect(nativeSynth(ctx)).toBe(app.factory);
    app.perf = 2000;
    ctx.currentTime = 1.9;
    app.report({ frame: 9600, sampleRate: 48000 }); // the app started late: 0.2 s rendered
    const handle = engine.noteOn(60, { velocity: 100 });
    flush();
    expect(ctx.nodesOf('worklet:hotmix-synth')).toHaveLength(0);
    expect(engine._synthHost.native).toBe(true);
    const [voice] = handle.voices.map(v => engine.voices.get(v.voiceId));
    expect(voice).toBeInstanceOf(SynthVoice);
    const kinds = app.sent.map(c => c[0]);
    expect(kinds).toEqual(['master', 'patch', 'on']);
    const on = app.sent.find(c => c[0] === 'on');
    expect(on[7]).toBe(0); // played now: at once
    expect(Array.isArray(on[8])).toBe(true);
    engine.noteOff(handle, { when: 2.4 });
    flush();
    const off = app.sent.find(c => c[0] === 'off');
    expect(off[2]).toBe(9600 + 0.5 * 48000);
    // Ended ids come back the same way
    app.report({ frame: 40000, ended: [voice.synthId] });
    expect(engine.voices.size).toBe(0);
  });

  it('sends master as settings, again when it changes', () => {
    const doc = (freq) => lines(SIMPLE, '  volume 50', '  filter dark', '  effect room', '  limiter on',
      'lowpass dark', `  frequency ${freq}`, 'reverb room', '  mix 40', '  decay 2000');
    const { engine, app, reparse, flush } = setup(doc(800));
    engine.noteOn(60);
    flush();
    const masters = () => app.sent.filter(c => c[0] === 'master').map(c => c[1]);
    expect(masters()).toHaveLength(1);
    expect(masters()[0]).toMatchObject({
      volume: 0.5, limiter: 1, filter_mode: 0, filter_frequency: 800, effect: 1, mix: 0.4, decay: 2,
    });
    reparse(doc(800));
    flush();
    expect(masters()).toHaveLength(1); // unchanged: not sent
    reparse(doc(1200));
    flush();
    expect(masters()).toHaveLength(2);
    expect(masters()[1].filter_frequency).toBe(1200);
  });

  it('the synth choice still plays in the page, registered app or not', () => {
    const { ctx, engine } = setup(SIMPLE, { engine: 'synth' });
    engine.noteOn(60);
    expect(engine._synthHost.native).toBe(false);
    expect(ctx.nodesOf('worklet:hotmix-synth')).toHaveLength(1);
  });
});

describe('Master settings', () => {
  it('a delay and a distortion in their units; no filter is none', () => {
    const store = new InstanceStore();
    new Parser(SCHEMAS, store).parse(lines('delay echo', '  time 375', '  feedback 120', '  mix 30', 'distortion fuzz', '  amount 60'));
    const delay = nativeMasterSettings(store, { effect: 'echo' }, { volume: 80, limiter: false });
    expect(delay).toMatchObject({ volume: 0.8, limiter: 0, filter_mode: NATIVE_FILTER_NONE, effect: 3, time: 0.375, feedback: 0.95, mix: 0.3 });
    const fuzz = nativeMasterSettings(store, { effect: 'fuzz' }, { volume: 140, limiter: true });
    expect(fuzz).toMatchObject({ volume: 1, limiter: 1, effect: 2, amount: 60 });
  });
});
