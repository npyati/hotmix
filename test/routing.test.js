// Routing (CL-60, Nick Dec 23: "Go with your recommendation."): send, mix,
// into and feedback, and a named instrument playable from anywhere. Today's
// chain stays the default: a document without them builds what it always did.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import {
  MAX_FEEDBACK, FOLLOW_HZ, oscillatorRouting, routingSignature, softLimitCurve, gateOpening,
} from '../src/engine/routing.js';
import { fakeContext, manualTransport } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function parse(lines) {
  const store = new InstanceStore();
  const parser = new Parser(SCHEMAS, store);
  const result = parser.parse(lines.join('\n'));
  return { store, result, parser };
}

function setup(lines) {
  const { store, result, parser } = parse(lines);
  const ctx = fakeContext();
  const engine = new AudioEngine(ctx, store);
  engine.setTransport(manualTransport(ctx));
  return { store, result, parser, ctx, engine };
}

const clean = (result) => ({ errors: result.errors, warnings: result.warnings });
const messages = (list) => list.map(d => d.message).join('\n');
const voices = (engine) => [...engine.voices.values()];

// Every node a node's output reaches, following connections
function reaches(from, target, seen = new Set()) {
  if (from === target) return true;
  if (!from || seen.has(from)) return false;
  seen.add(from);
  return (from.connections || []).some(next => reaches(next, target, seen));
}

describe('send: a share of a sound also goes to an effect', () => {
  const doc = [
    'delay echo',
    '  time 300',
    '  mix 100',
    'oscillator lead',
    '  wave sawtooth',
    '  send echo 30',
  ];

  it('parses clean, and the effect counts as used', () => {
    const { store, result } = parse(doc);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const send = store.getComponent('lead').attributes.send.value;
    expect(send).toMatchObject({ type: 'component_ref', value: 'echo', componentType: 'delay', amount: 30 });
    expect([...store.sendTargets]).toEqual(['echo']);
  });

  it('takes several pairs on a line, or a line each, and a variable as the share', () => {
    const { store, result } = parse([
      'variable wet = 20 [0, 100]',
      'delay echo', 'reverb room', 'distortion grit',
      'oscillator lead', '  send echo 30 room 10', '  send grit wet',
    ]);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const sends = store.getComponent('lead').attributes.send.value;
    expect(sends.map(s => [s.value, s.amount])).toEqual([['echo', 30], ['room', 10], ['grit', { type: 'variable_ref', value: 'wet' }]]);
  });

  it('says what is wrong: no share, an unknown name, a share past 100', () => {
    expect(messages(parse(['delay echo', 'oscillator a', '  send echo']).result.errors)).toMatch(/how much goes to "echo"/);
    expect(messages(parse(['oscillator a', '  send echo 30']).result.errors)).toMatch(/Nothing is named "echo"/);
    expect(messages(parse(['lfo wob', 'oscillator a', '  send wob 30']).result.errors)).toMatch(/"wob" is a.* lfo; "send" needs/);
    const over = parse(['delay echo', 'oscillator a', '  send echo 150']);
    expect(messages(over.result.warnings)).toMatch(/playing 100/);
    expect(over.store.getComponent('a').attributes.send.value.amount).toBe(100);
  });

  it('plays the note on browser nodes, with a share of its level into the effect\'s return', () => {
    const { engine } = setup(doc);
    const returns = engine.busProcessors.length;
    expect(returns).toBe(0); // master's own chain is unchanged
    expect(engine._chain.routing.processors.map(p => p.name)).toEqual(['echo']);
    engine.noteOn(60, { velocity: 127 });
    const [voice] = voices(engine);
    expect(voice.synthId).toBeUndefined();
    const input = engine._routeIns.get('send:echo');
    const send = voice._sends.find(s => s.connections.includes(input));
    expect(send.gain.value).toBeCloseTo(0.3, 6);
    // and the return plays into the head of master's chain
    expect(reaches(input, engine._chain.head)).toBe(true);
  });

  it('follows the document: a new share moves held notes', () => {
    const { engine, parser } = setup(doc);
    engine.noteOn(60);
    const [voice] = voices(engine);
    const input = engine._routeIns.get('send:echo');
    parser.parse([...doc.slice(0, -1), '  send echo 60'].join('\n'));
    expect(engine.applySnapshot()).toBe(false); // values only: no rebuild
    const send = voice._sends.find(s => s.connections.includes(input));
    expect(send.gain.lastTarget).toBeCloseTo(0.6, 6);
  });

  it('an instrument and a track send too; the nearer line wins for the same effect', () => {
    const { store } = parse([
      'delay echo', 'reverb room',
      'instrument keys', '  send echo 20', '  send room 5',
      '  oscillator tine', '    send room 50',
    ]);
    const osc = store.getComponent('tine');
    const route = oscillatorRouting(store, osc, 'instrument_keys', { into: null, sends: [{ name: 'echo', amount: 70 }] });
    expect(route.sends.map(s => [s.name, s.amount])).toEqual([['echo', 20], ['room', 50]]);
  });
});

describe('mix: a named point things go into', () => {
  const doc = [
    'lowpass warm',
    '  frequency 900',
    'distortion grit',
    'mix drums',
    '  filter warm',
    '  effect grit',
    '  volume 70',
    'oscillator kick',
    '  wave sine',
    '  into drums',
    'oscillator snap',
    '  wave square',
    '  into drums',
  ];

  it('parses clean, the filter and effect named by the mix count as used', () => {
    const { result } = parse(doc);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
  });

  it('two oscillators into one mix: one filter and one effect for both', () => {
    const { engine } = setup(doc);
    expect(engine._chain.routing.processors.map(p => p.name)).toEqual(['warm', 'grit']);
    engine.noteOn(60);
    const input = engine._routeIns.get('mix:drums');
    const fed = voices(engine).flatMap(v => v._sends).filter(s => s.connections.includes(input));
    expect(fed).toHaveLength(2);
    // and nothing of theirs goes straight to the bus
    expect(reaches(input, engine._chain.head)).toBe(true);
  });

  it('two mixes side by side: parallel processing, each to master', () => {
    const { engine, result } = setup([
      'lowpass dark', 'highpass thin',
      'mix low', '  filter dark',
      'mix high', '  filter thin',
      'oscillator a', '  into low',
      'oscillator b', '  into high',
    ]);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const procs = engine._chain.routing.processors;
    expect(procs.map(p => [p.mix, p.name])).toEqual([['low', 'dark'], ['high', 'thin']]);
  });

  it('a mix goes into another; a loop between them is an error', () => {
    const chained = parse(['mix a', '  into b', 'mix b', 'oscillator o', '  into a']);
    expect(clean(chained.result)).toEqual({ errors: [], warnings: [] });
    const loop = parse(['mix a', '  into b', 'mix b', '  into a', 'oscillator o', '  into a']);
    expect(messages(loop.result.errors)).toMatch(/comes back round into itself/);
  });

  it('a mix nothing goes into warns; one inside a note section is an error; inside an instrument it is fine', () => {
    expect(messages(parse(['mix lonely', 'oscillator a']).result.warnings)).toMatch(/nothing going into it/);
    expect(messages(parse(['note c4', '  mix m']).result.errors)).toMatch(/left margin or inside an instrument/);
    const inside = parse(['instrument keys', '  mix bus', '  oscillator tine', '    into bus']);
    expect(clean(inside.result)).toEqual({ errors: [], warnings: [] });
  });

  it('a mix\'s volume follows the document', () => {
    const { engine, parser } = setup(doc);
    const out = (engine) => engine._chain.routing; // (built once)
    expect(out(engine)).toBeTruthy();
    parser.parse(doc.map(l => (l === '  volume 70' ? '  volume 40' : l)).join('\n'));
    expect(engine.applySnapshot()).toBe(false);
    const gains = engine.audioContext.nodesOf('gain').filter(g => g.gain.lastTarget === 0.4);
    expect(gains.length).toBeGreaterThan(0);
  });

  it('`mix 30` under a delay is still its wet and dry', () => {
    const { store, result } = parse(['delay echo', '  mix 30', 'master', '  effect echo', 'oscillator a']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(store.getComponent('echo').attributes.mix.value).toBe(30);
  });
});

describe('feedback: a mix back into itself or something upstream', () => {
  it('feedback 30: out -> amount -> gate -> one block of delay -> soft limit -> its own input', () => {
    const { engine, result, ctx } = setup(['mix loop', '  feedback 30', 'oscillator a', '  into loop']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    const [delay] = ctx.nodesOf('delay');
    const [limit] = ctx.nodesOf('waveshaper');
    expect(delay.connections).toContain(limit);
    expect(limit.curve.every(v => Math.abs(v) <= 1)).toBe(true);
    const input = engine._routeIns.get('mix:loop');
    // the loop closes on the mix's own inner node
    const mixInput = input.connections[0];
    const inner = mixInput.connections[0];
    expect(limit.connections).toEqual([inner]);
    // (the return goes to inner, past the input the gate listens to)
    expect(reaches(limit, mixInput)).toBe(false);
    const gate = ctx.nodesOf('gain').find(g => g.connections.includes(delay));
    expect(gate.gain.value).toBe(0); // shut until the input sounds
    expect(reaches(mixInput, gate.gain)).toBe(true);
    const amount = ctx.nodesOf('gain').find(g => g.connections.includes(gate));
    expect(amount.gain.value).toBeCloseTo(0.3, 6);
  });

  it('into a mix upstream; anything else is an error', () => {
    const ok = parse(['mix pre', '  into post', 'mix post', '  feedback pre 40', 'oscillator a', '  into pre']);
    expect(clean(ok.result)).toEqual({ errors: [], warnings: [] });
    expect(ok.store.getComponent('post').attributes.feedback.value).toEqual({ type: 'feedback', to: 'pre', amount: 40 });
    const down = parse(['mix pre', '  into post', '  feedback post 40', 'mix post', 'oscillator a', '  into pre']);
    expect(messages(down.result.errors)).toMatch(/doesn't go into "pre"/);
    expect(down.store.getComponent('pre').attributes.feedback?.value).toBeUndefined();
  });

  it('the soft limit never amplifies, so a loop under 100 dies away once its input stops', () => {
    const curve = softLimitCurve(1025);
    const step = 2 / 1024;
    for (let i = 1; i < curve.length; i++) {
      expect((curve[i] - curve[i - 1]) / step).toBeLessThanOrEqual(1 + 1e-6);
    }
    expect(Math.max(...curve.map(Math.abs))).toBeLessThan(1);
  });

  // The loop as routing.js builds it, rendered sample by sample at 48 kHz:
  // a sawtooth into mix pre for 1 s, pre's distortion at 100 (tanh x 40),
  // into post, feedback pre 95 through one 128-sample block and the soft
  // limit; the gate follows pre's input through a lowpass at FOLLOW_HZ
  function renderLoop({ gated }) {
    const rate = 48000;
    const n = rate * 4;
    const block = 128;
    const amount = MAX_FEEDBACK;
    // RBJ lowpass (Q 0.707) for the follower
    const w = 2 * Math.PI * FOLLOW_HZ / rate;
    const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;
    const b0 = (1 - Math.cos(w)) / 2 / a0;
    const b1 = (1 - Math.cos(w)) / a0;
    const a1 = -2 * Math.cos(w) / a0;
    const a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const ring = new Float32Array(block);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const input = t < 1 ? 0.4 * (((t * 130.8) % 1) * 2 - 1) : 0;
      const sq = Math.min(1, input * input);
      const ms = b0 * sq + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = sq; y2 = y1; y1 = ms;
      const gate = gated ? gateOpening(ms) : 1;
      const returned = Math.tanh(ring[i % block]);
      const pre = Math.tanh(40 * (input + returned));
      out[i] = pre;
      ring[i % block] = pre * amount * gate;
    }
    return out;
  }
  const peakDb = (data, from, to) => {
    let peak = 0;
    for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(data[i]));
    return 20 * Math.log10(peak || 1e-12);
  };

  it('a loop that would sustain itself (distortion 100, feedback 95) dies away once the sound stops', () => {
    const rate = 48000;
    const ungated = renderLoop({ gated: false });
    // without the gate it rings on for ever
    expect(peakDb(ungated, rate * 3, rate * 4)).toBeGreaterThan(-6);
    const gated = renderLoop({ gated: true });
    // while the note sounds, the loop is fully there
    expect(peakDb(gated, rate * 0.5, rate * 0.9)).toBeGreaterThan(-6);
    // within half a second of the note ending, below -60 dB, and it stays there
    expect(peakDb(gated, rate * 1.5, rate * 4)).toBeLessThan(-60);
  });

  it('the gate is open while the input sounds and shut in silence', () => {
    expect(gateOpening(0)).toBe(0);
    expect(gateOpening(1e-4)).toBe(1);
    expect(gateOpening(1e-7)).toBeLessThan(0.02);
  });

  it('can\'t run away: past 95 is played as 95', () => {
    const { result, store, ctx } = setup(['mix loop', '  feedback 120', 'oscillator a', '  into loop']);
    expect(messages(result.warnings)).toMatch(/playing 95/);
    expect(store.getComponent('loop').attributes.feedback.value.amount).toBe(95);
    const [delay] = ctx.nodesOf('delay');
    const gate = ctx.nodesOf('gain').find(g => g.connections.includes(delay));
    const amount = ctx.nodesOf('gain').find(g => g.connections.includes(gate));
    expect(amount.gain.value).toBeLessThanOrEqual(MAX_FEEDBACK);
  });
});

describe('the default chain is unchanged', () => {
  it('a document without routing adds nothing to the chain\'s signature or the graph', () => {
    const { engine, store } = setup(['lowpass f', 'master', '  filter f', 'oscillator a']);
    expect(routingSignature(store)).toBe('');
    expect(engine._chainSignature()).not.toMatch(/routing/);
    expect(engine._chain.routing.processors).toEqual([]);
    engine.noteOn(60);
    expect(voices(engine)[0]._sends).toEqual([]);
  });

  it('adding a mix rebuilds the chain once; changing a value does not', () => {
    const base = ['oscillator a'];
    const { engine, parser } = setup(base);
    parser.parse(['mix m', 'oscillator a', '  into m'].join('\n'));
    expect(engine.applySnapshot()).toBe(true);
    expect(engine.applySnapshot()).toBe(false);
  });
});

describe('a named instrument plays from anywhere', () => {
  const instruments = [
    'instrument lead', '  oscillator saw', '    wave sawtooth',
    'instrument bass', '  range c1 b2', '  oscillator sub', '    wave sine',
    'instrument pads', '  channel 2', '  oscillator soft', '    wave triangle',
    'oscillator loose', '  wave square',
  ];
  const played = (engine) => [...engine.handles.values()].at(-1).patch?.name ?? null;

  it('master instrument lead: the keyboard plays it (it used to be an error)', () => {
    const { engine, result } = setup([...instruments, 'master', '  instrument lead']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    engine.noteOn(60);
    expect(played(engine)).toBe('lead');
    expect(voices(engine).every(v => v.instrument === 'lead')).toBe(true);
  });

  it('an unknown instrument is an error', () => {
    expect(messages(parse([...instruments, 'master', '  instrument nope']).result.errors)).toMatch(/Unknown instrument "nope"/);
  });

  it('without one, the loose oscillators play: the unnamed instrument', () => {
    const { engine } = setup(instruments);
    engine.noteOn(60);
    expect(played(engine)).toBe(null);
  });

  it('a range of keys and a MIDI channel', () => {
    const { engine } = setup(instruments);
    engine.noteOn(30); // f#1
    expect(played(engine)).toBe('bass');
    engine.noteOn(64, { channel: 2 });
    expect(played(engine)).toBe('pads');
    engine.noteOn(64, { channel: 1 });
    expect(played(engine)).toBe(null);
  });

  it('a held key or pad, and a note section, choose one; a held key wins', () => {
    const { engine, result } = setup([...instruments,
      'key q', '  instrument lead', 'pad 1', '  instrument pads', 'note e4', '  instrument bass']);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    engine.noteOn(64);
    expect(played(engine)).toBe('bass');
    engine.noteOn(64, { keyScope: 'key_q', chordScopes: ['key_q'] });
    expect(played(engine)).toBe('lead');
    engine.noteOn(60, { keyScope: 'pad_1', chordScopes: ['pad_1'] });
    expect(played(engine)).toBe('pads');
  });

  it('a key that chooses an instrument is a modifier, not a note', () => {
    const { store } = parse([...instruments, 'key q', '  instrument lead']);
    expect(store.collectActions('key_q')).toEqual([{ type: 'set_instrument', value: 'lead' }]);
  });

  it('a track that names none plays master\'s instrument', () => {
    const { engine } = setup([...instruments, 'master', '  instrument lead']);
    expect(engine.instrumentFor(undefined)?.name).toBe('lead');
    expect(engine.instrumentFor('bass')?.name).toBe('bass');
  });

  it('send and into work the same inside an instrument', () => {
    const { engine, result } = setup([
      'reverb room', '  mix 100',
      'instrument keys', '  into bus', '  send room 25',
      '  mix bus', '    volume 80',
      '  oscillator tine', '    wave triangle',
      'master', '  instrument keys',
    ]);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    engine.noteOn(60);
    const [voice] = voices(engine);
    const into = engine._routeIns.get('mix:bus');
    const send = engine._routeIns.get('send:room');
    expect(voice._sends.some(s => s.connections.includes(into))).toBe(true);
    expect(voice._sends.find(s => s.connections.includes(send)).gain.value).toBeCloseTo(0.25, 6);
  });
});

describe('a track sends and goes into a mix', () => {
  const doc = [
    'loop groove',
    '  track drums',
    '    into kit',
    '    send echo 40',
    '    note c2',
    'delay echo',
    '  mix 100',
    'mix kit',
    'oscillator thump',
    '  wave sine',
  ];

  it('parses clean; names it doesn\'t know are errors', () => {
    const { result, store } = parse(doc);
    expect(clean(result)).toEqual({ errors: [], warnings: [] });
    expect(result.loop.tracks[0]).toMatchObject({ into: 'kit', sends: [{ name: 'echo', amount: 40 }] });
    expect([...store.sendTargets]).toEqual(['echo']);
    const bad = parse(doc.map(l => l.replace('into kit', 'into nowhere')));
    expect(messages(bad.result.errors)).toMatch(/Nothing is a mix named "nowhere"/);
    const share = parse(doc.map(l => l.replace('send echo 40', 'send echo')));
    expect(messages(share.result.errors)).toMatch(/send echo 30/);
  });

  it('its notes carry the routing', () => {
    const { engine, result } = setup(doc);
    const patch = engine.instrumentFor(result.loop.tracks[0].instrument, result.loop.tracks[0]);
    expect(patch).toMatchObject({ name: null, routing: { into: 'kit', sends: [{ name: 'echo', amount: 40 }] } });
    engine.voiceOn('c2', 65.4, { patch });
    const [voice] = voices(engine);
    expect(voice._sends.some(s => s.connections.includes(engine._routeIns.get('mix:kit')))).toBe(true);
    expect(voice._sends.find(s => s.connections.includes(engine._routeIns.get('send:echo'))).gain.value).toBeCloseTo(0.4, 6);
  });
});
