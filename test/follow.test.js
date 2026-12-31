/** Notes that follow an lfo: `follow drift in pitch by 1 octave` */
import { describe, it, expect, vi } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { LoopPlayer } from '../src/engine/loop-player.js';
import { TrackPlayer } from '../src/engine/track-player.js';
import { fullPatternLine } from '../src/dsl/pattern-lines.js';
import { readingOf, followed } from '../src/dsl/follow.js';
import { SCALES } from '../src/dsl/scales.js';
import { playedRows } from '../src/ui/step-row.js';
import { hints, hintChange } from '../src/editor/hints.js';

schemas.initializeChordValues();
function parse(text) {
  const store = new InstanceStore();
  return { ...new Parser(schemas, store).parse(text), store };
}
const errors = (text) => parse(text).errors.map(e => [e.line, e.message]);

const doc = ({ rate = '3 beats', wave = 'triangle', key = 'key d minor', follow = ['pitch by 1 octave'], pattern = [], loop = ['pattern p'], more = '' } = {}) => `oscillator a
master
  tempo 120
  ${key}
lfo drift
  rate ${rate}
  wave ${wave}
pattern p
  steps 4
  step 1/4
  1 d4
  2 d4
  3 d4
  4 d4
${follow.map(f => `  follow drift in ${f}\n`).join('')}${pattern.map(l => `  ${l}\n`).join('')}loop x
  step 1/4
${loop.map(l => `  ${l}\n`).join('')}${more}`;

/** Plays at 120 bpm (a beat is 0.5 s); `edits` are [time, text] */
function heard(text, seconds, { edits = [], tracks = false, tempo } = {}) {
  const clock = { currentTime: 0 };
  const notes = [];
  const booked = [];
  const result = parse(text);
  expect(result.errors).toEqual([]);
  const engine = {
    audioContext: clock, voices: new Map(), store: result.store,
    transport: { lookahead: 0.05, cancel(it) { const i = booked.indexOf(it); if (i >= 0) booked.splice(i, 1); }, schedule: (at, run) => { const it = { at, run }; booked.push(it); return it; } },
    instrumentFor: () => null, chordTable: { minor7: [0, 3, 7, 10] }, _resumeIfNeeded() {},
  };
  const sound = vi.spyOn(LoopPlayer.prototype, '_sound').mockImplementation((ids, root, midi, when, end, velocity) => {
    notes.push({ midi, when, end, velocity });
  });
  const player = tracks ? new TrackPlayer(engine) : new LoopPlayer(engine);
  player.start(result.loop, tempo ?? 120, 0);
  while (booked.length) {
    booked.sort((a, b) => a.at - b.at);
    if (booked[0].at >= seconds) break;
    while (edits.length && edits[0][0] <= booked[0].at) {
      const [at, text] = edits.shift();
      clock.currentTime = at;
      const next = parse(text);
      expect(next.errors).toEqual([]);
      engine.store = next.store;
      player.queue(next.loop, next.loopTempo);
      booked.sort((a, b) => a.at - b.at);
    }
    const { at, run } = booked.shift();
    clock.currentTime = Math.max(clock.currentTime, at);
    run();
  }
  sound.mockRestore();
  return notes.filter(n => n.when < seconds - 1e-9).sort((a, b) => a.when - b.when);
}
const pitches = (notes) => notes.map(n => n.midi);

describe('follow', () => {
  it('moves pitch with the wave, and comes round when the wave and the pattern do', () => {
    const notes = pitches(heard(doc(), 24));
    expect(notes).toHaveLength(48);
    expect(notes[0]).toBe(62);
    const bars = Array.from({ length: 12 }, (_, i) => notes.slice(i * 4, i * 4 + 4).join(' '));
    // 3 beats against 4: twelve beats, or three bars
    expect(new Set(bars.slice(0, 3)).size).toBe(3);
    for (let i = 3; i < 12; i++) expect(bars[i]).toBe(bars[i - 3]);
  });
  it('repeats each time when the wave fits the pattern', () => {
    const notes = pitches(heard(doc({ rate: '4 beats' }), 8));
    expect(notes).toEqual([62, 74, 62, 50, 62, 74, 62, 50, 62, 74, 62, 50, 62, 74, 62, 50]);
  });
  it('stays in the key, and reaches no further than the line says', () => {
    const notes = pitches(heard(doc({ rate: '0.31', wave: 'sine' }), 60));
    const inKey = new Set(SCALES.minor.map(s => (s + 2) % 12));
    expect(notes.filter(n => !inKey.has(n % 12))).toEqual([]);
    expect(Math.min(...notes)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...notes)).toBeLessThanOrEqual(74);
    expect(new Set(notes).size).toBeGreaterThan(8);
  });
  it('moves in semitones with no key, and keeps a chord in one', () => {
    const free = pitches(heard(doc({ rate: '0.31', key: 'volume 80' }), 60));
    expect(new Set(free.map(n => n % 12)).size).toBe(12);
    const chords = heard(doc({ rate: '0.31' }).replace(/d4$/gm, 'd4 chord minor7'), 60);
    const inKey = new Set(SCALES.minor.map(s => (s + 2) % 12));
    expect(chords.length).toBeGreaterThan(300);
    expect(chords.filter(n => !inKey.has(n.midi % 12))).toEqual([]);
  });
  it('sets velocity and length, either way up', () => {
    const notes = heard(doc({ rate: '4 beats', follow: ['velocity from 40 to 120', 'length from 3 to 1 steps'] }), 2);
    expect(notes.map(n => n.velocity)).toEqual([80, 120, 80, 40]);
    expect(notes.map(n => Math.round((n.end - n.when) * 1000) / 500)).toEqual([2, 1, 2, 3]);
    expect(pitches(notes)).toEqual([62, 62, 62, 62]);
  });
  it('counts lengths in the steps of where the line is', () => {
    const [note] = heard(doc({ rate: '4 beats', follow: ['length from 1 to 1'], pattern: ['speed 2x'] }), 2);
    expect(note.end - note.when).toBeCloseTo(0.25);
  });
  it('plays the same every time, a random wave too', () => {
    const text = doc({ rate: '1 beat', wave: 'random' });
    const once = pitches(heard(text, 30));
    expect(new Set(once).size).toBeGreaterThan(6);
    expect(pitches(heard(text, 30))).toEqual(once);
  });
  it('reads the wave where a note is played, after the lines below it', () => {
    const plain = pitches(heard(doc({ rate: '4 beats' }), 2));
    expect(pitches(heard(doc({ rate: '4 beats', pattern: ['reverse'] }), 2))).toEqual(plain);
  });
  it('applies on some times only under every', () => {
    const text = doc({ rate: '4 beats', follow: [], pattern: ['every 2nd time', '  follow drift in pitch by 1 octave'] });
    expect(pitches(heard(text, 4))).toEqual([62, 62, 62, 62, 62, 74, 62, 50]);
  });
  it('two tracks following one wave agree, whatever else each plays', () => {
    const text = doc({ rate: '5 beats', loop: ['track one', '  pattern p', 'track two', '  rest for 4', '  pattern p'] });
    const notes = heard(text, 8, { tracks: true });
    const at = Map.groupBy(notes, n => n.when.toFixed(3));
    const both = [...at.values()].filter(list => list.length === 2);
    expect(both).toHaveLength(8);
    for (const [a, b] of both) expect(a.midi).toBe(b.midi);
  });
  it('carries on through an edit, and a track that joins reads it there', () => {
    const text = doc({ rate: '7 beats', loop: ['track one', '  pattern p'] });
    const untouched = heard(text, 14, { tracks: true });
    const joined = text.replace('    pattern p\n', '    volume 90\n    pattern p\n  track two\n    pattern p\n');
    const edited = heard(text, 14, { tracks: true, edits: [[3.2, joined]] });
    const when = Map.groupBy(edited, n => n.when.toFixed(3));
    expect(edited.length).toBeGreaterThan(untouched.length);
    for (const n of untouched) for (const m of when.get(n.when.toFixed(3))) expect(m.midi).toBe(n.midi);
  });
  it('carries on through a song', () => {
    const song = (rows) => doc({ rate: '7 beats', loop: ['track one', '  phrase a', '    pattern p', '  phrase b', '    pattern p'], more: `song\n${rows}` });
    const one = heard(song('  4 bars one\n'), 8, { tracks: true });
    const two = heard(song('  1 bar one.a\n  1 bar one.b\n  2 bars one.a\n'), 8, { tracks: true });
    expect(one).toHaveLength(16);
    expect(pitches(two)).toEqual(pitches(one));
  });
  it('an edit to the wave or the key is a change of plan', () => {
    const edit = doc({ rate: '4 beats' });
    expect(pitches(heard(doc({ rate: '4 beats', key: 'key c# major' }), 8, { edits: [[1, edit]] })).slice(-4)).toEqual([62, 74, 62, 50]);
  });
});

describe('what the text and the page say', () => {
  it('writes short forms in full', () => {
    expect(fullPatternLine('follow a in pitch 12')).toBe('follow a in pitch by 12 semitones');
    expect(fullPatternLine('follow a in pitch 1 octave')).toBe('follow a in pitch by 1 octave');
    expect(fullPatternLine('follow a in velocity 40 to 120')).toBe('follow a in velocity from 40 to 120');
    expect(fullPatternLine('follow a in length 0.5 to 3')).toBe('follow a in length from 0.5 to 3 steps');
  });
  it('says what is wrong, on its line', () => {
    const wrong = (follow) => errors(doc({ follow: [follow] }));
    for (const line of ['pitch', 'pitch by 0', 'volume from 1 to 2', 'velocity from 0 to 200', 'length from 0 to 2']) {
      expect(wrong(line)).toEqual([[15, expect.stringMatching(/Say which lfo, what it moves and how far/)]]);
    }
    expect(wrong('pitch by 9 octaves')).toEqual([[15, expect.stringMatching(/out of range/)]]);
    expect(errors(doc().replace('follow drift', 'follow drfit'))).toEqual([[15, 'No lfo named "drfit". Write one at the left margin, e.g. "lfo drfit" with "rate 7 beats" under it, or follow "drift".']]);
    expect(errors(doc().replace('follow drift', 'follow a'))).toEqual([[15, '"a" is an oscillator. Follow an lfo, such as "drift".']]);
  });
  it('works in a module', () => {
    const text = `module sway\n  input\n  setting wave = drift\n  setting amount = 7\n  follow wave in pitch by amount semitones\n${doc({ rate: '4 beats', key: 'volume 80', follow: [], pattern: ['sway', '  amount 12'] })}`;
    expect(pitches(heard(text, 2))).toEqual([62, 74, 62, 50]);
  });
  it('shows the notes that will play, at rest and in the panel', () => {
    const { loop, store } = parse(doc({ rate: '3 beats' }));
    expect(loop.events.map(e => e.midi)).toEqual(pitches(heard(doc({ rate: '3 beats' }), 2)));
    const p = store.patterns.get('p');
    const waves = { reading: readingOf(store, p.whole.turn.follows), tempo: 120 };
    const all = pitches(heard(doc({ rate: '3 beats' }), 4));
    expect([0, 1].flatMap(n => playedRows(p, n, waves)[0].notes.map(e => e.midi))).toEqual(all);
    expect(playedRows(p, 0, waves)[0].notes[1].pitch).toBe(loop.events[1].pitch);
  });
  it('a wave that is gone moves nothing', () => {
    const event = { midi: 60, follow: [{ lfo: 'x', what: 'pitch', by: 12 }] };
    expect(followed(event, 1, { reading: readingOf(new InstanceStore(), ['x']) }).midi).toBe(60);
  });
  it('is offered at the cursor, with an lfo when there is none', () => {
    const take = (text, label) => {
      const head = text.indexOf('  1 d4') + 6;
      const items = hints(text, head).groups.flatMap(g => g.items);
      const item = items.find(i => label.test(i.label));
      const { from, to, insert } = hintChange(text, head, item.act);
      return text.slice(0, from) + insert + text.slice(to);
    };
    const bare = 'oscillator a\n\npattern p\n  1 d4\n\nloop x\n  pattern p\n';
    const written = take(bare, /^follow \S+ in pitch/);
    expect(written).toMatch(/^lfo \w+\n {2}rate 7 beats/m);
    expect(errors(written)).toEqual([]);
    const known = take(doc({ follow: [] }), /^follow drift in length/);
    expect(known).toContain('  follow drift in length from 0.5 to 3 steps\n');
    expect(errors(known)).toEqual([]);
    // Half typed: the lfo, and what it can move
    const half = doc({ follow: [] }).replace('loop x', '  follow dr\nloop x');
    const head = half.indexOf('follow dr') + 9;
    const { groups, typed } = hints(half, head);
    const act = groups.flatMap(g => g.items).find(i => i.label === 'drift in pitch by 1 octave').act;
    const c = hintChange(half, head, act, typed);
    const whole = half.slice(0, c.from) + c.insert + half.slice(c.to);
    expect(whole).toContain('  follow drift in pitch by 1 octave\n');
    expect(errors(whole)).toEqual([]);
  });
});
