/**
 * CL-91: rough edges found writing the device starters (Dec 23). Each
 * item from the card has its own block.
 */
import { describe, it, expect } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };

function parse(lines) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(Array.isArray(lines) ? lines.join('\n') : lines);
  return { result, store };
}
const clean = (result) => ({ errors: result.errors, warnings: result.warnings });
const auto = (result, type) => result.autoNames.find(a => a.type === type)?.name;

describe('2: a short-form header\'s main setting takes a modulation line', () => {
  it('moves the main setting, a variable or a number, and keeps the settings under it', () => {
    for (const main of ['cutoff', '800']) {
      const { result, store } = parse([
        'variable cutoff = 420 [150, 3000]', 'envelope squelch', '  depth 500',
        'oscillator', '  lowpass ' + main, '    modulation squelch', '    resonance 14',
      ]);
      expect(clean(result)).toEqual({ errors: [], warnings: [] });
      const f = store.getComponent(auto(result, 'lowpass')).attributes;
      expect(f.frequency.modulation).toMatchObject({ value: 'squelch', componentType: 'envelope' });
      expect(f.resonance.value).toBe(14);
    }
  });
});

describe('4: every movement effect, the crusher, tape and shift have a main setting', () => {
  it.each([
    ['chorus 0.3', 'chorus', 'rate', 0.3],
    ['flanger 0.2', 'flanger', 'rate', 0.2],
    ['phaser 0.5', 'phaser', 'rate', 0.5],
    ['crush 6', 'crush', 'bits', 6],
    ['tape 40', 'tape', 'wobble', 40],
    ['shift -700', 'shift', 'pitch', -700],
  ])('%s', (line, type, setting, value) => {
    const { result, store } = parse(['oscillator', '  wave sawtooth', 'master', '  ' + line]);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getComponent(auto(result, type)).attributes[setting].value).toBe(value);
  });

  it('a word there is still a name', () => {
    const { result, store } = parse(['chorus wide', '  depth 60', 'master', '  effect wide']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getComponent('wide').type).toBe('chorus');
  });
});

describe('5: the short form under a mix', () => {
  it('is the mix\'s filter, read as the long form', () => {
    const { result, store } = parse(['mix drift', '  feedback 30', '  lowpass 1800', '    resonance 3', 'oscillator', '  into drift']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const name = auto(result, 'lowpass');
    expect(store.getComponent('drift').attributes.filter.value).toMatchObject({ value: name });
    expect(store.getComponent(name).attributes.frequency.value).toBe(1800);
  });
});

describe('10: a steps modulator can hold each value for bars', () => {
  it('reads rate 2 inside its slider\'s range', () => {
    const { result, store } = parse(['steps ratio', '  values 0 700', '  rate 2']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const schema = SchemaUtils.getAttributeSchema('steps', 'rate');
    const rate = store.getComponent('ratio').attributes.rate.value;
    expect(rate).toBe(2);
    expect(rate).toBeGreaterThanOrEqual(schema.min);
    expect(rate).toBeLessThanOrEqual(schema.max);
  });
});

describe('6: a chord by semitones, and the power chord', () => {
  it('a loop note takes semitones above its root, inline or indented', () => {
    const { result } = parse(['loop riff', '  note c2 chord 0 7 for 2', '  note g2', '    chord 0 7 12 for 2', '  note e2 chord power']);
    expect(result.errors).toEqual([]);
    expect(result.loop.events.map(e => [e.pitch, e.chord, e.duration])).toEqual([
      ['c2', '0 7', 2], ['g2', '0 7 12', 2], ['e2', 'power', 1],
    ]);
  });

  it('options after the semitones still read', () => {
    const { result } = parse(['loop riff', '  note c2 chord 0 7 for 4 velocity 90']);
    expect(result.errors).toEqual([]);
    expect(result.loop.events[0]).toMatchObject({ chord: '0 7', duration: 4, velocity: 90 });
  });

  it('a pattern step takes semitones too', () => {
    const { result, store } = parse(['oscillator a', 'pattern riff', '  1 c2 chord 0 7 accent', '  5 g2 chord power']);
    expect(result.errors).toEqual([]);
    expect(store.patterns.get('riff').hits.map(h => [h.chord, h.accent])).toEqual([['0 7', true], ['power', false]]);
  });

  it('says what is wrong with a chord past its range', () => {
    const { result } = parse(['loop riff', '  note c2 chord 0 99']);
    expect(result.errors[0].message).toMatch(/semitones/);
  });

  it('the power chord is a root, a fifth and an octave, and keys know it', () => {
    const { result, store } = parse(['key 1', '  chord power']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(SchemaUtils.getTriggerAttributeSchema('key', 'chord').values).toContain('power');
  });
});

describe('3: a short-form component can carry a name, so scenes and steps reach it', () => {
  it('under an oscillator, with or without its main setting', () => {
    const { result, store } = parse([
      'variable cutoff = 600 [100, 4000]',
      'oscillator lead', '  wave sawtooth', '  lowpass tone cutoff', '    resonance 4',
      'oscillator pad', '  highpass air 300',
      'pattern riff', '  1 c2 tone.resonance 12', '  5 c3 air.frequency 900',
      'scene open', '  tone.resonance 8', '  air.frequency 120',
    ]);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(result.autoNames).toEqual([]);
    expect(store.getComponent('lead').attributes.filter.value).toMatchObject({ value: 'tone' });
    expect(store.getComponent('tone').attributes.frequency.value).toEqual({ type: 'variable_ref', value: 'cutoff' });
    expect(store.getComponent('pad').attributes.filter.value).toMatchObject({ value: 'air' });
    expect(store.getComponent('air').attributes.frequency.value).toBe(300);
  });

  it('under master, with its main setting', () => {
    const { result, store } = parse(['oscillator a', 'master', '  reverb hall 3s', '    mix 40', 'scene wet', '  hall.mix 80']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getTriggerAttribute('master', 'effect')).toMatchObject({ value: 'hall' });
    expect(store.getComponent('hall').attributes.decay.value).toBe(3000);
  });

  it('a slider writes the main setting after the name, and the name stays', async () => {
    const { writeBackLine, writeBackQuery, writeBackChange } = await import('../src/ui/write-back.js');
    const text = ['oscillator lead', '  lowpass tone 800 # warm'];
    const { result } = parse(text);
    const line = writeBackLine(result.sourceMap.lines, writeBackQuery('lowpass', 'tone', 'frequency', Object.keys(TRIGGER_SCHEMAS)));
    expect(line).toBe(2);
    const node = result.sourceMap.lineToNode(2);
    expect(node).toMatchObject({ kind: 'component', name: 'tone', main: 'frequency' });
    const change = writeBackChange({ from: 0, to: text[1].length, text: text[1] }, 'named-header', 1200);
    expect(text[1].slice(0, change.from) + change.insert + text[1].slice(change.to)).toBe('  lowpass tone 1200 # warm');
    const cleared = writeBackChange({ from: 0, to: text[1].length, text: text[1] }, 'named-header', null);
    expect(text[1].slice(0, cleared.from) + cleared.insert + text[1].slice(cleared.to)).toBe('  lowpass tone # warm');
  });
});

describe('7: switching patterns', () => {
  const doc = (more) => [
    'oscillator a', 'variable bank = one [one, turn]',
    'pattern one', '  1 c2', 'pattern turn', '  1 g2', '  2 a#2',
    'loop acid', '  track line', '    pattern bank', '  track high', '    pattern one',
    ...more,
  ];

  it('a track\'s pattern line takes a variable whose value is a pattern', () => {
    const { result } = parse(doc(['key 1', '  sets bank turn']));
    expect(result.errors).toEqual([]);
    const line = result.loop.tracks.find(t => t.name === 'line');
    expect(line.events.map(e => e.pitch)).toEqual(['c2']);
    const switched = parse(doc([]).map(l => l.replace('bank = one', 'bank = turn'))).result;
    expect(switched.loop.tracks.find(t => t.name === 'line').events.map(e => e.pitch)).toEqual(['g2', 'a#2']);
  });

  it('a variable that names no pattern is still an error', () => {
    const { result } = parse(['oscillator a', 'variable bank = up [up, down]', 'pattern one', '  1 c2', 'loop l', '  track t', '    pattern bank']);
    expect(result.errors.map(e => e.message)).toEqual([expect.stringMatching(/No pattern named "bank"/)]);
  });

  it('one key starts a track and stops others: starts a only, stops b c', () => {
    const { result, store } = parse(doc(['key 1', '  starts line only', 'key 2', '  starts high', '  stops line', 'pad 1', '  stops line high']));
    expect(result.errors).toEqual([]);
    expect(store.transportAction('key_1')).toMatchObject({ starts: 'line', only: true, stops: null });
    expect(store.transportAction('key_2')).toMatchObject({ starts: 'high', only: false, stops: ['line'] });
    expect(store.transportAction('pad_1')).toMatchObject({ stops: ['line', 'high'] });
  });

  it('names a missing track in a stops list', () => {
    const { result } = parse(doc(['pad 1', '  stops line keys']));
    expect(result.errors.map(e => e.message)).toEqual([expect.stringMatching(/No track named "keys"/)]);
  });
});

describe('8: starts and stops are taps; a second tap on starts stops it', async () => {
  const { transportSteps } = await import('../src/ui/transport-taps.js');
  const tracks = ['line', 'high'];

  it('a tap starts a track, the next tap stops it, letting go does nothing', () => {
    expect(transportSteps({ starts: 'line' }, { down: true, tracks, playing: () => false })).toEqual([{ op: 'launch', name: 'line' }]);
    expect(transportSteps({ starts: 'line' }, { down: true, tracks, playing: () => true })).toEqual([{ op: 'halt', name: 'line' }]);
    expect(transportSteps({ starts: 'line' }, { down: false, tracks })).toEqual([]);
  });

  it('only stops the others and stays on when tapped again', () => {
    expect(transportSteps({ starts: 'line', only: true }, { down: true, tracks, playing: () => true }))
      .toEqual([{ op: 'halt', name: 'high' }, { op: 'launch', name: 'line' }]);
  });

  it('a latched section undoes it when let go', () => {
    expect(transportSteps({ starts: 'line' }, { down: true, latch: true, tracks, playing: () => true })).toEqual([{ op: 'launch', name: 'line' }]);
    expect(transportSteps({ starts: 'line' }, { down: false, latch: true, tracks })).toEqual([{ op: 'halt', name: 'line' }]);
    expect(transportSteps({ stops: ['line', 'high'] }, { down: false, latch: true, tracks }))
      .toEqual([{ op: 'launch', name: 'line' }, { op: 'launch', name: 'high' }]);
  });

  it('stops alone stops the loop, goes to moves the song', () => {
    expect(transportSteps({ stops: 'all' }, { down: true, tracks })).toEqual([{ op: 'halt', name: 'all' }]);
    expect(transportSteps({ goes: 'chorus' }, { down: true, tracks })).toEqual([{ op: 'goTo', name: 'chorus' }]);
  });
});

describe('11: Format Document places settings under a short-form filter inside an instrument', async () => {
  const { formatDocument } = await import('../src/editor/format.js');
  const ragged = [
    'lfo wob\n  rate 2\ninstrument kick\n\toscillator\n\t  wave sine\n\t  highpass 1200\n\t    resonance 3\n\t      modulation wob\n\t  volume 50\n',
    'instrument kick\n   oscillator\n      wave sine\n      highpass 1200\n         resonance 3\n      volume 50\n',
  ];

  it.each(ragged)('two spaces a level, three levels deep, %#', (text) => {
    const out = formatDocument(text);
    expect(out).toContain('\n    highpass 1200\n      resonance 3\n');
    expect(out).toContain('\n    volume 50\n');
    // and it means what it meant
    const store = (t) => JSON.stringify(parse(t).store.components);
    expect(store(out)).toBe(store(text));
  });
});

describe('1: notes routed into a mix or to a send play on the Rust synth', async () => {
  const { vi, beforeAll, afterAll } = await import('vitest');
  const { AudioEngine } = await import('../src/engine/engine.js');
  const { Voice } = await import('../src/engine/voice.js');
  const { SynthVoice } = await import('../src/engine/synth-voice.js');
  const { SplitVoice } = await import('../src/engine/synth-split.js');
  const { _markLoaded, _setChosen } = await import('../src/engine/dsp/next.js');
  const { fakeContext, manualTransport, installFakeWorklet } = await import('./helpers/fake-audio.js');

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

  function play(doc, midi = 60) {
    _setChosen('synth');
    const { store, result } = parse(doc);
    const ctx = fakeContext();
    _markLoaded(ctx);
    const engine = new AudioEngine(ctx, store);
    engine.setTransport(manualTransport(ctx));
    engine.applySnapshot();
    engine.noteOn(midi, { velocity: 100 });
    const voices = [...engine.voices.values()];
    return {
      engine, store, result,
      synth: voices.filter(v => v instanceof SynthVoice).length,
      split: voices.filter(v => v instanceof SplitVoice).length,
      browser: voices.filter(v => v instanceof Voice).length,
    };
  }
  const reaches = (node, target, seen = new Set()) => {
    if (node === target) return true;
    if (!node || seen.has(node)) return false;
    seen.add(node);
    return (node.connections || []).some(n => reaches(n, target, seen));
  };

  it('into a mix: a synth of its own, its output into the mix', () => {
    const { engine, synth, browser } = play(['mix drift', '  feedback 30', 'oscillator', '  wave sine', '  into drift']);
    expect({ synth, browser }).toEqual({ synth: 1, browser: 0 });
    const routed = [...engine._noteHosts.entries()].find(([k]) => k.includes('into:drift'));
    expect(routed, 'a synth for the route').toBeTruthy();
    expect(reaches(routed[1].routeOut, engine._routeInput('mix:drift'))).toBe(true);
    expect(reaches(routed[1].routeOut, engine.busIn)).toBe(false);
  });

  it('a send: the bus, and a share to the send that follows the document', () => {
    const doc = ['variable space = 30 [0, 100]', 'reverb hall', '  mix 100', 'oscillator', '  wave sine', '  send hall space'];
    const { engine, store, synth } = play(doc);
    expect(synth).toBe(1);
    const [, host] = [...engine._noteHosts.entries()].find(([k]) => k.includes('hall'));
    const send = engine._routeInput('send:hall');
    expect(reaches(host.routeOut, engine.busIn)).toBe(true);
    const gain = host.routeOut.connections.find(n => n.connections.includes(send));
    expect(gain.gain.value).toBeCloseTo(0.3);
    // the variable moves: the share follows
    const moved = parse(doc.map(l => l.replace('space = 30', 'space = 80'))).store;
    engine.store = moved;
    host.refresh(moved);
    expect(gain.gain.lastTarget).toBeCloseTo(0.8);
  });

  it('an FM operator at volume 0 goes along with the carriers it drives', () => {
    const { synth, browser } = play(['mix drift', '  feedback 20', 'oscillator', '  wave sine', '  pitch 0', '    modulation op * 2', '  into drift',
      'oscillator op', '  wave sine', '  volume 0', '  pitch 1200']);
    expect({ synth, browser }).toEqual({ synth: 1, browser: 0 });
  });

  it('oscillators that go different ways: one note split between the synths for each way (CL-46)', () => {
    const { engine, split, browser } = play(['mix drift', '  feedback 20', 'oscillator', '  wave sine', '  into drift', 'oscillator', '  wave square', '  volume 30']);
    expect({ split, browser }).toEqual({ split: 1, browser: 0 });
    const voice = [...engine.voices.values()][0];
    expect(voice.parts).toHaveLength(2);
    const routed = [...engine._noteHosts.entries()].find(([k]) => k.includes('into:drift'))[1];
    expect(reaches(routed.routeOut, engine._routeInput('mix:drift'))).toBe(true);
    expect(engine._synthHost.notes.size).toBe(1); // the square, on the bus's synth
  });

  it('an audible oscillator driving one that goes another way stays on browser voices', () => {
    const { split, browser } = play(['mix drift', '  feedback 20', 'oscillator a', '  wave sine', '  into drift', '  pitch 0', '    modulation op * 2',
      'oscillator op', '  wave sine', '  volume 40']);
    expect({ split, browser }).toEqual({ split: 0, browser: 1 });
  });

  it('a silent operator goes along with each group it drives', () => {
    const { engine, split } = play(['mix drift', '  feedback 20', 'oscillator a', '  wave sine', '  into drift', '  pitch 0', '    modulation op * 2',
      'oscillator b', '  wave square', '  pitch 0', '    modulation op * 1',
      'oscillator op', '  wave sine', '  volume 0']);
    expect(split).toBe(1);
    const parts = [...engine.voices.values()][0].parts;
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.voice.host.slots.get(part.voice.slotKey).note.only.has('op')).toBe(true);
    }
  });

  it('one random modulator read by two ways stays on browser voices (two synths would draw twice)', () => {
    const { split, browser } = play(['mix drift', '  feedback 20', 'random wob', '  rate 4', '  depth 30',
      'oscillator a', '  wave sine', '  into drift', '  pitch 0', '    modulation wob',
      'oscillator b', '  wave square', '  pitch 0', '    modulation wob']);
    expect({ split, browser }).toEqual({ split: 0, browser: 1 });
  });

  it('an oscillator with its own delay: the synth plays into that delay, shared by its notes (CL-46)', () => {
    const { engine, split, browser } = play(['oscillator', '  wave sawtooth', '  effect echo', 'delay echo', '  time 300']);
    expect({ split, browser }).toEqual({ split: 1, browser: 0 });
    const [, host] = [...engine._noteHosts.entries()].find(([k]) => k.includes('chain:'));
    expect(host.chain.users.size).toBe(1);
    expect(reaches(host.routeOut, host.chain.input)).toBe(true);
    expect(reaches(host.chain.input, engine.busIn)).toBe(true);
    // a second note feeds the same delay, on the same synth
    engine.noteOn(64, { velocity: 100 });
    expect(host.chain.users.size).toBe(2);
    expect(host.notes.size).toBe(2);
  });

  it('a delay of its own into a mix: through the delay, then the mix', () => {
    const { engine, split } = play(['mix drift', '  feedback 20', 'oscillator', '  wave sine', '  into drift', '  effect echo', 'delay echo', '  time 200']);
    expect(split).toBe(1);
    const [, host] = [...engine._noteHosts.entries()].find(([k]) => k.includes('chain:'));
    expect(reaches(host.chain.input, engine._routeInput('mix:drift'))).toBe(true);
  });

  it('ends once every part has ended, and lets go of the delay', () => {
    const { engine } = play(['oscillator a', '  wave sine', '  effect echo', 'delay echo', '  time 300', 'oscillator b', '  wave square']);
    const voice = [...engine.voices.values()][0];
    expect(voice.parts).toHaveLength(2);
    const chain = voice.parts.find(p => p.chain).chain;
    voice.release(0.1);
    expect(voice.released).toBe(true);
    for (const part of voice.parts) part.voice.host._receive({ ended: [part.voice.synthId] });
    expect(engine.voices.size).toBe(0);
    expect(chain.users.size).toBe(0);
  });

  it('an oscillator with a distortion of its own plays on the synth (CL-46); a chorus still on browser voices', () => {
    expect(play(['oscillator', '  wave sawtooth', '  distortion 30'])).toMatchObject({ synth: 1, browser: 0 });
    expect(play(['oscillator', '  wave sawtooth', '  chorus 0.8'])).toMatchObject({ synth: 0, browser: 1 });
  });
});
