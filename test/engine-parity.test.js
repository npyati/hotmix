/**
 * Engine parity (CL-68): the same documents played on the browser voices
 * (voice.js, the classic and new engines) and on the Rust synth (the
 * synth engine), offline, and compared. What each plays is read the same
 * way the instrument is heard: the pitches present in the synth's sound
 * must be the pitches the browser voices are tuned to, the same notes
 * must start, and a held note's envelope must have the same shape.
 *
 * A difference is a bug, or listed in KNOWN with why.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { Voice } from '../src/engine/voice.js';
import { SynthVoice } from '../src/engine/synth-voice.js';
import { SplitVoice } from '../src/engine/synth-split.js';
import { Synth } from '../src/engine/dsp/kernel.js';
import { DRIFT_CENTS } from '../src/engine/synth-patch.js';
import { runSynthCommand } from '../src/engine/dsp/synth-commands.js';
import { _markLoaded, _setChosen } from '../src/engine/dsp/next.js';
import { SEED_DOCUMENT } from '../src/seed-document.js';
import { PRESETS } from '../src/presets.js';
import { fakeContext, manualTransport, installFakeWorklet } from './helpers/fake-audio.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const SR = 48000;
const lines = (...l) => l.join('\n');

/**
 * The documents. `envelope: true` compares a held note's level over time
 * (for documents whose level nothing else moves).
 */
const CORPUS = [
  { name: 'a sine', doc: lines('oscillator tone', '  wave sine'), envelope: true },
  { name: 'a sawtooth, slow attack and decay', envelope: true,
    doc: lines('oscillator tone', '  wave sawtooth', 'master', '  attack 200', '  decay 300', '  sustain 40') },
  { name: 'a square an octave up', envelope: true,
    doc: lines('oscillator tone', '  wave square', '  octave 1', 'master', '  attack 50', '  sustain 70') },
  { name: 'a triangle with its own envelope', envelope: true,
    doc: lines('oscillator tone', '  wave triangle', '  attack 120', '  decay 200', '  sustain 50') },
  { name: 'two oscillators a fifth apart',
    doc: lines('oscillator low', '  wave sine', 'oscillator high', '  wave sine', '  pitch 700') },
  { name: 'detuned', doc: lines('oscillator tone', '  wave sine', '  detune 30') },
  { name: 'an oscillator through its own lowpass', envelope: true,
    doc: lines('oscillator tone', '  wave sawtooth', '  filter dark', 'lowpass dark', '  frequency 900') },
  { name: 'a pulse', doc: lines('oscillator tone', '  wave pulse', '  duty 25') },
  { name: 'a chord on a key', midi: 62,
    doc: lines('oscillator tone', '  wave sine', 'note d', '  chord min') },
  { name: 'the seed', doc: SEED_DOCUMENT },
  ...PRESETS.map(p => ({ name: `starter: ${p.name}`, doc: p.doc })),
];

/**
 * Differences known and accepted, by document name: what differs and why.
 * (Empty is the goal.)
 */
const KNOWN = {};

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

function play(doc, engineName, midi) {
  _setChosen(engineName);
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(doc);
  const ctx = fakeContext({ sampleRate: SR });
  if (engineName !== 'classic') _markLoaded(ctx);
  const engine = new AudioEngine(ctx, store);
  engine.setTransport(manualTransport(ctx));
  engine.applySnapshot();
  engine.noteOn(midi, { velocity: 100 });
  return { ctx, engine, result };
}

/** What the browser voices tune to: every oscillator copy's frequency in Hz, and each voice's envelope */
function browserNotes(engine) {
  const voices = [...engine.voices.values()].filter(v => v instanceof Voice);
  const freqs = [];
  const envelopes = [];
  for (const voice of voices) {
    for (const [index, entry] of voice.oscillators.entries()) {
      // (an oscillator at volume 0 only drives others: nothing to hear)
      if (voice._liveOscs?.[index]?.levelOf?.() === 0) continue;
      for (const { osc } of entry.copies) {
        if (osc.kind !== 'oscillator') continue; // a recording
        freqs.push(osc.frequency.value * 2 ** (osc.detune.value / 1200));
      }
      envelopes.push(entry.tracker);
    }
  }
  return { voices: voices.length, freqs, envelopes };
}

/** The synth engine's commands for the note, run on the Rust synth, rendered */
function synthSound(engine, seconds) {
  const l = new Float32Array(Math.round(seconds * SR));
  const r = new Float32Array(l.length);
  // Every synth: the bus's, and one for each route a routed note takes
  // (CL-91), summed as their outputs reach the master chain
  for (const host of engine._noteHosts.values()) {
    const synth = new Synth(SR, 1);
    const hl = new Float32Array(l.length);
    const hr = new Float32Array(l.length);
    host.flush();
    for (const c of host.node.port.messages.flat()) runSynthCommand(synth, c);
    synth.render(hl, hr);
    synth.free();
    for (let i = 0; i < l.length; i++) { l[i] += hl[i]; r[i] += hr[i]; }
  }
  // (a note split between synths, CL-46, is one note)
  const notes = [...engine.voices.values()].filter(v => v instanceof SynthVoice || v instanceof SplitVoice).length;
  return { l, r, notes };
}

/** Magnitude of frequency f in x[from..to), Hann-windowed (Goertzel) */
function magnitude(x, f, from, to) {
  const n = to - from;
  const w = (2 * Math.PI * f) / SR;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = 0; i < n; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    const s0 = x[from + i] * hann + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(s1 * s1 + s2 * s2 - coeff * s1 * s2) / n;
}

const cents = (c) => 2 ** (c / 1200);
const rms = (x, from, to) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += x[i] * x[i];
  return Math.sqrt(sum / Math.max(1, to - from));
};

/** Compare one document; returns the differences found, as sentences */
function compare({ doc, midi = 60, envelope = false }) {
  const differences = [];
  const browser = play(doc, 'classic', midi);
  const ours = play(doc, 'synth', midi);
  const b = browserNotes(browser.engine);
  // Notes the synth engine still plays as voices (effects in a note section)
  const stillVoices = browserNotes(ours.engine);
  const sound = synthSound(ours.engine, 1.2);

  if (!b.voices) differences.push('the browser voices played nothing: nothing to compare');
  if (b.voices !== sound.notes + stillVoices.voices) {
    differences.push(`notes started: ${b.voices} on the browser voices, ${sound.notes} on the synth (+${stillVoices.voices} as voices)`);
  }

  // Every pitch the browser voices play is in the synth's sound (in the
  // first half second: an arpeggio's first step is short)
  const from = Math.round(0.02 * SR);
  const to = Math.round(0.52 * SR);
  const mono = sound.l.map((v, i) => v + sound.r[i]);
  // (a note left on browser voices drifts, as the new engine's do, by up
  // to DRIFT_CENTS: a note sent or routed into a mix, CL-82's starters)
  const expected = b.freqs.filter(f => !stillVoices.freqs.some(g => Math.abs(1200 * Math.log2(f / g)) < DRIFT_CENTS + 1));
  const level = (f) => Math.max(...[-10, -5, 0, 5, 10].map(c => magnitude(mono, f * cents(c), from, to)));
  const floor = (f) => Math.min(magnitude(mono, f * cents(-80), from, to), magnitude(mono, f * cents(80), from, to));
  for (const f of new Set(expected.map(f => Math.round(f * 100) / 100))) {
    const at = level(f);
    if (!(at > 1e-4 && at > 4 * floor(f))) {
      differences.push(`${f.toFixed(1)} Hz: the browser voices play it, the synth ${at > 1e-4 ? 'barely' : 'not at all'} (${at.toExponential(1)} against ${floor(f).toExponential(1)} beside it)`);
    }
  }

  // ...and the synth plays nothing loud the browser voices don't: its
  // strongest pitch is one of theirs, or a harmonic of one
  if (expected.length) {
    let best = { f: 0, m: 0 };
    for (let f = 30; f < 4000; f *= cents(25)) {
      const m = magnitude(mono, f, from, to);
      if (m > best.m) best = { f, m };
    }
    const fits = expected.some(e => {
      const ratio = best.f / e;
      const harmonic = Math.max(1, Math.round(ratio));
      return Math.abs(1200 * Math.log2(ratio / harmonic)) < 30;
    });
    if (best.m > 1e-4 && !fits) differences.push(`the synth's strongest pitch, ${best.f.toFixed(1)} Hz, isn't one the browser voices play`);
  }

  // A held note's level follows the same envelope
  if (envelope && b.envelopes.length === 1) {
    const tracker = b.envelopes[0];
    const ref = 1.0;
    const window = Math.round(0.01 * SR);
    const levelAt = (t) => rms(mono, Math.round(t * SR) - window, Math.round(t * SR) + window);
    // The envelope over the same window (a wave's level scales with it)
    const envelopeAt = (t) => {
      let sum = 0;
      for (let i = -window; i < window; i++) sum += tracker.valueAt(t + i / SR) ** 2;
      return Math.sqrt(sum / (2 * window));
    };
    for (const t of [0.05, 0.1, 0.2, 0.3, 0.45, 0.7]) {
      const want = envelopeAt(t) / envelopeAt(ref);
      const got = levelAt(t) / levelAt(ref);
      if (Math.abs(want - got) > 0.06) {
        differences.push(`level at ${t}s: ${got.toFixed(2)} of the held level on the synth, ${want.toFixed(2)} on the browser voices`);
      }
    }
  }
  return differences;
}

describe('Engine parity: the browser voices and the Rust synth play the same', () => {
  for (const entry of CORPUS) {
    it(entry.name, () => {
      const differences = compare(entry);
      expect(differences).toEqual(KNOWN[entry.name] ?? []);
    });
  }

  it('catches a difference when there is one', () => {
    // The synth told a different patch (a fifth up) than the voices play
    const browser = play(lines('oscillator tone', '  wave sine'), 'classic', 60);
    const ours = play(lines('oscillator tone', '  wave sine', '  pitch 700'), 'synth', 60);
    const [f] = browserNotes(browser.engine).freqs;
    const sound = synthSound(ours.engine, 1.2);
    const mono = sound.l.map((v, i) => v + sound.r[i]);
    const from = Math.round(0.02 * SR);
    const to = Math.round(0.52 * SR);
    expect(magnitude(mono, f * cents(700), from, to)).toBeGreaterThan(10 * magnitude(mono, f, from, to));
  });
});
