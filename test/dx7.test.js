/**
 * Opening DX7 patches (.syx): a single voice or a bank of 32, as HOT MIX
 * documents of oscillators driving oscillators (src/dx7.js)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS,
  SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { buildPatch } from '../src/engine/synth-patch.js';
import { Synth } from '../src/engine/dsp/kernel.js';
import { readSysex, voiceToDocument, isSysexFile, levelAmp, envelopeOf, pitchOf, lfoHz } from '../src/dx7.js';
import { voice, op, singleSysex, bankSysex } from './helpers/dx7-fixture.js';

initializeChordValues();
const SCHEMAS = { AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils };
const FIXTURE = readFileSync(fileURLToPath(new URL('./fixtures/dx7-hand-ep.syx', import.meta.url)));

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

function parse(doc) {
  const store = new InstanceStore();
  const result = new Parser(SCHEMAS, store).parse(doc);
  return { store, result };
}

describe('reading .syx', () => {
  it('reads the hand-built single voice', () => {
    const { voices, error } = readSysex(FIXTURE);
    expect(error).toBeUndefined();
    expect(voices).toHaveLength(1);
    const [v] = voices;
    expect(v).toMatchObject({ name: 'HAND EP', algorithm: 5, feedback: 6, transpose: 24 });
    expect(v.lfo).toMatchObject({ speed: 35, pmd: 3, wave: 4, pms: 3 });
    // op1 is last in the file
    expect(v.ops[0]).toMatchObject({ rates: [96, 25, 25, 67], levels: [99, 75, 0, 0], level: 99, velocity: 2 });
    expect(v.ops[3]).toMatchObject({ coarse: 14, level: 79, velocity: 7 });
    expect(v.ops[5]).toMatchObject({ fixed: true, coarse: 2, level: 70 });
  });

  it('reads a bank of 32, packed fields and all', () => {
    const voices = Array.from({ length: 32 }, (_, i) => voice({ name: `VOICE ${i + 1}`, algorithm: (i % 32) + 1, feedback: i % 8 }));
    voices[4].ops[1] = op({ detune: 12, velocity: 5, ams: 2, coarse: 3, fine: 41, fixed: 1, leftCurve: 2, rightCurve: 3, rateScaling: 4 });
    voices[4].lfo = { speed: 70, delay: 10, pmd: 20, amd: 30, sync: 1, wave: 5, pms: 6 };
    const read = readSysex(bankSysex(voices));
    expect(read.voices).toHaveLength(32);
    expect(read.voices.map(v => v.name)).toEqual(voices.map(v => v.name));
    expect(read.voices[31]).toMatchObject({ algorithm: 32, feedback: 7 });
    expect(read.voices[4].ops[1]).toMatchObject({
      detune: 12, velocity: 5, ams: 2, coarse: 3, fine: 41, fixed: true, leftCurve: 2, rightCurve: 3, rateScaling: 4,
    });
    expect(read.voices[4].lfo).toEqual({ speed: 70, delay: 10, pmd: 20, amd: 30, sync: 1, wave: 5, pms: 6 });
    // ...and a bank's bare 4096 bytes
    expect(readSysex(bankSysex(voices).subarray(6, 6 + 4096)).voices).toHaveLength(32);
  });

  it('says so when there is no voice in it', () => {
    expect(readSysex(new Uint8Array([0xf0, 0x41, 0x10, 0xf7])).error).toMatch(/no DX7 voice/);
    expect(readSysex(singleSysex(voice()).subarray(0, 100)).error).toMatch(/stops short/);
    expect(isSysexFile('Rom1A.SYX')).toBe(true);
    expect(isSysexFile('bells.mix', 0x6f)).toBe(false);
    expect(isSysexFile('dump.bin', 0xf0)).toBe(true);
  });
});

describe('the DX7 in HOT MIX numbers', () => {
  it('levels are 0.75 dB a step, 1 at 99', () => {
    expect(levelAmp(99)).toBe(1);
    expect(levelAmp(91)).toBeCloseTo(0.5, 5);
    expect(levelAmp(0)).toBe(0);
  });

  it('ratios, detune, transpose and fixed frequencies become cents', () => {
    expect(pitchOf(op({ coarse: 1 })).cents).toBe(0);
    expect(pitchOf(op({ coarse: 0 })).cents).toBe(-1200);
    expect(pitchOf(op({ coarse: 3, detune: 9 }), 36).cents).toBe(1902 + 2 + 1200);
    const fixed = pitchOf(op({ fixed: 1, coarse: 2, fine: 0 }));
    expect(fixed.fixed).toBe(true);
    expect(fixed.hz).toBe(100);
    expect(fixed.cents).toBe(Math.round(1200 * Math.log2(100 / 261.6255653)));
  });

  it('envelopes become attack, decay, sustain and release', () => {
    const fast = envelopeOf(op({ rates: [99, 99, 99, 99], levels: [99, 99, 99, 0] }));
    expect(fast).toMatchObject({ sustain: 100, peak: 1 });
    expect(fast.attack).toBeLessThan(5);
    const slow = envelopeOf(op({ rates: [40, 30, 30, 30], levels: [99, 80, 60, 0] }));
    expect(slow.attack).toBeGreaterThan(fast.attack);
    expect(slow.decay).toBeGreaterThan(100);
    expect(slow.sustain).toBe(Math.round(levelAmp(60) * 100));
    expect(slow.release).toBeGreaterThan(100);
  });

  it('lfo speeds as Dexed counts them', () => {
    expect(lfoHz(0)).toBeCloseTo(0.065, 2);
    expect(lfoHz(35)).toBeCloseTo(5.8, 1);
  });
});

describe('a voice as a document', () => {
  const doc = voiceToDocument(readSysex(FIXTURE).voices[0], { source: 'dx7-hand-ep.syx' });

  it('parses without a mistake, one oscillator an operator', () => {
    const { store, result } = parse(doc);
    expect(result.errors).toEqual([]);
    expect(Object.keys(store.components.global.oscillators).sort()).toEqual(['op1', 'op2', 'op3', 'op4', 'op5', 'op6']);
    expect(doc.split('\n')[0]).toBe('# HAND EP: a DX7 voice, algorithm 5, from dx7-hand-ep.syx');
  });

  it('modulators are silent and drive their carriers (algorithm 5: 2>1, 4>3, 6>5, 6 feeding back)', () => {
    const block = (name) => doc.split('\n\n').find(b => b.startsWith(`oscillator ${name}\n`));
    for (const m of ['op2', 'op4', 'op6']) expect(block(m)).toMatch(/\n {2}volume 0\n/);
    for (const c of ['op1', 'op3', 'op5']) expect(block(c)).not.toMatch(/\n {2}volume 0\n/);
    expect(block('op1')).toMatch(/\n {4}modulation op2 \* [\d.]+/);
    expect(block('op3')).toMatch(/\n {4}modulation op4 \* [\d.]+/);
    expect(block('op5')).toMatch(/\n {4}modulation op6 \* [\d.]+/);
    expect(block('op6')).toMatch(/\n {4}modulation op6 \* [\d.]+ {2}# feedback/);
    // op4 at 14 times the note; op6 fixed at 100 Hz, with the key taken out
    expect(block('op4')).toMatch(/pitch 4569 {2}# ratio 14/);
    expect(block('op6')).toMatch(/# fixed 100 Hz\n {4}modulation key \* -12/);
    // Velocity drives the modulators harder; vibrato from the lfo (sine)
    expect(block('op2')).toMatch(/volume 0\n {4}modulation velocity \* 7/);
    expect(doc).toMatch(/\nlfo vibrato\n {2}wave sine\n {2}rate 5.8/);
  });

  it('the synth plays it: carriers sound, modulators drive them', () => {
    const { store } = parse(doc);
    const built = buildPatch({ store, components: store.components.global, scopeKey: null, env: { velocity: 100, midi: 60 } });
    expect(built).not.toBeNull();
    const links = built.patch.routes.filter(r => r.from === 'oscillator');
    expect(links).toHaveLength(4); // 2>1, 4>3, 6>5, 6>6
    const synth = new Synth(48000);
    synth.setPatch(built.patch);
    synth.noteOn(1, 261.63, { frame: 0, velocity: 100 });
    const l = new Float32Array(9600);
    synth.render(l, new Float32Array(9600));
    synth.free();
    const peak = l.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThan(2);
  });

  it('every algorithm makes a document that parses', () => {
    for (let a = 1; a <= 32; a++) {
      const text = voiceToDocument(voice({ algorithm: a, feedback: 7, lfo: { speed: 60, delay: 0, pmd: 50, amd: 50, sync: 0, wave: a % 6, pms: 5 } }));
      const { result } = parse(text);
      expect(result.errors, `algorithm ${a}`).toEqual([]);
    }
  });

  it('algorithm 4 feeds op4 back round to op6', () => {
    const text = voiceToDocument(voice({ algorithm: 4, feedback: 7 }));
    const op6 = text.split('\n\n').find(b => b.startsWith('oscillator op6\n'));
    expect(op6).toMatch(/modulation op4 \* [\d.]+ {2}# feedback/);
  });

  it('leaves out operators nobody hears', () => {
    const quiet = voice({ algorithm: 1 });
    quiet.ops[5] = op({ level: 0 }); // op6 drives op5, which drives op4...
    quiet.ops[1] = op({ level: 0 }); // op2 drives op1
    const text = voiceToDocument(quiet);
    expect(text).not.toMatch(/oscillator op6|oscillator op2/);
    expect(text).toMatch(/oscillator op5/);
  });
});
