/**
 * CL-63 and CL-79: devices named in the text, `from` on pads, keys and
 * ccs, `output midi` on tracks and instruments, `sends cc`, and the MIDI
 * clock in and out. Web MIDI is faked: a port is { name, send }.
 */
import { describe, it, expect } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { LoopPlayer } from '../src/engine/loop-player.js';
import { Transport } from '../src/engine/transport.js';
import { parseOutput, outputOf } from '../src/dsl/output.js';
import { sectionFor, devicesForPort, portMatches, ccSends, splitScope } from '../src/midi-devices.js';
import { MidiOut, ClockOut, ClockIn, CLOCK, START, STOP, CONTINUE, roundTempo } from '../src/midi-out.js';
import {
  setAttribute, sectionBounds, addDevice, fromDevice, bindingOf, removeSection, deviceFor, targetOf,
} from '../src/ui/controller-bind.js';
import { matchController } from '../src/controllers/index.js';

schemas.initializeChordValues();

function parse(...lines) {
  const store = new InstanceStore();
  const result = new Parser(schemas, store).parse(lines.join('\n'));
  return { store, result };
}

function port(name) {
  return { name, id: name, state: 'connected', sent: [], send(bytes, at) { this.sent.push({ bytes: [...bytes], at }); } };
}

describe('output: where notes go', () => {
  it('reads synth, midi, both, a device and a channel', () => {
    expect(parseOutput('synth')).toEqual({ synth: true, midi: false, device: null, channel: 1 });
    expect(parseOutput('midi')).toEqual({ synth: false, midi: true, device: null, channel: 1 });
    expect(parseOutput('midi fm channel 2')).toEqual({ synth: false, midi: true, device: 'fm', channel: 2 });
    expect(parseOutput('synth midi fm')).toEqual({ synth: true, midi: true, device: 'fm', channel: 1 });
    expect(parseOutput('midi channel 10')).toMatchObject({ device: null, channel: 10 });
  });

  it('says what it expected for anything else', () => {
    expect(parseOutput('').error).toBeTruthy();
    expect(parseOutput('speakers').error).toMatch(/synth, midi or both/);
    expect(parseOutput('midi channel 17').error).toMatch(/1 to 16/);
    expect(parseOutput('synth channel 2').error).toBeTruthy();
    expect(parseOutput('midi fm fm').error).toBeTruthy();
  });
});

describe('device lines', () => {
  it('names a device by a piece of its port name, with what is indented under it', () => {
    const { store, result } = parse(
      'variable cutoff = 2000 [200, 8000]',
      'device pads = Launchpad  Mini',
      'device fm = fm-1',
      '  clock out',
      '  sends cc 74 cutoff',
      '  sends cc 20 3 channel 2',
      'device drums = ep-133',
      '  clock in',
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(store.devices.get('pads')).toMatchObject({ match: 'launchpad mini', clock: null, sends: [] });
    expect(store.devices.get('fm')).toMatchObject({
      clock: 'out',
      sends: [{ cc: 74, value: 'cutoff', channel: 1 }, { cc: 20, value: 3, channel: 2 }],
    });
    expect(store.devices.get('drums').clock).toBe('in');
    expect(result.sourceMap.lineToNode(4)).toEqual({ kind: 'device', name: 'fm' });
  });

  it('explains a device line written wrong', () => {
    const msgs = (...lines) => parse(...lines).result.errors.map(e => e.message);
    expect(msgs('device pads')).toEqual([expect.stringMatching(/device pads = launchpad/)]);
    expect(msgs('device 1pads = x')).toEqual([expect.stringMatching(/Invalid device name/)]);
    expect(msgs('device a = x', 'device a = y')).toEqual([expect.stringMatching(/already on line 1/)]);
    expect(msgs('device a = x', '  clock sideways')).toEqual([expect.stringMatching(/clock in/)]);
    expect(msgs('device a = x', '  clock in', '  clock out')).toEqual([expect.stringMatching(/both send and take/)]);
    expect(msgs('device a = x', '  sends cc 200 1')).toEqual([expect.stringMatching(/0 to 127/)]);
    expect(msgs('device a = x', '  sends cc 7 300')).toEqual([expect.stringMatching(/0 to 127, not 300/)]);
    expect(msgs('device a = x', '  sends cc 7 nope')).toEqual([expect.stringMatching(/No variable is named "nope"/)]);
    expect(msgs('device a = x', '  volume 3')).toEqual([expect.stringMatching(/Under a device/)]);
    expect(msgs('device a = x', '  clock in', 'device b = y', '  clock in'))
      .toEqual([expect.stringMatching(/Only one device can give the clock/)]);
  });

  it('a margin line ends the device: what follows is read as usual', () => {
    const { store, result } = parse('device a = x', '  clock out', 'oscillator lead', '  volume 40');
    expect(result.errors).toEqual([]);
    expect(store.getComponent('lead')).toBeTruthy();
  });
});

describe('from: one device\'s pad, key or cc', () => {
  it('a section from a device is its own scope, so two devices can each have a cc 74', () => {
    const { store, result } = parse(
      'variable cutoff = 2000 [200, 8000]',
      'variable space = 30 [0, 100]',
      'device pads = launchpad',
      'device knobs = minilab',
      'cc 74',
      '  from pads',
      '  controls cutoff',
      'cc 74',
      '  from knobs',
      '  controls space',
      'pad 1',
      '  from pads',
      '  chord minor',
      'key c1',
      '  from knobs',
      '  chord major',
      'cc 1',
      '  controls space',
    );
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    const value = (scope, attr) => {
      const v = store.getTriggerAttribute(scope, attr);
      return v && typeof v === 'object' ? v.value : v;
    };
    expect(value('cc_74 from pads', 'controls')).toBe('cutoff');
    expect(value('cc_74 from knobs', 'controls')).toBe('space');
    expect(store.components.triggers.cc_74).toBeUndefined();
    expect(value('pad_1 from pads', 'chord')).toBe('minor');
    expect(value('key_c1 from knobs', 'chord')).toBe('major');
    expect(value('cc_1', 'controls')).toBe('space');
  });

  it('the same section from the same device twice still adds to it, with a warning', () => {
    const { result } = parse('device pads = launchpad', 'pad 1', '  from pads', 'pad 1', '  from pads', '  chord minor');
    expect(result.warnings.map(w => w.message)).toEqual([
      expect.stringMatching(/"pad 1 from pads" is already defined/),
      expect.stringMatching(/"from" is already set on line 3/),
    ]);
  });

  it('from must name a device; on a computer key it means nothing', () => {
    const { result } = parse('pad 1', '  from pads', '  chord minor');
    expect(result.errors).toEqual([{ line: 2, message: expect.stringMatching(/No device is named "pads"/) }]);
    const keys = parse('device pads = launchpad', 'key f', '  from pads', '  chord minor').result;
    expect(keys.errors).toEqual([]);
    expect(keys.warnings).toEqual([{ line: 3, message: expect.stringMatching(/for a MIDI key/) }]);
  });

  it('a message finds the section from its device, else the one for any device', () => {
    const { store } = parse(
      'device pads = launchpad',
      'device keys = minilab',
      'pad 1',
      '  from pads',
      '  chord minor',
      'pad 2',
      '  chord major',
      'cc 74',
      '  from keys',
    );
    const t = store.components.triggers;
    const d = store.devices;
    expect(devicesForPort(d, 'Launchpad Mini MK3 LPMiniMK3 MIDI')).toEqual(['pads']);
    expect(sectionFor(t, d, 'pad_1', 'Launchpad Mini')).toBe('pad_1 from pads');
    // Another device's pad 1 has no section of its own, and none for any device
    expect(sectionFor(t, d, 'pad_1', 'Arturia MiniLab mkII')).toBe(null);
    // pad 2 is for every device
    expect(sectionFor(t, d, 'pad_2', 'Launchpad Mini')).toBe('pad_2');
    expect(sectionFor(t, d, 'pad_2', 'Arturia MiniLab mkII')).toBe('pad_2');
    expect(sectionFor(t, d, 'cc_74', 'Arturia MiniLab mkII')).toBe('cc_74 from keys');
    expect(sectionFor(t, d, 'cc_74', 'Launchpad Mini')).toBe(null);
    expect(splitScope('cc_74 from keys')).toEqual({ base: 'cc_74', device: 'keys' });
    expect(portMatches('EP-133 K.O. II', 'ep-133')).toBe(true);
    expect(portMatches('', 'ep-133')).toBe(false);
  });
});

describe('output midi on a track or instrument', () => {
  it('a track and an instrument say where their notes go', () => {
    const { store, result } = parse(
      'device fm = fm-1',
      'instrument felt',
      '  output synth midi fm channel 3',
      '  oscillator soft',
      '    wave triangle',
      'loop a',
      '  track bass',
      '    output midi fm channel 2',
      '    note c2 for 4',
      '  track keys',
      '    instrument felt',
      '    note c4',
    );
    expect(result.errors).toEqual([]);
    const [bass, keys] = result.loop.tracks;
    expect(bass.output).toEqual({ synth: false, midi: true, device: 'fm', channel: 2 });
    expect(outputOf(bass, store)).toBe(bass.output);
    expect(outputOf(keys, store)).toEqual({ synth: true, midi: true, device: 'fm', channel: 3 });
  });

  it('an unknown device or a wrong output is an error on its line', () => {
    const { result } = parse('loop a', '  track bass', '    output midi fm', '    note c2');
    expect(result.errors).toEqual([{ line: 3, message: expect.stringMatching(/No device is named "fm"/) }]);
    const bad = parse('loop a', '  track bass', '    output loud', '    note c2').result;
    expect(bad.errors).toEqual([{ line: 3, message: expect.stringMatching(/Write the output as synth, midi or both/) }]);
    const inst = parse('instrument felt', '  output midi nowhere', '  oscillator soft').result;
    expect(inst.errors.map(e => e.message)).toEqual([expect.stringMatching(/No device is named "nowhere"/)]);
  });
});

// A real parser, transport and engine on a clock moved by hand
function rig(doc) {
  const node = { connect() {}, disconnect() {} };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  const clock = {
    currentTime: 0, state: 'running', destination: node,
    createGain: () => ({ ...node, gain: param() }),
    createBiquadFilter: () => ({ ...node, frequency: param(), Q: param() }),
    createStereoPanner: () => ({ ...node, pan: param() }),
    createConstantSource: () => ({ ...node, offset: param(), start() {}, stop() {} }),
    createOscillator: () => ({ ...node, frequency: param(), detune: param(), start() {}, stop() {} }),
  };
  const store = new InstanceStore();
  const result = new Parser(schemas, store).parse(doc.join('\n'));
  expect(result.errors).toEqual([]);
  const engine = new AudioEngine(clock, store);
  const transport = new Transport(clock);
  engine.setTransport(transport);
  const fm = port('FM-1 MIDI 1');
  const other = port('IAC Bus 1');
  let perf = 1000;
  engine.midiOut = new MidiOut({ clock, transport, outputs: () => [fm, other], devices: () => store.devices, now: () => perf });
  const tick = (t) => { clock.currentTime = t; perf = 1000 + t * 1000; transport._tick(); };
  return { engine, clock, transport, result, fm, other, tick, store };
}

describe('MIDI out: a loop plays hardware', () => {
  const doc = (output) => [
    'device fm = fm-1',
    'oscillator lead', '  release 10',
    'loop a',
    '  track bass',
    `    output ${output}`,
    '    note c2 for 2',
    '    note e2',
  ];

  it('output midi fm: notes go to that device on its channel, timed, and the synth is silent', () => {
    const { engine, result, fm, other, tick } = rig(doc('midi fm channel 2'));
    const player = new LoopPlayer(engine);
    player.start(result.loop.tracks[0], 120, 0);
    expect(engine.voices.size).toBe(0);
    expect(other.sent).toEqual([]);
    // c2 on channel 2 now; its note-off waits for the transport
    expect(fm.sent).toEqual([{ bytes: [0x91, 36, 127], at: 1000 }]);
    tick(0.2);
    // A step is 1/8 bar at 120: 0.25 s. The off for c2 (2 steps) is booked a little ahead
    tick(0.45);
    expect(fm.sent.map(m => m.bytes)).toEqual([[0x91, 36, 127], [0x91, 40, 127], [0x80 | 1, 36, 0]]);
    expect(fm.sent[1].at).toBeCloseTo(1500);
    expect(fm.sent[2].at).toBeCloseTo(1500);
  });

  it('a note played again as it ends lets go before it starts again', () => {
    const { engine, transport, clock, fm } = rig(doc('midi fm'));
    const out = engine.midiOut;
    out.note('a', { device: 'fm' }, 50, 100, 0, 0.5);
    out.note('a', { device: 'fm' }, 50, 100, 0.5, 1);
    expect(fm.sent.map(m => m.bytes)).toEqual([[0x90, 50, 100], [0x80, 50, 0], [0x90, 50, 100]]);
    expect(fm.sent[1].at).toBeCloseTo(1500);
    clock.currentTime = 0.45;
    transport._tick();
    expect(fm.sent).toHaveLength(3);
  });

  it('stopping sends the note-offs at once', () => {
    const { engine, result, fm } = rig(doc('midi fm'));
    const player = new LoopPlayer(engine);
    player.start(result.loop.tracks[0], 120, 0);
    player.stop();
    expect(fm.sent.map(m => m.bytes)).toEqual([[0x90, 36, 127], [0x80, 36, 0]]);
  });

  it('output synth midi fm: both sound', () => {
    const { engine, result, fm } = rig(doc('synth midi fm'));
    const player = new LoopPlayer(engine);
    player.start(result.loop.tracks[0], 120, 0);
    expect(engine.voices.size).toBeGreaterThan(0);
    expect(fm.sent).toHaveLength(1);
  });

  it('output midi with no device: every output', () => {
    const { engine, result, fm, other } = rig(doc('midi'));
    new LoopPlayer(engine).start(result.loop.tracks[0], 120, 0);
    expect(fm.sent).toHaveLength(1);
    expect(other.sent).toHaveLength(1);
  });

  it('a key played on an instrument with output midi holds its chord on the device until let go', () => {
    const { engine, fm } = rig([
      'device fm = fm-1',
      'instrument felt',
      '  output midi fm',
      '  oscillator soft',
      'master', '  chord major',
    ]);
    const handle = engine.noteOn(60, { velocity: 90, instrument: 'felt' });
    expect(engine.voices.size).toBe(0);
    expect(fm.sent.map(m => m.bytes)).toEqual([[0x90, 60, 90], [0x90, 64, 90], [0x90, 67, 90]]);
    engine.noteOff(handle);
    expect(fm.sent.slice(3).map(m => m.bytes)).toEqual([[0x80, 60, 0], [0x80, 64, 0], [0x80, 67, 0]]);
  });
});

describe('sends cc: the document as a hardware editor', () => {
  it('numbers as written; a variable scaled from its range, or by its choice', () => {
    const { store } = parse(
      'variable cutoff = 2000 [0, 8000]',
      'variable shape = saw [sine, saw, square]',
      'device fm = fm-1',
      '  sends cc 74 cutoff',
      '  sends cc 75 shape channel 3',
      '  sends cc 20 127',
    );
    expect(ccSends(store.devices, store)).toEqual([
      { device: 'fm', cc: 74, channel: 1, value: 32 },
      { device: 'fm', cc: 75, channel: 3, value: 64 },
      { device: 'fm', cc: 20, channel: 1, value: 127 },
    ]);
  });
});

describe('MIDI clock out', () => {
  function run() {
    const clock = { currentTime: 0 };
    const sent = [];
    let state = { running: false };
    const out = new ClockOut({ clock, send: (bytes, when) => sent.push([bytes[0], when]), state: () => state });
    return { clock, sent, out, play: (s) => { state = s; } };
  }

  it('is quiet until the transport runs; then start on beat one and 24 ticks a beat', () => {
    const { clock, sent, out, play } = run();
    out.tick();
    expect(sent).toEqual([]);
    play({ running: true, tempo: 120, origin: 0 });
    out.tick();
    expect(sent[0]).toEqual([START, 0]);
    // 120 bpm: a tick every 1/48 s; a 0.1 s lookahead books five
    expect(sent.slice(1).map(s => s[0])).toEqual([CLOCK, CLOCK, CLOCK, CLOCK, CLOCK]);
    for (let t = 0.025; t <= 1.0001; t += 0.025) {
      clock.currentTime = t;
      out.tick();
    }
    const ticks = sent.filter(s => s[0] === CLOCK).map(s => s[1]);
    expect(ticks[24]).toBeCloseTo(0.5);
    expect(ticks[48]).toBeCloseTo(1.0);
    expect(new Set(ticks).size).toBe(ticks.length);
    play({ running: false });
    out.tick();
    expect(sent.at(-1)[0]).toBe(STOP);
  });

  it('a count-in starts the device when the loop starts', () => {
    const { sent, out, play } = run();
    play({ running: true, tempo: 100, origin: 2.4 });
    out.tick();
    expect(sent).toEqual([[START, 2.4]]);
  });

  it('a new downbeat keeps the ticks on its grid', () => {
    const { clock, sent, out, play } = run();
    play({ running: true, tempo: 120, origin: 0 });
    out.tick();
    clock.currentTime = 1;
    play({ running: true, tempo: 60, origin: 0.99 });
    out.tick();
    const after = sent.filter(s => s[0] === CLOCK && s[1] > 0.99).map(s => s[1]);
    expect(after.length).toBeGreaterThan(0);
    for (const t of after) {
      const beats = (t - 0.99) * 24;
      expect(Math.abs(beats - Math.round(beats))).toBeLessThan(1e-6);
    }
  });
});

describe('MIDI clock in', () => {
  it('reads the tempo from the ticks, once a beat, and follows start, continue and stop', () => {
    const calls = [];
    const clockIn = new ClockIn({
      onTempo: (bpm) => calls.push(['tempo', bpm]),
      onStart: () => calls.push(['start']),
      onContinue: () => calls.push(['continue']),
      onStop: () => calls.push(['stop']),
    });
    clockIn.message(START, 0);
    const interval = 60000 / (125 * 24);
    // A little jitter, as USB MIDI has
    for (let i = 0; i < 48; i++) clockIn.message(CLOCK, i * interval + (i % 2 ? 0.4 : -0.4));
    clockIn.message(STOP, 48 * interval);
    clockIn.message(CONTINUE, 49 * interval);
    const tempos = calls.filter(c => c[0] === 'tempo').map(c => c[1]);
    expect(tempos).toEqual([125, 125, 125]); // a first reading half a beat in, then each beat
    expect(calls.filter(c => c[0] !== 'tempo')).toEqual([['start'], ['stop'], ['continue']]);
  });

  it('a pause in the ticks starts the count again', () => {
    const tempos = [];
    const clockIn = new ClockIn({ onTempo: (bpm) => tempos.push(bpm) });
    const at90 = 60000 / (90 * 24);
    for (let i = 0; i < 13; i++) clockIn.message(CLOCK, i * at90);
    const at140 = 60000 / (140 * 24);
    for (let i = 0; i < 13; i++) clockIn.message(CLOCK, 5000 + i * at140);
    expect(tempos).toEqual([90, 140]);
  });

  it('rounds to a whole tempo when close, else tenths', () => {
    expect(roundTempo(119.93)).toBe(120);
    expect(roundTempo(92.47)).toBe(92.5);
  });
});

describe('the controller drawing writes from', () => {
  const doc = [
    'variable cutoff = 50 [0, 100]',
    '',
    'cc 74',
    '  controls cutoff',
    '',
    'cc 74',
    '  from pads',
    '  controls cutoff',
  ].join('\n');

  it('finds the section for a device, or the one for any device', () => {
    const lines = doc.split('\n');
    expect(sectionBounds(lines, 'cc 74')).toEqual({ start: 2, end: 3 });
    expect(sectionBounds(lines, 'cc 74', null)).toEqual({ start: 2, end: 3 });
    expect(sectionBounds(lines, 'cc 74', 'pads')).toEqual({ start: 5, end: 7 });
    expect(sectionBounds(lines, 'cc 74', 'keys')).toBe(null);
  });

  it('sets a device\'s own section, adding it with its from line', () => {
    const one = setAttribute(doc, 'cc 74', 'controls', 'space', 'pads');
    expect(one.split('\n').slice(5)).toEqual(['cc 74', '  from pads', '  controls space']);
    const two = setAttribute(doc, 'cc 74', 'controls', 'space', 'keys');
    expect(two.split('\n').slice(-3)).toEqual(['cc 74', '  from keys', '  controls space']);
    expect(removeSection(doc, 'cc 74', 'pads').split('\n')).toEqual(doc.split('\n').slice(0, 4));
  });

  it('names the device first when the document doesn\'t', () => {
    expect(addDevice(doc, 'pads', 'launchpad').split('\n')[1]).toBe('device pads = launchpad');
    const withDevice = addDevice('device a = x\n  clock in\n\npad 1', 'b', 'y').split('\n');
    expect(withDevice.slice(0, 3)).toEqual(['device a = x', '  clock in', 'device b = y']);
    expect(addDevice('# mine\noscillator a', 'b', 'y').split('\n').slice(0, 3)).toEqual(['# mine', 'device b = y', '']);
    const ep = matchController('EP-133 K.O. II');
    expect(deviceFor('EP-133 K.O. II', ep)).toEqual({ name: 'ep_133', match: 'ep-133' });
    expect(deviceFor('Launchpad Mini MIDI', null)).toEqual({ name: 'launchpad', match: 'launchpad mini midi' });
  });

  it('a device with no section of its own shows the one for any device', () => {
    const { store } = parse('variable cutoff = 50 [0, 100]', 'device pads = launchpad', 'cc 74', '  controls cutoff');
    const target = fromDevice(targetOf({ type: 'cc', number: 74 }), 'pads');
    expect(target).toMatchObject({ from: 'pads', scopeKey: 'cc_74 from pads', base: 'cc_74' });
    expect(bindingOf(target, store)).toMatchObject({ bound: true, label: 'cutoff', own: false });
    expect(fromDevice(target, null).scopeKey).toBe('cc_74');
  });
});
