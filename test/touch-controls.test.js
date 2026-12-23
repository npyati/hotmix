/**
 * On-screen controls (src/ui/touch-controls.js): every knob, button, pad
 * and key binding in the document becomes a control, read from the parsed
 * store, and each sends what the hardware part would.
 */
import { describe, it, expect } from 'vitest';
import { touchBindings, messageFor, ccOf, variableFraction, noteNumber, touchHTML } from '../src/ui/touch-controls.js';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';

schemas.initializeChordValues();

function storeOf(text) {
  const store = new InstanceStore();
  new Parser(schemas, store).parse(text);
  return store;
}

const DOC = `variable bite = 25 [0, 100]
variable shape = saw [sine, saw, square]

oscillator a
  wave shape

pad 3
  chord minor

cc 20
  chord minor7

cc 74
  controls bite

pad 1
  chord major
  mode arp

cc 71
  controls shape

key c1
  chord minor

note e4
  chord sus4
`;

describe('touch controls', () => {
  it('lists every binding: knobs by cc, then buttons, pads and keys', () => {
    const items = touchBindings(storeOf(DOC));
    expect(items.map(i => `${i.kind} ${i.number} ${i.label}`)).toEqual([
      'knob 71 shape',
      'knob 74 bite',
      'button 20 minor7',
      'pad 1 major arp',
      'pad 3 minor',
      'key 24 minor',
      'key 64 sus4',
    ]);
  });

  it('a knob sits where its variable is in its range', () => {
    const items = touchBindings(storeOf(DOC));
    expect(items.find(i => i.number === 74).fraction).toBe(0.25);
    expect(items.find(i => i.number === 71).fraction).toBe(0.5);
    expect(ccOf(0.25)).toBe(32);
    expect(variableFraction({ value: 3, min: 2, max: 4 })).toBe(0.5);
  });

  it('a document with no bindings has no controls', () => {
    expect(touchBindings(storeOf('oscillator a\n  wave sine\n'))).toEqual([]);
  });

  it('each control sends what the hardware would', () => {
    expect(messageFor({ kind: 'knob', number: 74 }, { value: 90.4 })).toEqual({ kind: 'cc', number: 74, value: 90 });
    expect(messageFor({ kind: 'button', number: 20 }, { down: true })).toEqual({ kind: 'cc', number: 20, value: 127, down: true });
    expect(messageFor({ kind: 'button', number: 20 }, { down: false })).toMatchObject({ value: 0 });
    expect(messageFor({ kind: 'pad', number: 3 }, { down: true })).toEqual({ kind: 'pad', number: 3, down: true });
    expect(messageFor({ kind: 'key', number: 24 }, { down: false })).toEqual({ kind: 'note', number: 24, down: false });
  });

  it('note names read as HOT MIX writes them', () => {
    expect(noteNumber('c', 4)).toBe(60);
    expect(noteNumber('c#', -1)).toBe(1);
    expect(noteNumber('x', 4)).toBe(null);
  });

  it('draws knobs as sliders and the rest as buttons, grouped', () => {
    const html = touchHTML(touchBindings(storeOf(DOC)));
    expect(html.match(/role="slider"/g)).toHaveLength(2);
    expect(html).toContain('touch-group-pad');
    expect(html).toContain('aria-label="pad 3, minor"');
  });
});

describe('controls for sections written from a device', () => {
  it('shows each device\'s pad and knob, and sends as that device', () => {
    const store = storeOf(`variable cutoff = 2000 [200, 8000]
device pads = launchpad
device knobs = minilab

oscillator a
  wave sawtooth

cc 74
  from knobs
  controls cutoff

pad 1
  chord minor

pad 1
  from pads
  chord major
`);
    const items = touchBindings(store);
    const pads = items.filter(i => i.kind === 'pad');
    expect(pads.map(p => p.device)).toEqual(expect.arrayContaining([null, 'pads']));
    expect(new Set(pads.map(p => p.id)).size).toBe(2);
    const knob = items.find(i => i.kind === 'knob');
    expect(knob.device).toBe('knobs');
    expect(knob.name).toBe('cc 74 · knobs');
    expect(messageFor(knob, { value: 64 })).toEqual({ kind: 'cc', number: 74, value: 64, device: 'knobs' });
  });
});

describe('a pad that runs the loop says what it does', () => {
  it('labels starts, scene and turns', () => {
    const store = storeOf(`oscillator a
  wave sine
delay echo
  time 1/8 bar
master
  effect echo
loop l
  track t
    note c4 for 4
scene s
  a.volume 40
pad 1
  latch
  starts t
pad 2
  scene s
pad 3
  turns echo on
`);
    const labels = Object.fromEntries(touchBindings(store).map(b => [b.name, b.label]));
    expect(labels['pad 1']).toBe('starts t');
    expect(labels['pad 2']).toBe('scene s');
    expect(labels['pad 3']).toMatch(/^turns echo/);
  });
});
