/**
 * CL-82: starters that are whole devices (Nick: "1,2,3,4,5,6 all for
 * now"), after the M-VAVE FM-1 scene, where people share whole devices.
 * Each parses clean, uses what makes it that device, plays from the
 * computer keyboard, and sounds when rendered offline on the Rust synth.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine, midiToFrequency } from '../src/engine/engine.js';
import { buildPatch } from '../src/engine/synth-patch.js';
import { TrackPlayer } from '../src/engine/track-player.js';
import { Synth } from '../src/engine/dsp/kernel.js';
import { runSynthCommand } from '../src/engine/dsp/synth-commands.js';
import { _markLoaded, _setChosen } from '../src/engine/dsp/next.js';
import { PRESETS } from '../src/presets.js';
import { fakeContext, manualTransport, installFakeWorklet } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const SR = 48000;

const DEVICES = ['Acid box', 'Groovebox', 'Chord box', 'Drone box'];
const starter = (name) => PRESETS.find(p => p.name === name);

/** Lines of the document, comments and blank lines left out */
const body = (doc) => doc.split('\n').filter(l => l.trim() && !l.trim().startsWith('#'));
const has = (doc, pattern) => body(doc).some(l => pattern.test(l));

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
  const result = new Parser(SCHEMAS, store).parse(doc);
  return { store, result };
}

/**
 * Its loop on the synth engine, offline: every track at once through the
 * track player, the commands the engine sends run on the Rust synth and
 * rendered. (Null when the engine plays the notes on browser nodes, as it
 * does for a note sent or routed into a mix.)
 */
function renderLoop(doc, seconds = 3) {
  _setChosen('synth');
  const { store, result } = parse(doc);
  const ctx = fakeContext({ sampleRate: SR });
  _markLoaded(ctx);
  const engine = new AudioEngine(ctx, store);
  // Everything scheduled in one go: the lookahead covers the whole render
  engine.setTransport({ ...manualTransport(ctx), lookahead: seconds });
  engine.applySnapshot();
  const tempo = Number(store.getTriggerAttribute('master', 'tempo')) || 120;
  new TrackPlayer(engine).start(result.loop, tempo, 0);
  const host = engine._synthHost;
  if (!host) return null;
  const synth = new Synth(SR, 1);
  const l = new Float32Array(Math.round(seconds * SR));
  const r = new Float32Array(l.length);
  host.flush();
  for (const c of host.node.port.messages.flat()) runSynthCommand(synth, c);
  synth.render(l, r);
  synth.free();
  return { l, r };
}

/**
 * The keyboard's sound, as fm.test.js plays it: the patch the document
 * makes, the notes held on the Rust synth from the start, rendered
 */
function renderKeys(doc, midis, seconds = 3) {
  const { store } = parse(doc);
  const built = buildPatch({ store, components: store.components.global, scopeKey: null, env: { velocity: 100, midi: midis[0] } });
  expect(built, 'the synth can play its sound').toBeTruthy();
  const synth = new Synth(SR, 1);
  synth.setPatch(built.patch);
  midis.forEach((midi, i) => synth.noteOn(i + 1, midiToFrequency(midi),
    { velocity: 100 / 127, midi, frame: 0, overrides: built.overrides || null }));
  const l = new Float32Array(Math.round(seconds * SR));
  const r = new Float32Array(l.length);
  synth.render(l, r);
  synth.free();
  return { l, r };
}

function measure({ l, r }) {
  let sum = 0;
  let peak = 0;
  let nan = false;
  for (let i = 0; i < l.length; i++) {
    if (!Number.isFinite(l[i]) || !Number.isFinite(r[i])) nan = true;
    sum += l[i] * l[i] + r[i] * r[i];
    peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  }
  return { rms: Math.sqrt(sum / (2 * l.length)), peak, nan };
}

describe('CL-82: starters that are whole devices', () => {
  it('are starters, after the others', () => {
    expect(PRESETS.slice(-4).map(p => p.name)).toEqual(DEVICES);
    for (const name of DEVICES) expect(starter(name).description).toBeTruthy();
  });

  for (const name of DEVICES) {
    describe(name, () => {
      const { doc } = starter(name);

      it('parses with no errors and no warnings', () => {
        const { result } = parse(doc);
        expect({ errors: result.errors, warnings: result.warnings }).toEqual({ errors: [], warnings: [] });
      });

      it('opens with its name line, then a comment saying what it is and what to press', () => {
        const lines = doc.split('\n');
        expect(lines[0]).toBe(`name ${name}`);
        const top = lines.slice(1, 3);
        expect(top.every(l => l.startsWith('# '))).toBe(true);
        expect(top[0]).toMatch(new RegExp(`^# ${name}`, 'i'));
        expect(lines.slice(1, 5).join(' ')).toMatch(/press|hold/i);
      });

      it('plays from the computer keyboard, with pads as extras', () => {
        const { store } = parse(doc);
        const scopes = Object.keys(store.components.triggers);
        const keys = scopes.filter(s => /^key_\d$/.test(s));
        const pads = scopes.filter(s => s.startsWith('pad_'));
        expect(keys.length).toBeGreaterThanOrEqual(4);
        // Every pad does what a key does
        expect(pads.length).toBeLessThanOrEqual(keys.length);
      });

      it('is short', () => {
        expect(body(doc).length).toBeLessThan(120);
      });

      it('sounds on the Rust synth, with no NaN', () => {
        // The loop where it has one and the synth plays it; else the keys
        // (Chord box: a C major chord; Drone box: its sends into a mix keep
        // the loop on browser nodes, so the drone's notes, held)
        const loop = parse(doc).result.loop && renderLoop(doc);
        if (name === 'Acid box' || name === 'Groovebox') expect(loop, 'the loop plays on the synth').toBeTruthy();
        const sound = measure(loop || renderKeys(doc, name === 'Chord box' ? [60, 64, 67] : [36, 55]));
        expect(sound.nan).toBe(false);
        expect(sound.rms).toBeGreaterThan(0.005);
        expect(sound.peak).toBeLessThan(4);
      });
    });
  }

  it('acid box: a pattern with accents and slides on a loop track, a resonant lowpass with an envelope on its cutoff, keys that start tracks', () => {
    const { doc } = starter('Acid box');
    const { result, store } = parse(doc);
    expect(has(doc, /^pattern \w+/)).toBe(true);
    expect(has(doc, /^\s+\d+ \S+.*\baccent\b/)).toBe(true);
    expect(has(doc, /^\s+\d+ \S+.*\bslide\b/)).toBe(true);
    expect(has(doc, /^\s+pattern \w+/)).toBe(true); // a track plays it
    expect(has(doc, /^\s+lowpass\b/)).toBe(true);
    expect(has(doc, /^\s+resonance \w+/)).toBe(true);
    expect(Object.keys(store.components.global.envelopes || {})).toHaveLength(1);
    expect(has(doc, /^\s+modulation squelch/)).toBe(true);
    expect(has(doc, /^\s+starts \w+/)).toBe(true);
    expect(result.loop.tracks.length).toBeGreaterThanOrEqual(2);
  });

  it('groovebox: kick, snare and hats patterns from oscillators and noise, keys that start each, scenes', () => {
    const { doc } = starter('Groovebox');
    const { result } = parse(doc);
    expect(has(doc, /^\s+wave noise/)).toBe(true);
    expect(has(doc, /^\s+(file|sample)\b/)).toBe(false);
    expect(result.loop.tracks.map(t => t.name)).toEqual(['kick', 'snare', 'hats']);
    for (const track of ['kick', 'snare', 'hats']) expect(has(doc, new RegExp(`^\\s+starts ${track}$`))).toBe(true);
    expect(body(doc).filter(l => /^pattern \w+/.test(l))).toHaveLength(3);
    expect(body(doc).filter(l => /^scene \w+/.test(l)).length).toBeGreaterThanOrEqual(2);
  });

  it('chord box: chords, latch, adds 7 and 9, voicing open, a strum or arp, knobs for brightness and space, a send to a reverb', () => {
    const { doc } = starter('Chord box');
    for (const line of [/^\s+chord \w+/, /^\s+latch$/, /^\s+adds 7$/, /^\s+adds 9$/, /^\s+voicing open$/,
      /^\s+mode (strum|arp)$/, /^\s+controls brightness$/, /^\s+controls space$/, /^\s+send hall \w+/, /^reverb hall$/]) {
      expect(has(doc, line), String(line)).toBe(true);
    }
    expect(has(doc, /^knob \d+/)).toBe(true);
  });

  it('drone box: FM, noise, random, steps, an lfo with a phase, tape and chorus, a freeze from a key, feedback in a mix', () => {
    const { doc } = starter('Drone box');
    for (const line of [/^\s+modulation op \*/, /^\s+wave noise/, /^random \w+/, /^steps \w+/, /^\s+phase \d+/,
      /^\s+tape\b/, /^\s+chorus\b/, /^\s+freeze frozen$/, /^mix \w+/, /^\s+feedback \w+/, /^\s+variable frozen = on$/]) {
      expect(has(doc, line), String(line)).toBe(true);
    }
  });
});
