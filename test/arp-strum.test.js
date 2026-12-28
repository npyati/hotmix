/**
 * arp and strum (Dec 28): how a held chord is played, each a section of its
 * own. They replace `play` with a `mode`, which still reads the same.
 */
import { describe, it, expect } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { playGroupOf } from '../src/engine/voice.js';
import { setPlayMode } from '../src/ui/controller-bind.js';
import { fakeContext } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const doc = (...l) => l.join('\n');

function read(text) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(text);
  const engine = new AudioEngine(fakeContext(), store);
  return {
    ...result, store,
    play: (key = null, group = '') => engine._playSettings(key, group),
    groupOf: (name) => playGroupOf(store, store.getComponent(name), null),
  };
}

describe('arp and strum sections', () => {
  it('being there is enough; without either a chord sounds all at once', () => {
    expect(read('arp').play().mode).toBe('arp');
    expect(read('strum').play().mode).toBe('strum');
    expect(read('oscillator a').play().mode).toBe('chord');
    expect(read('arp').warnings).toEqual([]);
  });

  it('sounds as the play section it replaces', () => {
    const arp = ['  rate 1/16', '  direction updown', '  octaves 2', '  gate 60', '  sync off'];
    expect(read(doc('arp', ...arp)).play()).toEqual(read(doc('play', '  mode arp', ...arp)).play());
    expect(read(doc('strum', '  time 45', '  direction down')).play())
      .toEqual(read(doc('play', '  mode strum', '  strum 45', '  direction down')).play());
  });

  it('off keeps the settings for a key that turns it on', () => {
    const d = read(doc('strum', '  time 50', 'arp', '  off', '  rate 1/16', 'key 1', '  arp', 'key 2', '  arp off'));
    expect(d.errors).toEqual([]);
    expect(d.warnings).toEqual([]);
    expect(d.play()).toMatchObject({ mode: 'strum', strum: 0.05 });
    expect(d.play('key_1')).toMatchObject({ mode: 'arp', rate: 1 / 16 });
    expect(d.play('key_2').mode).toBe('chord');
  });

  it('both on: says the strum is not heard', () => {
    const d = read(doc('arp', '', 'strum'));
    expect(d.play().mode).toBe('arp');
    expect(d.warnings).toHaveLength(1);
    expect(d.warnings[0]).toMatchObject({ line: 3, message: expect.stringMatching(/one way at a time/) });
  });

  it('an oscillator follows a named one, or holds the chord', () => {
    const d = read(doc('arp', '  rate 1/4', '  octaves 3', 'arp sparkle', '  rate 1/16', 'strum slow', '  time 90',
      'oscillator a', '  arp sparkle', 'oscillator b', '  arp off', 'oscillator c', 'oscillator e', '  strum slow'));
    expect(d.errors).toEqual([]);
    expect(d.warnings).toEqual([]);
    expect(d.play(null, d.groupOf('a'))).toMatchObject({ mode: 'arp', rate: 1 / 16, octaves: 3 });
    expect(d.play(null, d.groupOf('b')).mode).toBe('chord');
    expect(d.play(null, d.groupOf('c'))).toMatchObject({ mode: 'arp', rate: 1 / 4 });
    expect(d.play(null, d.groupOf('e'))).toMatchObject({ mode: 'strum', strum: 0.09 });
  });

  it('a missing name is said, and plays as the rest do', () => {
    const d = read(doc('strum', 'oscillator a', '  arp nowhere'));
    expect(d.warnings).toHaveLength(1);
    expect(d.warnings[0]).toMatchObject({ line: 3, message: expect.stringMatching(/No "arp nowhere"/) });
    expect(d.play(null, d.groupOf('a')).mode).toBe('strum');
    expect(read('arp off').errors).toHaveLength(1);
  });
});

describe('the older play section', () => {
  it('still plays, named ones too, and says what it is now', () => {
    const d = read(doc('play', '  mode strum', '  rate 1/4', 'play fast', '  mode arp', 'oscillator a', '  play fast',
      'key 1', '  mode arp'));
    expect(d.errors).toEqual([]);
    expect(d.warnings.map(w => w.line)).toEqual([1, 4]);
    expect(d.play().mode).toBe('strum');
    expect(d.play(null, d.groupOf('a'))).toMatchObject({ mode: 'arp', rate: 1 / 4 });
    expect(d.play('key_1').mode).toBe('arp');
  });

  it('is found by name but offered nowhere', () => {
    expect(Object.keys(TRIGGER_SCHEMAS)).not.toContain('play');
    expect(SchemaUtils.getTriggerSchema('play')).toBeTruthy();
    expect(Object.keys(TRIGGER_SCHEMAS.key.attributes)).not.toContain('mode');
    expect(Object.keys(TRIGGER_SCHEMAS.key.attributes)).toContain('arp');
    expect(Object.keys(COMPONENT_SCHEMAS.oscillator.attributes)).not.toContain('play');
  });
});

describe('setting it from the controller drawing', () => {
  it('writes the word, in place of the one before', () => {
    const start = doc('pad 1', '  mode strum', '  chord minor');
    const arp = setPlayMode(start, 'pad 1', 'arp');
    expect(arp).toBe(doc('pad 1', '  arp', '  chord minor'));
    expect(setPlayMode(arp, 'pad 1', 'strum')).toBe(doc('pad 1', '  strum', '  chord minor'));
    expect(setPlayMode(arp, 'pad 1', 'chord')).toBe(doc('pad 1', '  arp off', '  chord minor'));
  });
});
