// Keys (CL-55, CL-123): the chords of a key, `chords on`, and pads with `chord IV`
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { fakeContext } from './helpers/fake-audio.js';
import { parseKey, stepChord, snapToKey, chordOfNote, numeralNote, currentKey, rootName } from '../src/dsl/scales.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function parse(doc) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(doc);
  return { store, result };
}

const chordsOf = (text) => {
  const key = parseKey(text);
  return [1, 2, 3, 4, 5, 6, 7].map(d => {
    const s = stepChord(key, d);
    return s && `${rootName(key, s.offset)} ${s.chord} ${s.numeral}`;
  });
};

describe('the chords of a key', () => {
  it('d minor: Dm, E°, F, Gm, Am, Bb, C', () => {
    expect(chordsOf('d minor')).toEqual([
      'd minor i', 'e diminished ii°', 'f major III', 'g minor iv',
      'a minor v', 'a# major VI', 'c major VII',
    ]);
  });
  it('c major: I ii iii IV V vi vii°', () => {
    expect(chordsOf('c major').map(c => c.split(' ').at(-1)))
      .toEqual(['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°']);
  });
  it('each mode stacks thirds from its own tones', () => {
    expect(chordsOf('d dorian')[3]).toBe('g major IV');
    expect(chordsOf('e phrygian')[1]).toBe('f major II');
    expect(chordsOf('f lydian')[1]).toBe('g major II');
    expect(chordsOf('g mixolydian')[6]).toBe('f major VII');
    expect(chordsOf('b locrian')[0]).toBe('b diminished i°');
  });
  it('harmonic minor has a major V and an augmented III', () => {
    const c = chordsOf('a harmonic minor');
    expect(c[4]).toBe('e major V');
    expect(c[2]).toBe('c augmented III+');
  });
  it('a pentatonic has five steps, with its parent scale chords', () => {
    expect(chordsOf('c major pentatonic')).toEqual([
      'c major I', 'd minor ii', 'e minor iii', 'g major V', 'a minor vi', null, null,
    ]);
    expect(chordsOf('a minor pentatonic').slice(0, 5)).toEqual([
      'a minor i', 'c major III', 'd minor iv', 'e minor v', 'g major VII',
    ]);
  });
  it('a numeral is a step of the key, major or minor as the key has it', () => {
    const at = (key, n) => numeralNote(parseKey(key), n);
    expect(at('c major', 'IV')).toMatchObject({ midi: 53, label: 'f major', numeral: 'IV' });
    expect(at('d minor', 'IV')).toMatchObject({ midi: 55, label: 'g minor', numeral: 'iv' });
    expect(at('d minor', 'V7')).toMatchObject({ label: 'a dominant7', numeral: 'V7' });
    expect(at('a minor pentatonic', 'III').label).toBe('c major');
    expect([at('c major', 'iv'), at('c major', 'minor'), numeralNote(null, 'IV')]).toEqual([null, null, null]);
  });
  it('flats are understood; nonsense is not a key', () => {
    expect(parseKey('bb major')).toMatchObject({ tonic: 10, name: 'a# major' });
    expect(parseKey('h minor')).toBeNull();
    expect(parseKey('d')).toBeNull();
  });
  it('a numeral sounds with its tonic at the third octave, moved by the octave keys', () => {
    const key = parseKey('d minor');
    expect(numeralNote(key, 'I').midi).toBe(50); // d3
    expect(numeralNote(key, 'VII').midi).toBe(60); // c4, above the tonic
    expect(numeralNote(key, 'I', 1).midi).toBe(62);
  });
});

describe('snap', () => {
  it('moves notes outside the key to the nearest one in it', () => {
    const key = parseKey('c major');
    expect(snapToKey(61, key)).toBe(60); // c# -> c (a tie goes down)
    expect(snapToKey(66, key)).toBe(65); // f# -> f
    expect(snapToKey(64, key)).toBe(64);
    expect(snapToKey(63, parseKey('d minor'))).toBe(62); // d# -> d
  });
});

describe('the key in the document', () => {
  const doc = [
    'master', '  key d minor', '  snap on',
    'key 9', '  key g major',
    'key 1', '  chord minor7',
  ].join('\n');

  it('master key and snap parse cleanly', () => {
    const { store, result } = parse(doc);
    expect(result.errors ?? []).toEqual([]);
    expect(store.getTriggerAttribute('master', 'key')).toBe('d minor');
    expect(store.getTriggerAttribute('master', 'snap')).toBe('on');
    expect(store.getTriggerAttribute('key_9', 'key')).toBe('g major');
  });

  it('a held section that sets a key changes the key; letting go goes back', () => {
    const { store } = parse(doc);
    const get = (s, a) => store.getTriggerAttribute(s, a);
    expect(currentKey(get, []).name).toBe('d minor');
    expect(currentKey(get, ['key_9']).name).toBe('g major');
    expect(currentKey(get, ['key_9', 'key_1']).name).toBe('g major');
  });

  it('no key: nothing changes', () => {
    const { store } = parse('master\n  chord major');
    expect(currentKey((s, a) => store.getTriggerAttribute(s, a), [])).toBeNull();
  });

  it('a key that is not a key is an error', () => {
    const { result } = parse('master\n  key q minor');
    expect(JSON.stringify(result.errors ?? result)).toMatch(/a note and a scale/);
  });
});

const play = (lines) => {
  const { store, result } = parse(['oscillator keys', '  wave triangle', ...lines].join('\n'));
  expect(result.errors ?? []).toEqual([]);
  return new AudioEngine(fakeContext(), store);
};

describe('chords on', () => {
  const on = ['master', '  key d minor', '  chords on', '  chord major'];

  it('each note plays the chord of the key built on it; a note outside plays alone', () => {
    const engine = play(on);
    const labels = [62, 64, 65, 67, 69, 70, 72].map(n => engine.chordNotes(n).label);
    expect(labels).toEqual(['d minor', 'e diminished', 'f major', 'g minor', 'a minor', 'a# major', 'c major']);
    expect(engine.chordNotes(63).notes).toEqual([63]);
    expect(chordOfNote(parseKey('d minor'), 63)).toBeNull();
  });

  it('without a key, or off, a note keeps master\'s chord', () => {
    expect(play(['master', '  chords on', '  chord major']).chordNotes(62).label).toBe('d major');
    expect(play(['master', '  key d minor', '  chord major']).chordNotes(62).label).toBe('d major');
  });

  it('a held chord type or a note\'s own chord wins, and adds adds', () => {
    const engine = play([...on, 'pad 1', '  chord sus4', 'pad 2', '  adds 7', 'note g', '  chord major', 'pad 3', '  key c major', 'pad 4', '  chord IV']);
    expect(engine.chordNotes(62, 'pad_1', ['pad_1']).label).toBe('d sus4');
    expect(engine.chordNotes(62, 'pad_2', ['pad_2']).notes.map(n => n % 12).sort((a, b) => a - b)).toEqual([0, 2, 5, 9]);
    expect(engine.chordNotes(67).label).toBe('g major');
    expect(engine.chordNotes(64, 'pad_3', ['pad_3']).label).toBe('e minor'); // the pad's key
    expect(engine.chordNotes(62, 'pad_4', ['pad_4']).label).toBe('d minor'); // a step changes nothing else
  });

  it('chords lead into each other, but follow the hand up the keyboard', () => {
    const engine = play(on);
    engine.chordNotes(62);
    const g = engine.chordNotes(67).notes;
    expect(g).toEqual([62, 67, 70]); // d stays
    const high = engine.chordNotes(86).notes;
    expect(Math.min(...high)).toBeGreaterThan(75);
    const plain = play([...on, '  leading off']);
    plain.chordNotes(62);
    expect(plain.chordNotes(67).notes).toEqual([67, 70, 74]);
  });
});

describe('chord IV on a pad', () => {
  it('is written on a pad, key or button, in capitals, and nowhere else', () => {
    const errors = (doc) => (parse(doc).result.errors ?? []).map(e => e.message ?? String(e));
    for (const section of ['pad 1', 'key 1', 'cc 20']) expect(errors(`${section}\n  chord IV`)).toEqual([]);
    expect(errors('pad 1\n  chord V7')).toEqual([]);
    expect(errors('pad 1\n  chord iv').join()).toMatch(/capitals: "chord IV"/);
    expect(errors('pad 1\n  chord VIII').join()).toMatch(/I to VII or V7/);
    expect(errors('master\n  chord IV').length).toBe(1);
    expect(errors('note c4\n  chord IV').length).toBe(1);
  });

  it('sounds its chord with the pad\'s other lines', () => {
    const engine = play(['master', '  key d minor', 'pad 1', '  chord III', '  adds 7']);
    const step = numeralNote(parseKey('d minor'), 'III');
    const handle = engine.noteOn(step.midi, { keyScope: 'pad_1', chordScopes: ['pad_1'], chord: step.chord });
    expect(handle.notes.map(n => n - step.midi)).toEqual([0, 4, 7, 10]);
    handle.off();
  });
});
