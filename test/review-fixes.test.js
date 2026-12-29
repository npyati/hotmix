/** Found reviewing sample packs and repeating lines, Dec 28 */
import { describe, it, expect } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { CHORD_DEFINITIONS } from '../src/dsl/chords.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { LoopPlayer } from '../src/engine/loop-player.js';
import { isPatternWord } from '../src/dsl/pattern-lines.js';

schemas.initializeChordValues();
const parse = (text) => new Parser(schemas, new InstanceStore()).parse(text);
const SOUND = 'oscillator a\n  wave sine\n';

/** What is booked at 120 bpm: [start, end, midi] */
function heard(text, seconds) {
  const result = parse(text);
  expect(result.errors).toEqual([]);
  const clock = { currentTime: 0 };
  const notes = [];
  let due = null;
  const player = new LoopPlayer({
    audioContext: clock, voices: new Map(), store: new InstanceStore(),
    chordTable: Object.fromEntries(CHORD_DEFINITIONS.map(c => [c.name, c.semitones])),
    transport: { lookahead: 0.05, cancel() { due = null; }, schedule: (at, run) => (due = { at, run }) },
    instrumentFor: () => null, _resumeIfNeeded() {},
  });
  player._sound = (ids, root, midi, when, end) => notes.push([when, end, midi].map(n => Math.round(n * 1000) / 1000));
  player.start(result.loop, 120, 0);
  while (due && clock.currentTime < seconds) { const { at, run } = due; clock.currentTime = at; run(); }
  return notes.filter(n => n[0] < seconds);
}

describe('a held note\'s chord changes in a repeat', () => {
  const group = (pad) => `${pad}note c3\n${pad}  chord major\n${pad}  chord minor\n`;
  it('strike again each time, as they do written out', () => {
    const written = heard(`${SOUND}loop x\n  step 1/4\n${group('  ').repeat(2)}`, 2);
    expect(written.filter(n => n[2] === 48).map(n => n[0])).toEqual([0, 1]);
    expect(heard(`${SOUND}loop x\n  step 1/4\n  repeat 2\n${group('    ')}`, 2)).toEqual(written);
  });
});

describe('a step swung past the end of its pattern', () => {
  it('still sounds, once each time round', () => {
    // three steps of 1/16 (0.375 s): step 3, late by 0.9, swings to 3.35 steps
    const notes = heard(`${SOUND}pattern p\n  steps 3\n  3 c4\n  swing 75\n  late by 0.9 steps\nloop x\n  pattern p`, 1.5);
    expect(notes.map(n => n[0])).toEqual([0.419, 0.794, 1.169]);
  });
});

describe('a sound\'s module named with a pattern\'s word', () => {
  const words = ['swing', 'speed', 'reverse', 'chance', 'start', 'late', 'every', 'spread', 'glide', 'for'];
  it.each(words)('%s', (word) => {
    const module = `module ${word}\n  setting time_ms = 300 [1, 900]\n  delay\n    time time_ms\n`;
    const { errors } = parse(`${module}oscillator a\n  ${word}\n    time_ms 500`);
    expect(errors).toEqual([]);
  });
  it('leaves the word to patterns in a pattern', () => {
    const text = `module reverse\n  delay\n${SOUND}  reverse\npattern p\n  steps 4\n  1 c3\n  reverse\nloop x\n  pattern p`;
    const { errors, loop } = parse(text);
    expect(errors).toEqual([]);
    expect(loop.events.map(e => e.start)).toEqual([3]);
  });
  it('a pattern\'s module can\'t take one', () => {
    expect(isPatternWord('reverse')).toBe(true);
    expect(parse(`module reverse\n  speed 2x\n${SOUND}`).errors.map(e => e.message)).toEqual([expect.stringMatching(/another name/)]);
  });
});
