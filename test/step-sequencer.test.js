// CL-83 (Nick, Dec 23): a deep step sequencer (patterns) and scenes
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine, midiToFrequency } from '../src/engine/engine.js';
import { LoopPlayer } from '../src/engine/loop-player.js';
import { lockedStore } from '../src/engine/locks.js';
import { resolveNumeric } from '../src/engine/resolve.js';
import { stepCells, newStepLine } from '../src/ui/step-row.js';
import { fakeContext, manualTransport } from './helpers/fake-audio.js';

schemas.initializeChordValues();

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const lines = (...l) => l.join('\n');

function parse(doc) {
  const store = new InstanceStore();
  const result = new Parser(schemas, store).parse(doc);
  return { store, result };
}

function clean(result) {
  expect(result.errors).toEqual([]);
  expect(result.warnings).toEqual([]);
}

const ACID = lines(
  'variable brightness = 2000 [200, 8000]',
  'oscillator lead', '  wave sawtooth', '  filter tone',
  'lowpass tone', '  frequency brightness',
  'pattern acid',
  '  1 c2 accent',
  '  3 c2',
  '  4 d#2 slide',
  '  5 c3 brightness 6000',
  '  7 g2 chance 50',
  '  9 c2 length 2',
  '  11 c3 tone.resonance 8',
);

describe('A pattern', () => {
  it('has 16 steps of 1/16 unless it says, each written on its own numbered line', () => {
    const { store, result } = parse(ACID);
    clean(result);
    const acid = store.patterns.get('acid');
    expect(acid.steps).toBe(16);
    expect(acid.step).toBe(1 / 16);
    expect(acid.hits.map(h => h.index + 1)).toEqual([1, 3, 4, 5, 7, 9, 11]);
    expect(acid.hits[0]).toMatchObject({ pitch: 'c2', accent: true });
    expect(acid.hits[2]).toMatchObject({ pitch: 'd#2', slide: true });
    expect(acid.hits[4].chance).toBe(50);
    expect(acid.hits[5].length).toBe(2);
  });

  it('gives a step its own values: a variable, or a setting of a component (a parameter lock)', () => {
    const { store } = parse(ACID);
    const acid = store.patterns.get('acid');
    expect(acid.hits[3].lock).toMatchObject({ variables: { brightness: 6000 }, settings: [] });
    expect(acid.hits[6].lock).toMatchObject({ variables: {}, settings: [{ component: 'tone', attribute: 'resonance', value: 8 }] });
    expect(acid.hits[0].lock).toBeUndefined();
  });

  it('takes steps, step, gate and glide', () => {
    const { store, result } = parse(lines('oscillator a', 'pattern p', '  steps 8', '  step 1/8', '  gate 50', '  glide 120', '  8 c3'));
    clean(result);
    expect(store.patterns.get('p')).toMatchObject({ steps: 8, step: 1 / 8, gate: 50, glide: 120 });
  });

  it('says what is wrong: a step past the end, one written twice, an unknown value, a rest with an accent', () => {
    const { result } = parse(lines(
      'oscillator a',
      'pattern p', '  steps 4', '  5 c3', '  2 c3', '  2 d3', '  3 c3 wobble 4', '  4 rest accent', '  1 c3 tone.cutoff 3',
    ));
    const messages = result.errors.map(e => `${e.line}: ${e.message}`);
    expect(messages).toEqual([
      expect.stringMatching(/^4: This pattern has 4 steps; write "steps 5"/),
      expect.stringMatching(/^6: Step 2 is already written on line 5/),
      expect.stringMatching(/^7: No variable named "wobble"/),
      expect.stringMatching(/^8: A rest plays nothing to accent/),
      expect.stringMatching(/^9: No component named "tone"/),
    ]);
  });

  it('keeps a locked value inside its variable\'s range, with a warning', () => {
    const { store, result } = parse(lines('variable b = 1 [0, 10]', 'oscillator a', '  volume b', 'pattern p', '  1 c3 b 40'));
    expect(result.errors).toEqual([]);
    expect(result.warnings[0].message).toMatch(/outside its range/);
    expect(store.patterns.get('p').hits[0].lock.variables.b).toBe(10);
  });

  it('two patterns may not share a name', () => {
    const { result } = parse(lines('oscillator a', 'pattern p', '  1 c3', 'pattern p', '  1 d3'));
    expect(result.errors.map(e => e.message)).toEqual([expect.stringMatching(/A pattern named "p" already exists/)]);
  });
});

describe('A loop plays patterns', () => {
  it('a track plays patterns in a row: "pattern acid acid" is 32 steps, on the pattern\'s step', () => {
    const { result } = parse(lines(ACID, 'loop groove', '  track bass', '    pattern acid acid'));
    clean(result);
    const bass = result.loop.tracks[0];
    expect(bass.step).toBe(1 / 16);
    expect(bass.length).toBe(32);
    expect(bass.events).toHaveLength(14);
    expect(bass.events.map(e => e.start).slice(0, 7)).toEqual([0, 2, 3, 4, 6, 8, 10]);
    expect(bass.events[7].start).toBe(16);
    // accent full, other steps a little under; a step's line is its line in the pattern
    expect(bass.events[0]).toMatchObject({ velocity: 127, accent: true, pattern: 'acid', line: 8 });
    expect(bass.events[1].velocity).toBe(100);
    // gate 80: a step sounds most of its length; "length 2" two whole steps
    expect(bass.events[1].duration).toBeCloseTo(0.8);
    expect(bass.events[5].duration).toBe(2);
  });

  it('a track with its own step lays the pattern on it (1/16 steps on a 1/8 track are half steps)', () => {
    const { result } = parse(lines('oscillator a', 'pattern p', '  steps 4', '  1 c3', '  3 e3', 'loop l', '  step 1/8', '  pattern p', '  note g3'));
    clean(result);
    expect(result.loop.events.map(e => e.start)).toEqual([0, 1, 2]);
    expect(result.loop.events[1].duration).toBeCloseTo(0.4);
    expect(result.loop.length).toBe(3);
  });

  it('a phrase can be a pattern, on its track\'s step', () => {
    const { result } = parse(lines('oscillator a', 'pattern p', '  1 c3', 'pattern fill', '  1 c4', '  5 d4',
      'loop l', '  track t', '    step 1/16', '    phrase verse', '      pattern p p', '    phrase chorus', '      pattern fill'));
    clean(result);
    const [verse, chorus] = result.loop.tracks[0].phrases;
    expect(verse.length).toBe(32);
    expect(chorus.events.map(e => e.start)).toEqual([0, 4]);
  });

  it('an unknown pattern is an error on the track\'s line', () => {
    const { result } = parse(lines('oscillator a', 'loop l', '  track t', '    pattern nope'));
    expect(result.errors.map(e => e.message)).toEqual([expect.stringMatching(/No pattern named "nope"/)]);
  });
});

function player(doc) {
  const { store, result } = parse(doc);
  clean(result);
  const ctx = fakeContext();
  const engine = new AudioEngine(ctx, store);
  const transport = manualTransport(ctx);
  transport.lookahead = 0.1;
  engine.setTransport(transport);
  const calls = [];
  const voiceOn = engine.voiceOn.bind(engine);
  engine.voiceOn = (name, frequency, opts) => {
    const id = voiceOn(name, frequency, opts);
    calls.push({ name, frequency, opts, id });
    return id;
  };
  return { store, engine, ctx, calls, result, player: new LoopPlayer(engine) };
}

describe('Playing a pattern', () => {
  it('a slide holds the note into the next step and glides there, without starting it again', () => {
    const { calls, engine, player: p, result } = player(lines(
      'oscillator lead', '  wave sawtooth',
      'pattern p', '  steps 4', '  glide 50', '  1 c2 slide', '  2 c3',
      'loop l', '  pattern p',
    ));
    const glides = [];
    const original = engine.voices.get.bind(engine.voices);
    engine.voices.get = (id) => {
      const v = original(id);
      if (v && !v._spied) {
        v._spied = true;
        const glideTo = v.glideTo.bind(v);
        v.glideTo = (f, when, time) => { glides.push({ f, when, time }); return glideTo(f, when, time); };
      }
      return v;
    };
    p.start(result.loop, 120);
    // One note started in the first cycle: c2, gliding to c3 at step 2
    const firstCycle = calls.filter(c => c.opts.when < 0.5);
    expect(firstCycle.map(c => c.frequency)).toEqual([midiToFrequency(36)]);
    const step = 240 / 120 / 16;
    expect(glides[0]).toMatchObject({ f: midiToFrequency(48), time: 0.05 });
    expect(glides[0].when).toBeCloseTo(step);
  });

  it('a chance plays the step on some repeats and not others', () => {
    const { calls, player: p, result, ctx } = player(lines(
      'oscillator lead', 'pattern p', '  steps 1', '  1 c3 chance 50', 'loop l', '  pattern p',
    ));
    p.start(result.loop, 240);
    // Play many repeats by moving the clock
    for (let t = 0.1; t < 20; t += 0.1) {
      ctx.currentTime = t;
      p._fill();
    }
    const repeats = 20 / (240 / 240 / 16); // seconds / one 1/16 step at 240
    expect(calls.length).toBeGreaterThan(repeats * 0.02);
    expect(calls.length).toBeLessThan(repeats * 0.98);
  });

  it('a locked step\'s note reads its own value; the next note the document\'s', () => {
    // (step 4 slides into step 5, so step 5 sounds as step 4's note: lock step 6)
    const { calls, player: p, result, store, ctx } = player(ACID.replace('  7 g2 chance 50', '  6 g2 brightness 5000') + '\nloop l\n  pattern acid');
    p.start(result.loop, 120);
    for (let t = 0.05; t < 2; t += 0.05) {
      ctx.currentTime = t;
      p._fill();
    }
    const locked = calls.find(c => c.opts.lock?.variables.brightness === 5000);
    expect(calls.some(c => c.opts.lock?.variables.brightness === 6000)).toBe(false);
    expect(locked).toBeTruthy();
    const plain = calls.find(c => !c.opts.lock);
    expect(plain).toBeTruthy();
    const read = (lock) => resolveNumeric(lockedStore(store, lock), { type: 'variable_ref', value: 'brightness' }, null, 0);
    expect(read(locked.opts.lock)).toBe(5000);
    expect(read(null)).toBe(2000);
  });
});

describe('A lock', () => {
  it('changes only the copy the note reads; a setting keeps its modulation', () => {
    const { store } = parse(lines('lfo w', 'oscillator a', '  filter tone', 'lowpass tone', '  frequency 900', '    modulation w'));
    const copy = lockedStore(store, { variables: {}, settings: [{ component: 'tone', attribute: 'frequency', value: 3000 }] });
    expect(copy.getComponent('tone').attributes.frequency.value).toBe(3000);
    expect(copy.getComponent('tone').attributes.frequency.modulation).toBeTruthy();
    expect(store.getComponent('tone').attributes.frequency.value).toBe(900);
  });

  it('wins over a pad held down that sets the same variable', () => {
    const { store } = parse(lines('variable b = 1 [0, 10]', 'oscillator a', '  volume b', 'pad 1', '  variable b = 3'));
    store.setHeldScopes(['pad_1']);
    const copy = lockedStore(store, { variables: { b: 7 }, settings: [] });
    expect(resolveNumeric(copy, { type: 'variable_ref', value: 'b' }, null, 0)).toBe(7);
    expect(resolveNumeric(store, { type: 'variable_ref', value: 'b' }, null, 0)).toBe(3);
  });
});

describe('The step row in the panel', () => {
  it('shows every step: its note, or a rest, with marks', () => {
    const { store } = parse(ACID);
    const cells = stepCells(store.patterns.get('acid'));
    expect(cells).toHaveLength(16);
    expect(cells[0]).toMatchObject({ number: 1, note: 'c2', accent: true, beat: true });
    expect(cells[1]).toMatchObject({ note: null, line: null });
    expect(cells[3]).toMatchObject({ slide: true });
    expect(cells[4]).toMatchObject({ locked: true });
    expect(cells[6].chance).toBe(50);
  });

  it('an empty step is written after the step before it, with its note', () => {
    const { store } = parse(ACID);
    const text = ACID.split('\n');
    const at = newStepLine(store.patterns.get('acid'), 1, (n) => text[n - 1]);
    expect(at).toEqual({ after: 8, text: '  2 c2' });
    const empty = parse(lines('oscillator a', 'pattern e', '  steps 8')).store.patterns.get('e');
    expect(newStepLine(empty, 0, () => '  steps 8')).toEqual({ after: 3, text: '  1 c3' });
  });
});

describe('Scenes', () => {
  const DOC = lines(
    'variable brightness = 2000 [200, 8000]',
    'variable pattern = up [up, down]',
    'oscillator lead', '  filter tone',
    'lowpass tone', '  frequency brightness',
    'scene verse', '  brightness 6000', '  pattern down', '  tone.resonance 4',
    'pad 3', '  scene verse',
    'key f', '  scene verse',
  );

  it('a scene sets many values; a pad or key that names it writes them all when tapped', () => {
    const { store, result } = parse(DOC);
    clean(result);
    expect(store.tapWrites('pad_3')).toEqual([
      { name: 'brightness', value: 6000 },
      { name: 'pattern', value: 'down' },
      { component: 'tone', attribute: 'resonance', value: 4 },
    ]);
    expect(store.tapWrites('key_f')).toHaveLength(3);
    expect(store.hasTaps('key_f')).toBe(true);
  });

  it('an unknown scene, or a wrong value in one, is an error', () => {
    const { result } = parse(lines('variable p = up [up, down]', 'oscillator a', 'scene s', '  p sideways', 'pad 1', '  scene nope'));
    expect(result.errors.map(e => e.message)).toEqual([
      expect.stringMatching(/"p" is one of up, down, not "sideways"/),
      expect.stringMatching(/No scene named "nope"/),
    ]);
  });
});
