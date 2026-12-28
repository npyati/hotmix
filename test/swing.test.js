/** Swing, triplet steps and seed: the first step of PATTERN-LANGUAGE.md */
import { describe, it, expect } from 'vitest';
import { Text } from '@codemirror/state';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { LoopPlayer } from '../src/engine/loop-player.js';
import { commonStep, readStepSize, readSwing, stepName, swung, unswung } from '../src/dsl/timing.js';
import { addTrack, changeStep, refineGrid } from '../src/editor/loop-edits.js';
import { placeNote } from '../src/ui/loop-recorder.js';

schemas.initializeChordValues();
const doc = (...l) => l.join('\n');
const parse = (text) => new Parser(schemas, new InstanceStore()).parse(text);
const OSC = 'oscillator a\n  wave sine\n';

/** When each note starts and ends over `seconds`, at 120 bpm (a 1/8 is 0.25 s) */
function heard(text, seconds, { track = null, window = 0.05 } = {}) {
  const result = parse(OSC + text);
  expect(result.errors).toEqual([]);
  const part = track ? result.loop.tracks.find(t => t.name === track) : result.loop;
  const clock = { currentTime: 0 };
  const notes = [];
  let due = null;
  const player = new LoopPlayer({
    audioContext: clock, voices: new Map(), store: new InstanceStore(), chordTable: undefined,
    transport: { lookahead: window, cancel() { due = null; }, schedule: (at, run) => (due = { at, run }) },
    instrumentFor: () => null, _resumeIfNeeded() {},
  });
  player._sound = (ids, root, midi, when, end) => notes.push({ midi, when, end });
  player.start(part, 120, 0);
  while (due && clock.currentTime < seconds) {
    const { at, run } = due;
    clock.currentTime = at;
    run();
  }
  return notes.filter(n => n.when < seconds - 1e-9);
}
const starts = (...args) => heard(...args).map(n => Math.round(n.when * 1000) / 1000);

describe('steps', () => {
  it('reads and writes plain and triplet steps', () => {
    for (const name of ['1/1', '1/2', '1/8', '1/32', '1/2 triplet', '1/8 triplet', '1/32 triplet']) {
      expect(stepName(readStepSize(name))).toBe(name);
    }
    for (const bad of ['1/3', '1/64', '1/1 triplet', '1/8 dotted']) expect(readStepSize(bad)).toBeNull();
    expect(stepName(commonStep(1 / 8, readStepSize('1/8 triplet')))).toBe('1/16 triplet');
    expect(commonStep(1 / 32, readStepSize('1/8 triplet'))).toBeNull();
  });

  it('three triplet eighths take a quarter, in a loop and in a pattern', () => {
    expect(starts('loop a\n  step 1/8 triplet\n  note c4\n  note d4\n  note e4', 1)).toEqual([0, 0.167, 0.333, 0.5, 0.667, 0.833]);
    expect(starts('pattern p\n  steps 3\n  step 1/8 triplet\n  1 c4\n  2 d4\n  3 e4\nloop a\n  pattern p', 0.5)).toEqual([0, 0.167, 0.333]);
    expect(parse('loop a\n  step 1/8 triplet\n  length 2 bars\n  note c4').loop.length).toBe(24);
  });
});

describe('swing', () => {
  const EIGHT = '  note c4\n  note d4\n  note e4\n  note f4';

  it('delays every second step, and each note lasts until the next', () => {
    const notes = heard(`loop a\n  step 1/8\n  swing 60\n${EIGHT}`, 1);
    expect(notes.map(n => n.when)).toEqual([0, 0.3, 0.5, 0.8].map(t => expect.closeTo(t, 9)));
    expect(notes.map(n => n.end)).toEqual([0.3, 0.5, 0.8, 1].map(t => expect.closeTo(t, 9)));
  });

  it('there and back again', () => {
    for (const s of [{ swing: 66, unit: 1 }, { swing: 75, unit: 0.5 }, { swing: 58, unit: 2 }]) {
      for (let x = 0; x < 9; x += 0.13) expect(unswung(swung(x, s), s)).toBeCloseTo(x, 9);
    }
    expect(readSwing('swing 60%')).toEqual({ swing: 60, swingStep: null });
    expect(readSwing('swing 60 on 1/8')).toEqual({ swing: 60, swingStep: 0.125 });
    for (const bad of ['swing 40', 'swing 80', 'swing', 'swing 60 on 1/7']) expect(readSwing(bad)).toBeNull();
  });

  it('a part of an odd length stays on the shared beat, losing and doubling no note', () => {
    const odd = 'loop a\n  step 1/8\n  swing 60\n  note c4\n  note d4\n  note e4';
    const expected = [0, 0.3, 0.5, 0.8, 1, 1.3, 1.5, 1.8];
    for (const window of [0.01, 0.05, 0.4]) expect(starts(odd, 2, { window })).toEqual(expected);
  });

  it('the loop\'s swing reaches its tracks on one grid; a track can stay straight', () => {
    const text = (shared) => `loop a\n${shared}  track pad\n    step 1/4\n    note c3\n    note d3\n  track hat\n    step 1/16\n    note c5\n    note c5\n  track dry\n    step 1/16\n    swing 50\n    note c5\n    note c5\n  track three\n    step 1/8 triplet\n    note c4`;
    expect(starts(text('  swing 60\n'), 1, { track: 'pad' })).toEqual([0, 0.5]);
    expect(starts(text('  swing 60\n'), 0.25, { track: 'hat' })).toEqual([0, 0.15]);
    expect(starts(text('  swing 60\n'), 0.25, { track: 'dry' })).toEqual([0, 0.125]);
    expect(starts(text('  swing 60\n'), 0.5, { track: 'three' })).toEqual([0, 0.167, 0.333]);
    // On eighths, the sixteenths between are carried along
    expect(starts(text('  step 1/8\n  swing 60\n'), 0.5, { track: 'hat' })).toEqual([0, 0.15, 0.3, 0.4]);
  });

  it('a pattern\'s own swing wins over its track\'s', () => {
    const text = (own) => `pattern p\n  steps 4\n${own}  1 c4\n  2 c4\n  3 c4\n  4 c4\nloop a\n  swing 75\n  pattern p`;
    expect(starts(text(''), 0.5)).toEqual([0, 0.188, 0.25, 0.438]);
    expect(starts(text('  swing 60\n'), 0.5)).toEqual([0, 0.15, 0.25, 0.4]);
    expect(starts(text('  swing 50\n'), 0.5)).toEqual([0, 0.125, 0.25, 0.375]);
  });

  it('says what is wrong, where', () => {
    const errors = (t) => parse(t).errors.map(e => [e.line, e.message]);
    expect(errors('loop a\n  swing 90\n  note c4')).toEqual([[2, expect.stringMatching(/50 \(straight\) to 75/)]]);
    expect(errors('loop a\n  step 1/8 triplet\n  swing 60\n  note c4')).toEqual([[3, expect.stringMatching(/Triplets/)]]);
    expect(errors('loop a\n  track b\n    note c4\n  swing 60')).toEqual([[4, expect.stringMatching(/before the first track/)]]);
    expect(errors('loop a\n  track b\n    phrase c\n      swing 60\n      note c4')).toEqual([[4, expect.stringMatching(/on the track/)]]);
  });

  it('a note recorded on a swung step is written on the step', () => {
    const timing = { origin: 10, seconds: 0.25, length: 4, swing: { swing: 60, unit: 1 } };
    const { step, late, duration } = placeNote(10.3, 10.5, timing);
    expect([step, late, duration]).toEqual([1, expect.closeTo(0, 6), expect.closeTo(1, 6)]);
  });
});

describe('seed', () => {
  const dice = (seed) => `loop a\n${seed}  pattern p\npattern p\n${Array.from({ length: 16 }, (_, i) => `  ${i + 1} c4 chance 50`).join('\n')}`;

  it('the same seed falls the same way; another differs; none differs each time', () => {
    const play = (seed) => starts(dice(seed), 8).join();
    expect(play('  seed 7\n')).toBe(play('  seed 7\n'));
    expect(play('  seed 7\n')).not.toBe(play('  seed 8\n'));
    expect(play('')).not.toBe(play(''));
  });

  it('tracks that share a seed don\'t roll alike', () => {
    const text = `${dice('').split('\n').slice(2).join('\n')}\nloop a\n  seed 7\n  track x\n    pattern p\n  track y\n    pattern p`;
    expect(starts(text, 8, { track: 'x' })).not.toEqual(starts(text, 8, { track: 'y' }));
  });
});

describe('edits from the strip', () => {
  const apply = (text, change) => {
    let out = text;
    for (const c of [change].flat().sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to ?? c.from);
    return out;
  };
  const cm = (text) => Text.of(text.split('\n'));

  it('a finer grid sounds the same: the same steps swing', () => {
    const text = 'loop a\n  step 1/8\n  swing 60\n  note c4\n  note d4\n';
    const fine = apply(text, refineGrid(cm(text), parse(text).loop, 1 / 16));
    expect(fine).toContain('swing 60 on 1/8');
    expect(starts(fine, 1)).toEqual(starts(text, 1));
    const triplets = 'loop a\n  step 1/8\n  note c4\n  note d4\n';
    const mixed = apply(triplets, refineGrid(cm(triplets), parse(triplets).loop, 1 / 24));
    expect(mixed).toContain('step 1/16 triplet');
    expect(starts(mixed, 1)).toEqual(starts(triplets, 1));
  });

  it('changing the step replaces the whole of it, and a second track shares the feel', () => {
    const text = 'loop a\n  step 1/8 triplet\n  note c4';
    expect(apply(text, changeStep(cm(text), parse(text).loop, '1/8'))).toBe('loop a\n  step 1/8\n  note c4');
    const flat = 'loop a\n  note c4\n  swing 60\n  seed 3';
    const two = apply(flat, addTrack(cm(flat), parse(flat).loop));
    expect(parse(two).errors).toEqual([]);
    expect(two).toBe('loop a\n  swing 60\n  seed 3\n  track main\n    note c4\n  track part2');
  });
});
