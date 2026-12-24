// CL-62 (Nick): pads, keys and knobs that can do anything
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine, midiToFrequency } from '../src/engine/engine.js';
import { TrackPlayer } from '../src/engine/track-player.js';
import { Transport } from '../src/engine/transport.js';
import { addTones } from '../src/engine/voicing.js';
import { sourceValue } from '../src/engine/modulation.js';
import { fakeContext, manualTransport } from './helpers/fake-audio.js';

schemas.initializeChordValues();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const lines = (...l) => l.join('\n');

function setup(doc) {
  const store = new InstanceStore();
  const result = new Parser(schemas, store).parse(doc);
  const ctx = fakeContext();
  const engine = new AudioEngine(ctx, store);
  engine.setTransport(manualTransport(ctx));
  return { store, result, ctx, engine };
}

const pitches = (handle) => handle.notes;

describe('latch', () => {
  it('is written on its own (latch) or as latch on, on a pad, key or button', () => {
    const { store, result } = setup(lines('oscillator a', 'pad 1', '  latch', '  chord minor', 'key f', '  latch on', '  octave 1', 'cc 20', '  latch', '  scene s', 'scene s', '  a.volume 20'));
    expect(result.errors).toEqual([]);
    expect(store.getTriggerAttribute('pad_1', 'latch')).toBe('on');
    expect(store.getTriggerAttribute('key_f', 'latch')).toBe('on');
    expect(store.hasTaps('cc_20')).toBe(true);
  });
});

describe('turns', () => {
  const DOC = lines('oscillator a', 'delay echo', 'reverb room', 'master', '  effect echo room',
    'pad 1', '  turns echo on', 'pad 2', '  turns room off');

  it('turns echo on: echo is out of the chain until its pad is held', () => {
    const { store, engine, result } = setup(DOC);
    expect(result.errors).toEqual([]);
    expect(engine.busProcessors.map(p => p.name)).toEqual(['room']);
    store.setHeldScopes(['pad_1']);
    engine.applySnapshot();
    expect(engine.busProcessors.map(p => p.name)).toEqual(['echo', 'room']);
  });

  it('turns room off: room is out of the chain while its pad is held', () => {
    const { store, engine } = setup(DOC);
    store.setHeldScopes(['pad_1', 'pad_2']);
    engine.applySnapshot();
    expect(engine.busProcessors.map(p => p.name)).toEqual(['echo']);
    store.setHeldScopes([]);
    engine.applySnapshot();
    expect(engine.busProcessors.map(p => p.name)).toEqual(['room']);
  });

  it('names a filter or effect that exists', () => {
    const { result } = setup(lines('oscillator a', 'lfo w', 'pad 1', '  turns nope on', 'pad 2', '  turns w on', 'pad 3', '  turns w sideways'));
    expect(result.errors.map(e => e.message)).toEqual([
      expect.stringMatching(/No component named "nope"/),
      expect.stringMatching(/"w" isn't a filter, effect or compressor/),
      expect.stringMatching(/Invalid turns "w sideways"/),
    ]);
  });
});

describe('starts, stops and goes to', () => {
  const DOC = lines('oscillator a',
    'song', '  1 bar verse: bass', '  1 bar chorus: bass drums',
    'loop groove', '  track bass', '    note c2', '  track drums', '    note c3',
    'pad 1', '  starts bass', 'pad 2', '  stops drums', 'pad 3', '  stops', 'pad 4', '  goes to chorus', 'pad 5', '  goes to 2');

  it('reads what each pad does to the loop', () => {
    const { store, result } = setup(DOC);
    expect(result.errors).toEqual([]);
    expect(store.transportAction('pad_1')).toEqual({ starts: 'bass', only: false, stops: null, goes: null });
    expect(store.transportAction('pad_2')).toEqual({ starts: null, only: false, stops: ['drums'], goes: null });
    expect(store.transportAction('pad_3')).toEqual({ starts: null, only: false, stops: 'all', goes: null });
    expect(store.transportAction('pad_4')).toEqual({ starts: null, only: false, stops: null, goes: 'chorus' });
    expect(store.transportAction('pad_5').goes).toBe('2');
    expect(store.hasTaps('pad_1')).toBe(true);
  });

  it('names a track and a song row that are there', () => {
    const { result } = setup(lines('oscillator a', 'song', '  1 bar verse: bass', 'loop groove', '  track bass', '    note c2',
      'pad 1', '  starts keys', 'pad 2', '  goes to bridge', 'pad 3', '  goes to 9'));
    expect(result.errors.map(e => e.message)).toEqual([
      expect.stringMatching(/No track named "keys"/),
      expect.stringMatching(/The song has no row "bridge"/),
      expect.stringMatching(/The song has no row "9"/),
    ]);
  });

  it('a jump to a row plays from that row, and nothing before it', () => {
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime(v) { this.value = v; } });
    const node = { connect() {}, disconnect() {} };
    const clock = { currentTime: 0, state: 'running', destination: node,
      createGain: () => ({ ...node, gain: param() }),
      createOscillator: () => ({ ...node, frequency: param(), detune: param(), start() {}, stop() {} }) };
    const store = new InstanceStore();
    const result = new Parser(schemas, store).parse(lines('oscillator tone', 'song', '  1 bar verse: a', '  1 bar chorus: b',
      'loop l', '  track a', '    step 1/4', '    note c3', '  track b', '    step 1/4', '    note e3'));
    expect(result.errors).toEqual([]);
    const engine = new AudioEngine(clock, store);
    engine.setTransport(new Transport(clock));
    const player = new TrackPlayer(engine);
    player.jump(result.loop, 120, 4);
    const heard = [...engine.voices.values()].map(v => v.frequency);
    expect(heard).toContain(midiToFrequency(52));
    expect(heard).not.toContain(midiToFrequency(48));
    clock.currentTime = 0.03;
    expect(player.songPosition().section.label).toBe('chorus');
  });
});

describe('octave, voicing, register and adds on a pad or key', () => {
  const DOC = lines('oscillator a', 'master', '  chord minor',
    'pad 1', '  octave 1', 'pad 2', '  voicing open', 'pad 3', '  register c5', 'pad 4', '  adds 7', 'pad 5', '  adds sus4', 'pad 6', '  chord major',
    'pad 7', '  octave -1', '    modulation velocity');

  it('octave moves the note played while the pad is held', () => {
    const { engine, result } = setup(DOC);
    expect(result.errors).toEqual([]);
    expect(engine.noteOn(60, { chordScopes: ['pad_1'] }).midi).toBe(72);
    expect(engine.noteOn(60, { chordScopes: [] }).midi).toBe(60);
  });

  it('an octave takes a modulation, read as the note starts', () => {
    const { engine } = setup(DOC);
    // velocity 0..1 x depth 100 moves "steps" by up to one: -1 + 1 = 0 at full velocity
    expect(engine.noteOn(60, { chordScopes: ['pad_7'], velocity: 127 }).midi).toBe(60);
    expect(engine.noteOn(60, { chordScopes: ['pad_7'], velocity: 1 }).midi).toBe(48);
  });

  it('voicing and register change how the chord held is spaced', () => {
    const { engine } = setup(DOC);
    const close = pitches(engine.noteOn(60, { chordScopes: [] }));
    const open = pitches(engine.noteOn(60, { chordScopes: ['pad_2'] }));
    expect(open).not.toEqual(close);
    const high = pitches(engine.noteOn(60, { chordScopes: ['pad_3'] }));
    expect(Math.min(...high)).toBeGreaterThan(70);
  });

  it('adds puts tones on the chord already held', () => {
    const { engine } = setup(DOC);
    const handle = engine.noteOn(60, { chordScopes: ['pad_6', 'pad_4'] });
    expect(handle.notes.map(n => n - 60).sort((a, b) => a - b)).toEqual([0, 4, 7, 10]);
    expect(handle.label).toBe('c major add 7');
    const sus = engine.noteOn(60, { chordScopes: ['pad_5'] });
    expect(sus.notes.map(n => n - 60).sort((a, b) => a - b)).toEqual([0, 5, 7]);
  });

  it('addTones: sevenths, ninths, sus', () => {
    expect(addTones([0, 4, 7], ['7', '9'])).toEqual([0, 4, 7, 10, 14]);
    expect(addTones([0, 4, 7, 11], ['7'])).toEqual([0, 4, 7, 11]);
    expect(addTones([0, 3, 7], ['sus2'])).toEqual([0, 2, 7]);
    expect(addTones([0], ['6'])).toEqual([0, 9]);
  });

  it('reads adds only from its list', () => {
    const { result } = setup(lines('oscillator a', 'pad 1', '  adds 7 eleventy'));
    expect(result.errors.map(e => e.message)).toEqual([expect.stringMatching(/Invalid adds "7 eleventy"/)]);
  });
});

describe('a knob and a pad as modulation sources (CL-59\'s engine.setControl)', () => {
  it('a pad\'s press feeds pad3 as velocity, then 0 as it lifts', () => {
    const { result, engine, store } = setup(lines('oscillator a', '  volume 50', '    modulation pad3'));
    expect(result.errors).toEqual([]);
    engine.setControl('pad3', 100 / 127);
    const info = { control: (name) => engine.controlValue(name) };
    expect(sourceValue(store, 'pad3', null, info)).toBeCloseTo(100 / 127 * 100, 1);
    engine.setControl('pad3', 0);
    expect(sourceValue(store, 'pad3', null, info)).toBe(0);
  });
});

describe('with from <device>', () => {
  it('a device\'s own pad latches, starts, turns, recalls and changes the chord like any other', () => {
    const { store, engine, result } = setup(lines('device pads = launchpad', 'oscillator a', 'delay echo', 'master', '  effect echo', '  chord minor',
      'loop groove', '  track bass', '    note c2',
      'scene s', '  a.volume 20',
      'pad 1', '  from pads', '  latch', '  turns echo on', '  starts bass', '  scene s', '  octave 1', '  adds 7'));
    expect(result.errors).toEqual([]);
    const scope = 'pad_1 from pads';
    expect(store.getTriggerAttribute(scope, 'latch')).toBe('on');
    expect(store.hasTaps(scope)).toBe(true);
    expect(store.transportAction(scope).starts).toBe('bass');
    expect(store.tapWrites(scope)).toEqual([{ component: 'a', attribute: 'volume', value: 20 }]);
    expect(engine.busProcessors.map(p => p.name)).toEqual([]);
    store.setHeldScopes([scope]);
    engine.applySnapshot();
    expect(engine.busProcessors.map(p => p.name)).toEqual(['echo']);
    const handle = engine.noteOn(60, { chordScopes: [scope] });
    expect(handle.midi).toBe(72);
    expect(handle.label).toBe('c minor add 7');
  });
});
