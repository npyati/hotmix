/**
 * CL-48: engines are components that add themselves to a registry; the
 * synth host's transport is the interface a third-party engine implements.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import {
  ENGINES, registerEngine, engineInfo, noteEngine, usesSynth, usesNewEngine, _markLoaded, _setChosen,
} from '../src/engine/dsp/next.js';
import { SynthHost } from '../src/engine/synth-host.js';
import { fakeContext, manualTransport, installFakeWorklet } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const DOC = 'oscillator tone\n  wave sawtooth\nmaster\n  release 300';
const URL_ = 'https://engines.example/acme.js';

let uninstall;
const removers = [];
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  uninstall = installFakeWorklet();
});
afterEach(() => {
  uninstall();
  while (removers.length) removers.pop()();
  _setChosen('synth');
});

function setup(engine, modules = ['builtin']) {
  _setChosen(engine);
  const store = new InstanceStore();
  new Parser(SCHEMAS, store).parse(DOC);
  const ctx = fakeContext();
  _markLoaded(ctx, modules);
  const audio = new AudioEngine(ctx, store);
  audio.setTransport(manualTransport(ctx));
  audio.applySnapshot();
  return { ctx, audio };
}

describe('The engine registry', () => {
  it('holds the built-in engines, which say what they are', () => {
    expect(ENGINES.slice(0, 3)).toEqual(['new', 'classic', 'synth']);
    expect(engineInfo('classic')).toMatchObject({ processors: 'browser', notes: null, module: null });
    expect(engineInfo('new')).toMatchObject({ processors: 'hotmix', notes: null, module: 'builtin' });
    expect(engineInfo('synth')).toMatchObject({ processors: 'hotmix', module: 'builtin' });
    expect(typeof engineInfo('synth').notes).toBe('function');
  });

  it('refuses an engine it cannot use', () => {
    expect(() => registerEngine({ name: 'Bad Name' })).toThrow();
    expect(() => registerEngine({ name: 'odd', processors: 'gpu' })).toThrow();
    expect(() => registerEngine({ name: 'odd', notes: 'yes' })).toThrow();
  });

  it('takes a third-party engine: a worklet module from a URL that speaks the synth\'s commands', () => {
    removers.push(registerEngine({
      name: 'acme', description: 'a test synth', module: URL_, notes: { processor: 'acme-synth' },
    }));
    expect(ENGINES).toContain('acme');

    // Until its module has loaded, notes stay with voice.js
    const before = setup('acme');
    expect(usesSynth(before.ctx)).toBe(false);
    before.audio.noteOn(60, { velocity: 100 });
    expect(before.ctx.nodesOf('worklet:acme-synth')).toHaveLength(0);
    expect(before.ctx.nodesOf('oscillator').length).toBeGreaterThan(0);

    const { ctx, audio } = setup('acme', ['builtin', URL_]);
    expect(usesSynth(ctx)).toBe(true);
    // It asked for the browser's processors
    expect(usesNewEngine(ctx)).toBe(false);
    audio.noteOn(60, { velocity: 100 });
    const [node] = ctx.nodesOf('worklet:acme-synth');
    expect(node).toBeTruthy();
    expect(ctx.nodesOf('oscillator')).toHaveLength(0);
    audio._synthHost.flush();
    const kinds = node.port.messages.flat().map(c => c[0]);
    expect(kinds).toEqual(['patch', 'on']);
  });

  it('takes a transport of its own (the iPhone app\'s native synth)', () => {
    const posted = [];
    const transport = { kind: 'native', onmessage: null, post: (c) => posted.push(...c), dispose: vi.fn(), frameOf: (t) => Math.round(t * 1000) };
    removers.push(registerEngine({ name: 'native-test', processors: 'hotmix', notes: () => transport }));
    const { ctx, audio } = setup('native-test');
    expect(noteEngine(ctx).name).toBe('native-test');
    const id = audio.noteOn(60, { velocity: 100, when: 0.5 });
    audio._synthHost.flush();
    const on = posted.find(c => c[0] === 'on');
    expect(on[7]).toBe(500); // its own clock
    expect(ctx.nodesOf('worklet:hotmix-synth')).toHaveLength(0);
    // It reports a note's end through onmessage
    audio.noteOff(id);
    audio._synthHost.flush();
    const synthId = on[1];
    transport.onmessage({ ended: [synthId] });
    expect(audio._synthHost.sounding).toBe(false);
  });

  it('switching engines lets the old one\'s notes ring, then lets it go', () => {
    removers.push(registerEngine({ name: 'acme', module: URL_, notes: { processor: 'acme-synth' } }));
    const { ctx, audio } = setup('synth', ['builtin', URL_]);
    const first = audio.noteOn(60, { velocity: 100 });
    const synthHost = audio._synthHost;
    synthHost.flush();
    const synthId = synthHost.node.port.messages.flat().find(c => c[0] === 'on')[1];
    _setChosen('acme');
    audio.noteOn(64, { velocity: 100 });
    expect(audio._noteHosts.size).toBe(2);
    // A bend reaches both
    audio.setBend(0.5);
    synthHost.flush();
    expect(synthHost.node.port.messages.flat().some(c => c[0] === 'bend')).toBe(true);
    // Once its note has ended, the synth's host is let go at the next note
    audio.noteOff(first);
    synthHost._receive({ ended: [synthId] });
    audio.noteOn(67, { velocity: 100 });
    expect([...audio._noteHosts.keys()]).toEqual(['acme']);
    expect(ctx.nodesOf('worklet:hotmix-synth')[0].disconnected).toBe(true);
  });

  it('SynthHost runs over any transport', () => {
    const posted = [];
    const host = new SynthHost(fakeContext(), null, { onmessage: null, post: (c) => posted.push(c), dispose() {} });
    host.setBend(1);
    host.flush();
    expect(posted).toEqual([[['bend', 1]]]);
  });
});
