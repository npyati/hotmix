/** Lists and repeating lines: written out before the document is read */
import { describe, it, expect } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { expandModules } from '../src/dsl/modules.js';
import { eventsAt } from '../src/dsl/pattern-turns.js';
import { formatDocument } from '../src/editor/format.js';
import { addTrack, changeTrackVolume, resizeNote, snapNotes } from '../src/editor/loop-edits.js';
import { newStepLine } from '../src/ui/step-row.js';
import { missingSamples } from '../src/engine/samples.js';
import { Text } from '@codemirror/state';

schemas.initializeChordValues();
function read(text) {
  const store = new InstanceStore();
  return { ...new Parser(schemas, store).parse(text), store };
}
const clean = (text) => { const r = read(text); expect(r.errors).toEqual([]); return r; };
const out = (text) => expandModules(text).text.split('\n').filter(l => l.trim());
const wrong = (text) => read(text).errors.map(e => [text.split('\n')[e.line - 1].trim(), e.message]);

describe('for each and repeat', () => {
  it('write their lines once for each word or number', () => {
    expect(out('list kit = kick snare\nfor each drum in kit numbered n\n  pad n\n    note drum-beat_n drum.wav drums')).toEqual([
      'pad 1', '  note kick-beat_1 kick.wav drums', 'pad 2', '  note snare-beat_2 snare.wav drums']);
    expect(out('for each drum in kick, snare\n  x drum')).toEqual(['x kick', 'x snare']);
    expect(out('repeat 3 as n from 1 by 4\n  n c2')).toEqual(['1 c2', '5 c2', '9 c2']);
    expect(out('repeat 2 times\n  x')).toEqual(['x', 'x']);
    expect(out('for each drum in a b numbered spot from b1\n  note spot')).toEqual(['note b1', 'note c2']);
    expect(out('repeat 2 as n\n  repeat 2 as m\n    x n m')).toEqual(['x 1 1', 'x 1 2', 'x 2 1', 'x 2 2']);
  });
  it('make a kit: a sound on each note', () => {
    const text = 'list kit = kick snare hat\nfor each drum in kit numbered spot from c2\n  note spot\n    sample drum\n      file drum.wav\n      root spot';
    const { store } = clean(text);
    expect(store.getTriggersByType('note').sort()).toEqual(['note_c#2', 'note_c2', 'note_d2']);
    expect(missingSamples('for each drum in kick snare\n  sample drum\n    file drum.wav')).toEqual(['kick.wav', 'snare.wav']);
  });
  it('work in a pattern, with sums in settings elsewhere', () => {
    const { loop, store } = clean('variable cut = 100\noscillator a\n  volume cut\npattern p\n  steps 16\n  repeat 4 as n from 1 by 4\n    n c2 accent\n  repeat 2\n    up 1 octave\nloop x\n  pattern p');
    expect(eventsAt(loop, 0, 1).map(e => [e.start, e.pitch, e.velocity])).toEqual([[0, 'c4', 127], [4, 'c4', 127], [8, 'c4', 127], [12, 'c4', 127]]);
    expect(store.patterns.get('p').hits).toHaveLength(4);
    clean('oscillator a\nrepeat 3 as n\n  oscillator voice_n\n    volume n * 10 + 5');
  });
  it('write tracks, song sections and names within a play', () => {
    const { loop } = clean('list parts = low high\noscillator a\nfor each voice in parts\n  pattern voice-line\n    1 c3\npattern all\n  for each voice in parts\n    play voice-line\n      reverse\nloop x\n  for each voice in parts\n    track voice\n      pattern voice-line\n  track both\n    pattern all\nsong\n  repeat 3\n    2 bars low high\n    1 bar both');
    expect(loop.tracks.map(t => t.name)).toEqual(['low', 'high', 'both']);
    expect(loop.song.sections).toHaveLength(6);
  });
  it('work inside modules, which can be used inside them', () => {
    expect(clean('module rolls\n  setting count = 2 [1, 8]\n  setting note = c5\n  steps 8\n  repeat count as n\n    n note\npattern p\n  rolls\n    count 5\noscillator a\nloop x\n  pattern p').loop.events).toHaveLength(5);
    const echoes = 'module taps\n  setting count = 2 [1, 8]\n  repeat count as n\n    delay tap_n\n      time n * 100\n';
    const { store } = clean(`${echoes}for each drum in kick snare\n  oscillator drum\n    taps\n      count 3`);
    expect(Object.keys(store.components.global.delays)).toHaveLength(6);
    expect(wrong('module taps\n  repeat 2 as n\n    n c3\noscillator a\n  taps')).toEqual([['taps', expect.stringMatching(/changes a pattern/)]]);
    expect(wrong('module two\n  repeat 2\n    play k\npattern k\n  1 c3\npattern p\n  play k\n    two')).toEqual([['two', expect.stringMatching(/can't go under "play"/)]]);
  });
  it('leave an envelope\'s own repeat alone', () => {
    expect(expandModules('envelope e\n  repeat on').changed).toBe(false);
    clean('envelope e\n  attack 10\n  repeat on\noscillator a\n  envelope e');
  });
});

describe('their mistakes', () => {
  it('are named on their line', () => {
    expect(wrong('for each drum in kit\n  oscillator drum')).toEqual([['for each drum in kit', expect.stringMatching(/No list named "kit"/)]]);
    expect(wrong('repeat 2 as n')).toEqual([['repeat 2 as n', expect.stringMatching(/Indent the lines/)]]);
    expect(wrong('repeat lots\n  oscillator a')).toEqual([['repeat lots', expect.stringMatching(/from 1 to 128/)]]);
    expect(wrong('repeat 500\n  oscillator a')).toHaveLength(1);
    expect(wrong('for drum in kit\n  oscillator drum')).toEqual([['for drum in kit', expect.stringMatching(/for each drum in kit/)]]);
    expect(wrong('for each note in c2 d2\n  note note')).toEqual([['for each note in c2 d2', expect.stringMatching(/already means something/)]]);
    expect(wrong('repeat 2 as n from g9\n  note n')).toEqual([['repeat 2 as n from g9', expect.stringMatching(/Count from/)]]);
    expect(wrong('pattern p\n  3 c2\n  repeat 2 as n from 3\n    n d2')).toEqual([['n d2', 'Step 3 is already written on line 2.']]);
    expect(wrong('list = a b')).toEqual([['list = a b', expect.stringMatching(/list kit = kick snare hat/)]]);
    expect(wrong('list a = b\nlist a = c')).toEqual([['list a = c', expect.stringMatching(/already exists/)]]);
    expect(wrong('repeat 3 as n\n  oscillator voice_n\n    wave wobbly')).toEqual([['wave wobbly', expect.any(String)]]);
  });
  it('can\'t hang the page', () => {
    const start = Date.now();
    expect(wrong('repeat 128 as a1\n  repeat 128 as b1\n    repeat 128 as c1\n      variable x_a1_b1_c1 = 1').some(e => /more than 20000 lines/.test(e[1]))).toBe(true);
    expect(Date.now() - start).toBeLessThan(5000);
  });
});

describe('around the text', () => {
  const text = 'oscillator a\nloop x\n  step 1/8\n  for each part_of in low high\n    track part_of\n      volume 50\n      note c3 for 1.5';
  it('the strip never writes into lines that several tracks share', () => {
    const { loop } = clean(text);
    const doc = Text.of(text.split('\n'));
    expect(loop.tracks.map(t => t.made)).toEqual([true, true]);
    expect(loop.tracks[1].events[0].line).toBe(7);
    expect(changeTrackVolume(doc, loop.tracks[0], '80')).toBe(null);
    expect(resizeNote(doc, loop.tracks[0].events[0], 2)).toBe(null);
    expect(snapNotes(doc, loop.tracks[0])).toEqual([]);
    expect(addTrack(doc, loop)).toEqual({ from: doc.length, insert: '\n  track part3' });
  });
  it('a new step goes below the repeat, at the pattern\'s own level', () => {
    const own = 'pattern p\n  repeat 2 as n\n    n c2\n';
    const lines = own.split('\n');
    expect(newStepLine(read(own).store.patterns.get('p'), 7, n => lines[n - 1])).toEqual({ after: 3, text: '  8 c2' });
  });
  it('Format Document keeps them as they read', () => {
    const text = 'list kit = kick snare\n\nfor each drum in kit\n  pattern drum-beat\n    1 c2\n\npattern p\n  repeat 2 as n\n    n c2\n  repeat 2\n    speed 2x\n';
    expect(formatDocument(text)).toBe(text);
    expect(formatDocument('list kit=kick   snare\npattern p\n   repeat 2\n      speed 2')).toBe('list kit = kick snare\n\npattern p\n  repeat 2\n    speed 2x\n');
  });
});
