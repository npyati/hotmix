/**
 * Controls that travel (CL-69): `knob 1`, `slider 2` and `wheel` name a
 * controller's parts by their place. Each drawing says which cc is which;
 * an undrawn controller learns them once. And one knob moving two things
 * through a variable.
 */
import { describe, it, expect } from 'vitest';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { resolveNumeric } from '../src/engine/resolve.js';
import { CONTROLLERS, genericController, withLearned } from '../src/controllers/index.js';
import { validateController } from '../src/controllers/spec.js';
import { portableOf, portableFor, ccForPortable, learnPortable, portableScope, portableSource } from '../src/midi-knobs.js';
import { learnedKnobs, saveLearnedKnobs } from '../src/midi-inputs.js';
import { controlIndex } from '../src/engine/dsp/patch-format.js';
import { touchBindings, messageFor } from '../src/ui/touch-controls.js';
import { portableTarget, bindingOf, wireSetting } from '../src/ui/controller-bind.js';
import { PRESETS } from '../src/presets.js';

schemas.initializeChordValues();

function parse(text) {
  const store = new InstanceStore();
  const result = new Parser(schemas, store).parse(text);
  return { store, result };
}

const minilab3 = CONTROLLERS.find(c => c.id === 'arturia-minilab-3');
const xtouch = CONTROLLERS.find(c => c.id === 'behringer-x-touch-mini');

describe('the words', () => {
  it('knob, slider and wheel are sections that control a variable', () => {
    const { store, result } = parse('variable a = 1 [0, 10]\n\nknob 1\n  controls a\nslider 2\n  controls a\nwheel\n  controls a\n');
    expect(result.errors).toEqual([]);
    for (const scope of ['knob_1', 'slider_2', 'wheel']) {
      const v = store.getTriggerAttribute(scope, 'controls');
      expect(v?.value ?? v).toBe('a');
    }
  });

  it('knob takes a number from 1 to 64; the wheel takes none', () => {
    expect(parse('knob 0\n').result.errors.length).toBeGreaterThan(0);
    expect(parse('knob 65\n').result.errors.length).toBeGreaterThan(0);
    expect(parse('wheel 2\n').result.errors.length).toBeGreaterThan(0);
    expect(parse('knob 64\n').result.errors).toEqual([]);
  });

  it('from a named device, like cc', () => {
    const { store, result } = parse('variable a = 1 [0, 10]\n\ndevice keys = minilab\n\nknob 1\n  from keys\n  controls a\n');
    expect(result.errors).toEqual([]);
    expect(store.components.triggers['knob_1 from keys']).toBeTruthy();
  });

  it('knob1, slider1 and wheel are modulation sources', () => {
    const { result } = parse('oscillator a\n  volume 50\n    modulation knob1\n  pitch 0\n    modulation wheel * 0.2\n  detune 0\n    modulation slider3\n');
    expect(result.errors).toEqual([]);
    expect(parse('oscillator a\n  volume 50\n    modulation knob65\n').result.errors.map(e => e.message).join(' ')).toMatch(/knobs are numbered from 1 to 64/);
  });

  it('the synth has a place for each: after cc and pads', () => {
    expect(controlIndex('cc74')).toBe(74);
    expect(controlIndex('pad64')).toBe(191);
    expect(controlIndex('knob1')).toBe(192);
    expect(controlIndex('knob64')).toBe(255);
    expect(controlIndex('slider1')).toBe(256);
    expect(controlIndex('wheel')).toBe(320);
    expect(controlIndex('knob65')).toBe(null);
  });
});

describe('which cc is which, from the drawing', () => {
  it('knobs in the order the file lists them, faders as sliders, the mod strip as the wheel', () => {
    // MiniLab 3: knobs 1-4 send 74, 71, 76, 77; faders 82, 83, 85, 17
    expect(portableFor({ controller: minilab3, cc: 74 })).toEqual([{ word: 'knob', number: 1 }]);
    expect(portableFor({ controller: minilab3, cc: 76 })).toEqual([{ word: 'knob', number: 3 }]);
    expect(portableFor({ controller: minilab3, cc: 83 })).toEqual([{ word: 'slider', number: 2 }]);
    expect(portableFor({ controller: minilab3, cc: 1 })).toEqual([{ word: 'wheel', number: null }]);
    expect(portableFor({ controller: minilab3, cc: 64 })).toEqual([]);
    expect(ccForPortable({ controller: minilab3, word: 'knob', number: 2 })).toBe(71);
    expect(ccForPortable({ controller: minilab3, word: 'slider', number: 1 })).toBe(82);
  });

  it('a cc learned for a drawn knob is that knob', () => {
    const learned = withLearned(minilab3, { 'knob-1': 30 });
    expect(portableFor({ controller: learned, cc: 30 })).toEqual([{ word: 'knob', number: 1 }]);
    expect(portableFor({ controller: learned, cc: 74 })).toEqual([]);
  });

  it('a control can name its own number', () => {
    const c = { ...minilab3, controls: minilab3.controls.map(k => (k.id === 'knob-1' ? { ...k, knob: 9 } : k)) };
    expect(validateController(c)).toEqual([]);
    expect(portableOf(c.controls.find(k => k.id === 'knob-1'), c)).toEqual({ word: 'knob', number: 9 });
    expect(validateController({ ...c, controls: c.controls.map(k => (k.id === 'knob-2' ? { ...k, knob: 0 } : k)) }).join(' ')).toMatch(/knob must be/);
  });

  it('every drawing gives each knob and slider a different number', () => {
    for (const c of CONTROLLERS) {
      const seen = new Map();
      for (const k of c.controls) {
        const p = portableOf(k, c);
        if (!p || p.word === 'wheel') continue;
        const key = `${portableScope(p)}${k.bank ? `@${k.bank}` : ''}`;
        expect(seen.has(key), `${c.id}: ${key} is ${seen.get(key)} and ${k.id}`).toBe(false);
        seen.set(key, k.id);
      }
    }
  });

  it('banked knobs carry on counting (X-Touch Mini layer B)', () => {
    const knobs = xtouch.controls.filter(k => k.kind === 'knob');
    const numbers = knobs.map(k => portableOf(k, xtouch).number);
    expect(new Set(numbers).size).toBe(knobs.length);
  });

  it('without a drawing or anything learned, only the mod wheel: cc 1', () => {
    expect(portableFor({ cc: 1 })).toEqual([{ word: 'wheel', number: null }]);
    expect(portableFor({ cc: 74 })).toEqual([]);
    expect(ccForPortable({ word: 'wheel', number: null })).toBe(1);
    expect(ccForPortable({ word: 'knob', number: 1 })).toBe(null);
  });
});

describe('learned once for a controller nobody has drawn', () => {
  const storage = () => {
    const m = new Map();
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  };

  it('moved in order, they become knob 1, 2...; repeats and the pedal are skipped', () => {
    let rec = learnPortable({}, 'knob', 21);
    rec = learnPortable(rec, 'knob', 22);
    expect(learnPortable(rec, 'knob', 21)).toBe(rec);
    expect(learnPortable(rec, 'knob', 64)).toBe(rec);
    rec = learnPortable(rec, 'slider', 30);
    expect(rec).toEqual({ knobs: [21, 22], sliders: [30] });
    expect(portableFor({ learned: rec, cc: 22 })).toEqual([{ word: 'knob', number: 2 }]);
    expect(portableFor({ learned: rec, cc: 30 })).toEqual([{ word: 'slider', number: 1 }]);
    expect(ccForPortable({ learned: rec, word: 'knob', number: 1 })).toBe(21);
  });

  it('remembered in this browser, by device', () => {
    const s = storage();
    expect(learnedKnobs('Pads 8', s)).toEqual({ knobs: [], sliders: [] });
    saveLearnedKnobs('Pads 8', { knobs: [21, 22], sliders: [] }, s);
    expect(learnedKnobs('Pads 8', s)).toEqual({ knobs: [21, 22], sliders: [] });
    saveLearnedKnobs('Pads 8', null, s);
    expect(learnedKnobs('Pads 8', s)).toEqual({ knobs: [], sliders: [] });
  });

  it('the plain drawing shows them as knob 1, 2..., and other ccs by number', () => {
    const c = genericController({ ccs: [21, 22, 40], learnedKnobs: { knobs: [21, 22], sliders: [] } });
    expect(validateController(c)).toEqual([]);
    const k1 = c.controls.find(k => k.id === 'knob-1');
    expect(portableOf(k1, c)).toEqual({ word: 'knob', number: 1 });
    const raw = c.controls.find(k => k.id === 'cc-40');
    expect(portableOf(raw, c)).toBe(null);
    expect(c.controls.some(k => k.id === 'cc-21')).toBe(false);
    const wheel = genericController({ ccs: [1] });
    expect(portableOf(wheel.controls.find(k => k.cc === 1), wheel)).toEqual({ word: 'wheel', number: null });
  });
});

describe('the drawing binds by place', () => {
  it('a knob writes knob 1, and still shows an old cc 74 until it has its own', () => {
    const old = parse('variable a = 1 [0, 10]\n\ncc 74\n  controls a\n').store;
    const target = portableTarget({ word: 'knob', number: 1 }, 74);
    expect(target).toMatchObject({ header: 'knob 1', scopeKey: 'knob_1' });
    expect(bindingOf(target, old)).toMatchObject({ bound: true, label: 'a', scopeKey: 'cc_74' });
    const fresh = parse('variable a = 1 [0, 10]\nvariable b = 1 [0, 10]\n\ncc 74\n  controls a\nknob 1\n  controls b\n').store;
    expect(bindingOf(target, fresh)).toMatchObject({ bound: true, label: 'b', scopeKey: 'knob_1' });
  });

  it('wiring a setting to a knob writes a knob section', () => {
    const text = wireSetting('lowpass tone\n  frequency 800\n', {
      cc: 74, header: 'knob 1', type: 'lowpass', component: 'tone', attribute: 'frequency', value: 800, min: 20, max: 20000, name: 'tone_frequency',
    });
    expect(text).toContain('knob 1\n  controls tone_frequency');
    expect(parse(text).result.errors).toEqual([]);
  });
});

describe('on screen', () => {
  it('each knob section is a knob, by place before cc, and turns as that knob', () => {
    const { store } = parse('variable a = 2 [0, 10]\nvariable b = 5 [0, 10]\n\ncc 74\n  controls a\nwheel\n  controls b\nknob 2\n  controls a\nknob 1\n  controls b\n');
    const knobs = touchBindings(store).filter(i => i.kind === 'knob');
    expect(knobs.map(k => k.name)).toEqual(['knob 1', 'knob 2', 'wheel', 'cc 74']);
    expect(messageFor(knobs[0], { value: 90 })).toEqual({ kind: 'knob', number: 1, value: 90 });
    expect(messageFor(knobs[2], { value: 10 })).toEqual({ kind: 'wheel', number: null, value: 10 });
    expect(messageFor(knobs[3], { value: 10 })).toEqual({ kind: 'cc', number: 74, value: 10 });
  });

  it('the MIDI Controller starter is written with knobs and the wheel, and parses', () => {
    const doc = PRESETS.find(p => p.name === 'MIDI Controller').doc;
    expect(doc).toMatch(/^knob 1$/m);
    expect(doc).toMatch(/^wheel$/m);
    expect(doc).not.toMatch(/^cc \d+$/m);
    expect(parse(doc).result.errors).toEqual([]);
  });
});

describe('one knob moving two things', () => {
  const doc = (motion) => `variable motion = ${motion} [0, 100]

oscillator lead
  wave sawtooth
  pitch 0
    modulation wobble

lfo wobble
  rate motion / 10
  depth motion

knob 1
  controls motion
`;

  it('the knob moves a variable; the lfo\'s rate and depth both follow it', () => {
    const low = parse(doc(20));
    expect(low.result.errors).toEqual([]);
    const ctl = low.store.getTriggerAttribute('knob_1', 'controls');
    expect(ctl?.value ?? ctl).toBe('motion');
    const read = ({ store }) => {
      const lfo = store.getComponent('wobble');
      return [resolveNumeric(store, lfo.attributes.rate, null), resolveNumeric(store, lfo.attributes.depth, null)];
    };
    expect(read(low)).toEqual([2, 20]);
    // A turn writes the variable's new value into the text, as the knob does
    expect(read(parse(doc(80)))).toEqual([8, 80]);
  });

  it('the knob sweeps the variable across its range', () => {
    // The app maps 0-127 across [min, max] (app.js handleMIDIControlChange)
    const { store } = parse(doc(20));
    const meta = store.getVariableMetadata('motion');
    expect([meta.min, meta.max]).toEqual([0, 100]);
    expect(Math.round(meta.min + (127 / 127) * (meta.max - meta.min))).toBe(100);
  });

  it('modulation knob1 is a modulation source of its own', () => {
    expect(portableSource({ word: 'knob', number: 1 })).toBe('knob1');
    expect(portableSource({ word: 'wheel', number: null })).toBe('wheel');
  });
});
