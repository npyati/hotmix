// Every hint, taken, leaves an instrument the parser accepts: the web's
// palette, the phone web's bar and the iPhone app all offer these
// (src/editor/hints.js)
import { describe, it, expect } from 'vitest';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { Parser } from '../src/dsl/parser.js';
import { InstanceStore, instanceStore } from '../src/dsl/instance-store.js';
import { hints, hintChange, blockHints, kindGroups } from '../src/editor/hints.js';

initializeChordValues();

const errorsIn = (text) => {
  const store = new InstanceStore();
  const parser = new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, store);
  return parser.parse(text).errors.map(e => `${e.line}: ${e.message}`);
};
const take = (text, head, item, typed) => {
  const c = hintChange(text, head, item.act, typed);
  return { text: text.slice(0, c.from) + c.insert + text.slice(c.to), caret: c.caret };
};
const find = (h, label) => h.groups.flatMap(g => g.items).find(i => i.label === label);
const labels = (h, group) => h.groups.find(g => g.name === group)?.items.map(i => i.label) ?? [];
// `|` marks the cursor
const cursor = (marked) => ({ text: marked.replace('|', ''), head: marked.indexOf('|') });

const DOC = `variable cut = 900 [100, 9000]
variable plain = 40

oscillator lead
  wave sawtooth
  pitch 0
  volume 40
  lowpass 900
    resonance 4

mix bus
  volume 50

lfo sweep
  rate 5
  depth 20

envelope pluck
  attack 5
  delay 10

lowpass tone
  frequency 900

reverb room
  mix 20

device keys = minilab
  clock in

pad 1
  chord minor

note c2
  volume 50

key f
  chord major

knob 1
  controls cut

instrument felt
  attack 5
  oscillator body
    wave sine

pattern beat
  steps 8
  1 c2

pattern other
  1 c3

pattern both
  play beat

scene verse
  cut 400

module wash
  input
  setting amount = 40 [0, 100]
  delay 300
    mix amount

loop groove
  track bass
    instrument felt
    note c2

song
  2 bars bass

master
  volume 50
  compressor
  effect room
`.replace('  compressor\n', '').replace('note c2\n  volume 50', 'note c2\n  chord minor');

describe('Hints', () => {
  it('starts from a document with no mistakes', () => expect(errorsIn(DOC)).toEqual([]));

  it('every hint, on every line of it, writes something the parser accepts', () => {
    // (names already taken are read from the open document)
    new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, instanceStore).parse(DOC);
    const wrong = new Map(), waiting = new Map();
    let taken = 0;
    const parsed = new Map(); // many hints write the same thing from different lines
    let at = 0;
    for (const line of DOC.split('\n')) {
      for (const head of new Set([at + (line.length - line.trimStart().length), at + line.length])) {
        const h = hints(DOC, head);
        for (const item of h.groups.flatMap(g => g.items)) {
          const out = take(DOC, head, item, h.typed);
          taken++;
          expect(out.caret).toBeLessThanOrEqual(out.text.length);
          if (!parsed.has(out.text)) parsed.set(out.text, errorsIn(out.text));
          const errors = parsed.get(out.text);
          // (a setting with no usual value waits for one: hinted next, below)
          if (errors.length === 1 && /requires a value|not a value/.test(errors[0]) && / $/.test(out.text.slice(0, out.caret))) {
            waiting.set(`${item.label}`, out);
            continue;
          }
          if (errors.length) wrong.set(`${item.label} on "${line}"`, errors[0]);
        }
      }
      at += line.length + 1;
    }
    expect(taken).toBeGreaterThan(1000);
    // Each waiting setting is offered something to finish it with
    for (const [label, out] of waiting) {
      const next = hints(out.text, out.caret);
      expect([label, next.kind, next.groups.length > 0]).toEqual([label, 'value', true]);
    }
    expect([...wrong].map(([k, v]) => `${k} => ${v}`)).toEqual([]);
  }, 30000); // thousands of documents: a slow machine needs longer than the usual 5 s

  it('an lfo on pitch: offered with the cursor after the number, and both ends written', () => {
    const { text, head } = cursor('oscillator lead\n  wave sawtooth\n  pitch 0|\n');
    const out = take(text, head, find(hints(text, head), 'new lfo')).text;
    expect(out).toMatch(/^oscillator lead\n  wave sawtooth\n  pitch 0\n    modulation (\w+)\n\nlfo \1\n  rate 5\n/);
    expect(errorsIn(out)).toEqual([]);
  });

  it('a lowpass under an oscillator, then its own settings', () => {
    const { text, head } = cursor('oscillator lead|\n  wave sawtooth\n');
    const h = hints(text, head);
    expect(labels(h, 'add a filter')).toEqual(['lowpass', 'highpass', 'bandpass', 'notch']);
    const out = take(text, head, find(h, 'lowpass'));
    expect(out.text).toMatch(/^oscillator lead\n  lowpass \d+\n/);
    expect(labels(hints(out.text, out.caret), 'settings')).toContain('resonance');
  });

  it('a filter nothing uses says where it can be heard', () => {
    const { text, head } = cursor('oscillator lead\n  wave sawtooth\n\nlowpass tone|\n  frequency 900\n\nmaster\n  volume 50\n');
    const h = hints(text, head);
    expect(labels(h, 'use it')).toEqual(['on lead', 'on master']);
    const out = take(text, head, find(h, 'on lead')).text;
    expect(out).toContain('oscillator lead\n  filter tone\n');
    expect(labels(hints(out, out.indexOf('tone\n  freq') + 4), 'use it')).toEqual(['on master']);
  });

  it('a half-typed word narrows them, and taking one finishes it', () => {
    const top = cursor('oscillator lead\n  volume 40\n\nlow|');
    const h = hints(top.text, top.head);
    expect(h.groups.flatMap(g => g.items.map(i => i.label))).toEqual(['lowpass']);
    expect(take(top.text, top.head, find(h, 'lowpass'), h.typed).text).toMatch(/\n\nlowpass \w+\n/);

    const setting = cursor('oscillator lead\n  volume 40\n  det|\n');
    const s = hints(setting.text, setting.head);
    expect(take(setting.text, setting.head, find(s, 'detune'), s.typed)).toEqual({
      text: 'oscillator lead\n  volume 40\n  detune 0\n', caret: 'oscillator lead\n  volume 40\n  detune 0'.length,
    });

    const value = cursor('oscillator lead\n  wave sa|\n');
    const v = hints(value.text, value.head);
    expect(labels(v, 'choices')).toEqual(['sawtooth']);
    expect(take(value.text, value.head, find(v, 'sawtooth'), v.typed).text).toBe('oscillator lead\n  wave sawtooth\n');
  });

  it('on a value, the rest of its block is offered too', () => {
    const { text, head } = cursor('oscillator lead\n  wave sawtooth|\n  pitch 0\n');
    const block = blockHints(text, head);
    expect(block.heading).toContain('lead');
    const out = take(text, head, find(block, 'lowpass')).text;
    expect(out).toBe('oscillator lead\n  lowpass 1000\n  wave sawtooth\n  pitch 0\n');
    expect(errorsIn(out)).toEqual([]);
  });

  it('a new filter starts where it can be heard', () => {
    const text = 'oscillator lead\n  volume 40\n\n';
    const out = take(text, text.length, find(hints(text, text.length), 'lowpass')).text;
    expect(out).toContain('  frequency 1000\n');
  });

  it('every kind of block the language has can be added', () => {
    const kinds = kindGroups().flatMap(g => g.items.map(i => i.label));
    expect(kinds).toEqual(expect.arrayContaining([
      ...Object.keys(COMPONENT_SCHEMAS), ...Object.keys(TRIGGER_SCHEMAS),
      'loop', 'song', 'variable', 'pattern', 'scene', 'module', 'list', 'device', 'name',
    ]));
  });

  it('the name goes at the top, once', () => {
    const text = 'oscillator lead\n  volume 40\n';
    const out = take(text, text.length, find(hints(text, text.length), 'name'));
    expect(out.text).toBe(`name untitled\n\n${text}`);
    expect(take(out.text, out.text.length, find(hints(out.text, out.text.length), 'name')).text).toBe(out.text);
  });
});
