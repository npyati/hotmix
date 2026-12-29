/** Patterns made from patterns: play, then, and the lines that change them */
import { describe, it, expect, vi } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { LoopPlayer } from '../src/engine/loop-player.js';
import { eventsAt, heldLock } from '../src/dsl/pattern-turns.js';
import { fullPatternLine } from '../src/dsl/pattern-lines.js';
import { formatDocument } from '../src/editor/format.js';
import { newStepLine, playedRows, stepCells } from '../src/ui/step-row.js';

schemas.initializeChordValues();
const parse = (text) => new Parser(schemas, new InstanceStore()).parse(text);
const errors = (text) => parse(text).errors.map(e => [e.line, e.message]);

const PARTS = `oscillator a
  wave sine
pattern kick
  steps 4
  1 c2
  3 c2
pattern run
  steps 4
  1 c4
  2 d4
  3 e4
  4 f4
pattern long
  steps 8
  1 c3
  5 g3
`;
/** `groove` with these lines, on a loop of its own */
const groove = (lines, loop = '  pattern groove') => `${PARTS}pattern groove\n${lines.map(l => `  ${l}`).join('\n')}\nloop x\n${loop}`;
/** Its notes on the nth repeat, as "step pitch" */
function turn(lines, n = 0, { seed = 1, loop } = {}) {
  const result = parse(groove(lines, loop));
  expect(result.errors).toEqual([]);
  return eventsAt(result.loop, n, seed).map(e => `${Math.round((e.start + 1) * 100) / 100} ${e.pitch}`).join(', ');
}

/** What is booked at 120 bpm (a 1/16 is 0.125 s) */
function heard(text, seconds) {
  const result = parse(text);
  expect(result.errors).toEqual([]);
  const clock = { currentTime: 0 };
  const notes = [];
  let due = null;
  const player = new LoopPlayer({
    audioContext: clock, voices: new Map(), store: new InstanceStore(),
    transport: { lookahead: 0.05, cancel() { due = null; }, schedule: (at, run) => (due = { at, run }) },
    instrumentFor: () => null, _resumeIfNeeded() {},
  });
  player._sound = (ids, root, midi, when, end, v, p, o, { glides, lock }) => notes.push({ midi, when, end, lock, glides: glides ?? [] });
  player.start(result.loop, 120, 0);
  while (due && clock.currentTime < seconds) { const { at, run } = due; clock.currentTime = at; run(); }
  return { notes: notes.filter(n => n.when < seconds - 1e-9), player, clock };
}

describe('play and then', () => {
  it('plays patterns together, a shorter one repeating', () => {
    expect(turn(['play long', 'play kick'])).toBe('1 c3, 1 c2, 3 c2, 5 g3, 5 c2, 7 c2');
    expect(turn(['play kick', 'play long'])).toBe('1 c2, 1 c3, 3 c2, 5 c2, 5 g3, 7 c2');
  });
  it('then goes after everything above it', () => {
    expect(turn(['play kick', 'then run'])).toBe('1 c2, 3 c2, 5 c4, 6 d4, 7 e4, 8 f4');
    expect(parse(groove(['play kick', 'then run'])).loop.length).toBe(8);
  });
  it('keeps lengths that don\'t fit each other running', () => {
    const text = ['steps 6', 'play run'];
    expect(turn(text, 0)).toBe('1 c4, 2 d4, 3 e4, 4 f4, 5 c4, 6 d4');
    expect(turn(text, 1)).toBe('1 e4, 2 f4, 3 c4, 4 d4, 5 e4, 6 f4');
  });
  it('has its own steps as well, and plays patterns written later', () => {
    expect(turn(['steps 4', '2 g5', 'play kick'])).toBe('1 c2, 2 g5, 3 c2');
    expect(errors(`loop x\n  pattern a\npattern a\n  play b\npattern b\n  1 c3`)).toEqual([]);
  });
  it('plays the pattern a variable names', () => {
    expect(parse(`${PARTS}variable bank = run [run, kick]\npattern g\n  play bank\nloop x\n  pattern g`).loop.events).toHaveLength(4);
  });
});

describe('changes', () => {
  it('under a play they change that pattern only; at its own level, all above', () => {
    expect(turn(['play kick', 'play run', '  up 1 octave'])).toBe('1 c2, 1 c5, 2 d5, 3 c2, 3 e5, 4 f5');
    expect(turn(['play kick', 'up 2 semitones', 'play run'])).toBe('1 d2, 1 c4, 2 d4, 3 d2, 3 e4, 4 f4');
  });
  it('speed, reverse, start, late and early', () => {
    expect(turn(['play run', 'speed 2x'])).toBe('1 c4, 1.5 d4, 2 e4, 2.5 f4, 3 c4, 3.5 d4, 4 e4, 4.5 f4');
    expect(turn(['play run', 'speed 0.5x'], 0)).toBe('1 c4, 3 d4');
    expect(turn(['play run', 'speed 0.5x'], 1)).toBe('1 e4, 3 f4');
    expect(turn(['play run', 'reverse'])).toBe('1 f4, 2 e4, 3 d4, 4 c4');
    expect(turn(['play run', 'start from step 3'])).toBe('1 e4, 2 f4, 3 c4, 4 d4');
    expect(turn(['play run', 'late by half a step'], 0)).toBe('1.5 c4, 2.5 d4, 3.5 e4, 4.5 f4');
    expect(turn(['play run', 'late by 1 step'], 1)).toBe('1 f4, 2 c4, 3 d4, 4 e4');
    expect(turn(['play run', 'early by 1 step'], 0)).toBe('1 d4, 2 e4, 3 f4, 4 c4');
    expect(turn(['play run', 'down 1 octave', 'reverse', 'reverse'])).toBe('1 c3, 2 d3, 3 e3, 4 f3');
  });
  it('chance multiplies, swing swings that pattern', () => {
    const { loop } = parse(groove(['play run', '  chance 50', '  swing 60', 'chance 50']));
    expect(loop.events.map(e => e.chance)).toEqual([25, 25, 25, 25]);
    expect(loop.events[1].swing).toEqual({ swing: 60, unit: 1, from: 0 });
  });
});

describe('every and sometimes', () => {
  it('apply on their times round only', () => {
    const lines = ['play run', 'every 3rd time', '  reverse'];
    const plain = '1 c4, 2 d4, 3 e4, 4 f4';
    expect([0, 1, 2, 3, 4, 5].map(n => turn(lines, n) === plain)).toEqual([true, true, false, true, true, false]);
  });
  it('can play something extra, or change speed from the start', () => {
    const lines = ['play kick', 'every 2nd time', '  play run', '    up 1 octave'];
    expect(turn(lines, 0)).toBe('1 c2, 3 c2');
    expect(turn(lines, 1)).toBe('1 c2, 1 c5, 2 d5, 3 c2, 3 e5, 4 f5');
    expect(turn(['play run', 'every 2nd time', '  speed 0.5x'], 1)).toBe('1 c4, 3 d4');
  });
  it('nest: the inner one counts the times the outer applies', () => {
    const lines = ['play kick', 'every 2nd time', '  every 2nd time', '    up 1 octave'];
    expect([0, 1, 2, 3].map(n => turn(lines, n))).toEqual(['1 c2, 3 c2', '1 c2, 3 c2', '1 c2, 3 c2', '1 c3, 3 c3']);
  });
  it('count the times the pattern plays, even twice in a line', () => {
    const lines = ['play kick', 'every 2nd time', '  up 1 octave'];
    expect(turn(lines, 0, { loop: '  pattern groove groove' })).toBe('1 c2, 3 c2, 5 c3, 7 c3');
  });
  it('sometimes falls about as often as it says, the same way for the same seed', () => {
    const { loop } = parse(groove(['play kick', 'sometimes 30%', '  up 1 octave']));
    const up = (seed) => Array.from({ length: 1000 }, (_, n) => eventsAt(loop, n, seed)[0].pitch === 'c3');
    expect(up(5)).toEqual(up(5));
    expect(up(5)).not.toEqual(up(6));
    const share = up(5).filter(Boolean).length / 1000;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.35);
  });
});

describe('as it plays', () => {
  it('each repeat sounds its own notes, and the strip shows them', () => {
    const { notes, player, clock } = heard(groove(['play run', 'every 2nd time', '  reverse']), 2);
    expect(notes.map(n => n.midi)).toEqual([60, 62, 64, 65, 65, 64, 62, 60, 60, 62, 64, 65, 65, 64, 62, 60]);
    expect(notes.map(n => n.when)).toEqual(notes.map((_, i) => expect.closeTo(i * 0.125, 9)));
    clock.currentTime = 1.51;
    expect(player.position().event.pitch).toBe('f4');
    expect(player.position().loop).toBe(player.position().loop);
  });
  it('phrases in tracks vary too', () => {
    const { loop } = parse(groove(['play kick', 'every 2nd time', '  up 1 octave'], '  track t\n    phrase p\n      pattern groove'));
    expect(loop.tracks[0].phrases[0].turns).toHaveLength(1);
    expect(loop.tracks[0].turns).toHaveLength(1);
  });
  it('an edit of a later time round is a change; a comment isn\'t', () => {
    const { player } = heard(groove(['play kick', 'every 4th time', '  up 1 octave']), 0.1);
    const queue = (lines) => { player.queue(parse(groove(lines)).loop, 120); return player.pending; };
    expect(queue(['play kick', '# hello', 'every 4th time', '  up 1 octave'])).toBe(false);
    expect(queue(['play kick', 'every 4th time', '  up 2 octaves'])).toBe(true);
  });
  it('a slide goes to the next note of its own layer', () => {
    const text = (lines) => `oscillator a\n  wave sine\npattern bass\n  steps 4\n  1 c2 slide\n  3 g2\npattern hat\n  steps 4\n  2 c6\n  3 c6\npattern both\n${lines}\nloop x\n  pattern both`;
    for (const lines of ['  play bass\n  play hat', '  play bass\n  play hat\n  every 9th time\n    reverse']) {
      const { notes } = heard(text(lines), 0.5);
      expect(notes.map(n => n.midi)).toEqual([36, 84, 84]);
      expect(notes[0].glides.map(g => [g.midi, g.when])).toEqual([[43, expect.closeTo(0.25, 9)]]);
    }
  });
  it('a slide carries over from one repeat to the next', () => {
    const { notes } = heard(`oscillator a\n  wave sine\npattern b\n  steps 2\n  1 c2\n  2 d2 slide\npattern g\n  play b\n  every 2nd time\n    up 1 octave\nloop x\n  pattern g`, 0.5);
    expect(notes.map(n => n.midi)).toEqual([36, 38, 50]);
    expect(notes[1].glides[0].midi).toBe(48);
  });
});

describe('mistakes are named on their line', () => {
  const first = PARTS.split('\n').length + 1;
  const wrong = (lines) => errors(groove(lines));
  it.each([
    [['play nothing'], 0, /No pattern named "nothing"/],
    [['play groove'], 0, /can't play itself: groove plays groove/],
    [['reverse'], 0, /nothing above/],
    [['then kick'], 0, /Nothing comes before/],
    [['play kick', 'speed 99x'], 1, /0.125x to 8x/],
    [['play kick', '  play run'], 1, /own level, or under/],
    [['play kick', '  then run'], 1, /makes the pattern longer/],
    [['play kick', 'every 4th time'], 1, /indented under it/],
    [['play kick', 'reverse', '  up 1 octave'], 2, /Nothing goes under/],
    [['play kick', '1 c3'], 1, /above the lines/],
    [['play kick', '  gate 50'], 1, /can't go here/],
    [['play kick', 'up 9 octaves'], 1, /out of range/],
    [['play kick', 'start from step 9'], 1, /4 steps to start from/],
    [['play kick', 'late by a lot'], 1, /half a step/],
  ])('%j', (lines, at, message) => {
    expect(wrong(lines)).toEqual([[first + at, expect.stringMatching(message)]]);
  });
  it('a circle is named once, and too many notes is an error, not a hang', () => {
    expect(errors('pattern a\n  play b\npattern b\n  play a')).toEqual([[4, expect.stringMatching(/a plays b plays a/)]]);
    const doubling = Array.from({ length: 30 }, (_, i) => `pattern p${i + 1}\n  play p${i}\n  play p${i}`).join('\n');
    const found = errors(`pattern p0\n  1 c3\n${doubling}`);
    expect(found[0][1]).toMatch(/more than 1024 notes/);
    const many = `${PARTS}pattern g\n  play run\n${Array.from({ length: 40 }, () => '  late by 0.1 steps\n  every 2nd time\n    reverse').join('\n')}\nloop x\n  pattern g`;
    const start = performance.now();
    const { loop } = parse(many);
    for (let n = 0; n < 8; n++) eventsAt(loop, n, 1);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('writing', () => {
  it('Format Document writes short forms out and keeps what is under what', () => {
    const text = 'pattern groove\n   play kick\n   play hats\n      speed 2\n      up 7\n   every 4\n      late .5\n   sometimes 30\n      reverse';
    expect(formatDocument(text).trim()).toBe('pattern groove\n  play kick\n  play hats\n    speed 2x\n    up 7 semitones\n  every 4th time\n    late by half a step\n  sometimes 30%\n    reverse');
    expect(['every 2', 'every 11', 'every 22', 'down 1 octaves', 'early 1', 'c3 is a note'].map(fullPatternLine))
      .toEqual(['every 2nd time', 'every 11th time', 'every 22nd time', 'down 1 octave', 'early by 1 step', 'c3 is a note']);
  });
  it('the panel lists what plays by the pattern it is from, with its line', () => {
    const store = new InstanceStore();
    new Parser(schemas, store).parse(groove(['play kick', 'play run', 'every 2nd time', '  up 1 octave']));
    const rows = playedRows(store.patterns.get('groove'), 1);
    expect(rows.map(r => [r.name, r.notes.map(e => e.pitch)])).toEqual([['kick', ['c3', 'c3']], ['run', ['c5', 'd5', 'e5', 'f5']]]);
    expect(rows[0].notes[0].line).toBe(5);
  });
});

describe('slides in a row', () => {
  const slid = (rows, seconds, { steps = 8, extra = '', loop = '' } = {}) => heard(
    `oscillator a\n  wave sine\npattern p\n  steps ${steps}\n${rows.map(r => `  ${r}`).join('\n')}\n${extra}loop x\n${loop}  pattern p`, seconds).notes;
  const path = (n) => [n.midi, ...n.glides.map(g => g.midi)];
  const varied = `pattern g\n  play p\n  every 50th time\n    reverse\n`;

  it('carry one note through every step to the end of the last', () => {
    const [two, ...rest] = slid(['1 c2 slide', '2 d2 slide', '3 e2'], 1);
    expect(rest).toEqual([]);
    expect(path(two)).toEqual([36, 38, 40]);
    expect(two.glides.map(g => g.when)).toEqual([0.125, 0.25].map(t => expect.closeTo(t, 9)));
    expect(two.end).toBeCloseTo(0.25 + 0.1, 9);
    expect(slid(['1 c2 slide', '2 d2 slide', '3 e2 slide', '4 f2', '6 g2'], 1).map(path)).toEqual([[36, 38, 40, 41], [43]]);
  });

  it('cross the end of the loop, in fixed and in varying patterns', () => {
    const rows = ['1 c2 slide', '2 d2', '3 e2 slide', '4 f2 slide'];
    // The first time, step 1 starts by itself; after that the run reaches it
    const expected = [[36, 38], [40, 41, 36, 38], [40, 41, 36, 38]];
    expect(slid(rows, 1, { steps: 4 }).map(path)).toEqual(expected);
    const text = `oscillator a\n  wave sine\npattern p\n  steps 4\n${rows.map(r => `  ${r}`).join('\n')}\n${varied}loop x\n  pattern g`;
    expect(heard(text, 1).notes.map(path)).toEqual(expected);
  });

  it('start again on each repeat when every step slides', () => {
    expect(slid(['1 c2 slide', '2 d2 slide'], 0.75, { steps: 2 }).map(path)).toEqual([[36, 38], [36, 38], [36, 38]]);
  });

  it('a step whose slider stayed silent starts by itself, and slides on', () => {
    const notes = slid(['1 c2 slide chance 50', '2 d2 slide', '3 e2'], 40, { steps: 4, loop: '  seed 3\n' }).map(path);
    expect(notes).toHaveLength(80);
    const whole = notes.filter(n => n[0] === 36);
    expect(whole.length).toBeGreaterThan(20);
    expect(whole.length).toBeLessThan(60);
    for (const n of notes) expect(n).toEqual(n[0] === 36 ? [36, 38, 40] : [38, 40]);
  });

  it('a slide carries on through a step whose own chance is low', () => {
    const notes = slid(['1 c2 slide', '2 d2 slide chance 1', '3 e2'], 5, { steps: 4 }).map(path);
    expect(notes).toEqual(Array.from({ length: 10 }, () => [36, 38, 40]));
  });
});

describe('spread', () => {
  const steps = (line) => turn([line]).split(', ').map(e => Number(e.split(' ')[0]));
  it('puts notes as evenly as the steps allow, the first on step 1', () => {
    expect(steps('spread c2 3 times over 8 steps')).toEqual([1, 4, 7]);
    expect(steps('spread c2 4 times over 16 steps')).toEqual([1, 5, 9, 13]);
    expect(steps('spread c2 8 times over 8 steps')).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (let over = 1; over <= 24; over++) {
      for (let times = 1; times <= over; times++) {
        const at = steps(`spread c2 ${times} times over ${over} steps`);
        const gaps = at.map((s, i) => (at[i + 1] ?? at[0] + over) - s);
        expect(at).toHaveLength(times);
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
      }
    }
  });
  it('plays along with others, takes lines under it and a step\'s own words', () => {
    expect(turn(['spread c2 2 times over 4 steps', 'spread c5 1 time over 4 steps', '  start from step 3'])).toBe('1 c2, 3 c2, 3 c5');
    const { loop } = parse(groove(['spread c2 2 times over 4 steps accent chance 50 chord minor']));
    expect(loop.events[1]).toMatchObject({ velocity: 127, chance: 50, chord: 'minor', start: 2 });
    expect(turn(['play kick', 'every 2nd time', '  spread c5 2 times over 4 steps'], 1)).toBe('1 c2, 1 c5, 3 c2, 3 c5');
  });
});

describe('patterns that move settings', () => {
  const DOC = `variable cutoff = 1000 [200, 8000]
oscillator a
  wave sine
  filter tone
lowpass tone
  frequency cutoff
pattern bass
  steps 8
  1 c2
  3 c2
  5 c2 cutoff 5000
  7 c2
pattern opening
  steps 6
  1 cutoff 400
  4 cutoff 3000
`;
  const played = (text) => { const r = parse(DOC + text); expect(r.errors).toEqual([]); return r.loop; };
  const cutoffs = (loop, n = 0) => eventsAt(loop, n, 1).map(e => heldLock(e)?.variables.cutoff ?? null);
  const both = (lines) => played(`pattern g\n${lines.map(l => `  ${l}`).join('\n')}\nloop x\n  pattern g`);

  it('hold each value until the next, at their own length against the notes', () => {
    const loop = both(['play bass', 'play opening']);
    expect(loop.length).toBe(8);
    // Steps 1 3 5 7, then 9 11 13 15 of a pattern that comes round every 6
    expect(cutoffs(loop, 0)).toEqual([400, 400, 5000, 400]);
    expect(cutoffs(loop, 1)).toEqual([400, 3000, 5000, 400]);
    expect(cutoffs(both(['play opening', 'play bass']), 1)).toEqual(cutoffs(loop, 1));
  });
  it('take the same changes as notes do', () => {
    const at = (line) => cutoffs(both(['spread c2 6 times over 6 steps', 'play opening', `  ${line}`]));
    expect(at('chance 50')).toEqual([400, 400, 400, 3000, 3000, 3000]);
    expect(at('reverse')).toEqual([3000, 3000, 3000, 400, 400, 400]);
    expect(at('speed 3x')).toEqual([400, 3000, 400, 3000, 400, 3000]);
    expect(at('start from step 3')).toEqual([400, 3000, 3000, 3000, 400, 400]);
    expect(at('up 1 octave')).toEqual([400, 400, 400, 3000, 3000, 3000]);
    expect(at('late by 1 step')).toEqual([null, 400, 400, 400, 3000, 3000]);
  });
  it('can sit among a pattern\'s own notes, and stay there', () => {
    const loop = played(`pattern own
  steps 4
  1 c3
  2 cutoff 700
  2 e3
  3 tone.resonance 9 cutoff 800
  4 g3
pattern g
  play own
  play bass
loop x
  pattern g`);
    const locks = eventsAt(loop, 0, 1).map(e => [e.pitch, heldLock(e)?.variables.cutoff, heldLock(e)?.settings.length]);
    // Step 1 still has what the last time round left
    expect(locks.filter(l => l[0] !== 'c2').slice(0, 3)).toEqual([['c3', 800, 1], ['e3', 700, 1], ['g3', 800, 1]]);
    expect(locks.filter(l => l[0] === 'c2').map(l => l[1])).toEqual([undefined, undefined, 5000, undefined]);
  });
  it('reach the notes as they are booked', () => {
    const { notes } = heard(`${DOC}pattern g\n  play bass\n  play opening\nloop x\n  pattern g`, 1);
    expect(notes).toHaveLength(4);
    expect(notes.map(n => n.lock.variables.cutoff)).toEqual([400, 400, 5000, 400]);
  });
  it('name their mistakes', () => {
    const wrong = (text) => errors(DOC + text);
    const first = DOC.split('\n').length;
    expect(wrong('loop x\n  pattern opening')).toEqual([[first + 1, expect.stringMatching(/has no notes/)]]);
    expect(wrong('pattern b\n  1 cutof 400')).toEqual([[first + 1, expect.stringMatching(/No variable named "cutof"/)]]);
    expect(wrong('pattern b\n  steps 4\n  5 cutoff 400')).toEqual([[first + 2, expect.stringMatching(/has 4 steps/)]]);
    expect(wrong('pattern b\n  1 cutoff 400\n  1 cutoff 500')).toEqual([[first + 2, expect.stringMatching(/already written/)]]);
    expect(wrong('pattern b\n  1 h3 accent')).toEqual([[first + 1, expect.stringMatching(/Invalid pitch/)]]);
    expect(wrong('pattern b\n  spread 3 c2 over 8 steps')).toEqual([[first + 1, expect.stringMatching(/spread c2 3 times over 8 steps/)]]);
    expect(wrong('pattern b\n  spread c2 9 times over 8 steps')).toEqual([[first + 1, expect.stringMatching(/no more times than steps/)]]);
  });
  it('show in the panel, where an empty step repeats the setting', () => {
    const store = new InstanceStore();
    new Parser(schemas, store).parse(DOC);
    const opening = store.patterns.get('opening');
    expect(stepCells(opening).map(c => c.moves)).toEqual(['cutoff 400', null, null, 'cutoff 3000', null, null]);
    expect(newStepLine(opening, 4, () => '  4 cutoff 3000').text).toBe('  5 cutoff 3000');
  });
  it('an edit to a value is a change to what plays', () => {
    const text = (v) => `${DOC.replace('cutoff 3000', `cutoff ${v}`)}pattern g\n  play bass\n  play opening\nloop x\n  pattern g`;
    const { player } = heard(text(3000), 0.1);
    player.queue(parse(text(3000)).loop, 120);
    expect(player.pending).toBe(false);
    player.queue(parse(text(3100)).loop, 120);
    expect(player.pending).toBe(true);
  });
  it('Format Document writes spread in full', () => {
    expect(fullPatternLine('spread c2 3 over 8')).toBe('spread c2 3 times over 8 steps');
    expect(fullPatternLine('spread c2 1 over 4 accent')).toBe('spread c2 1 time over 4 steps accent');
  });
});

describe('loading', () => {
  // These files import each other: any of them may be the first one loaded
  it.each(['pattern-lines', 'pattern-turns', 'pattern', 'loop', 'timing'])('%s can load first', async (name) => {
    vi.resetModules();
    await expect(import(`../src/dsl/${name}.js`)).resolves.toBeTruthy();
  });
});
