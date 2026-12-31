import { describe, it, expect, vi } from 'vitest';
import * as S from '../src/dsl/schemas.js';
import { Parser } from '../src/dsl/parser.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { sourceValue, isBuiltInSource } from '../src/engine/modulation.js';
import { buildPatch } from '../src/engine/synth-patch.js';
import { controlIndex } from '../src/engine/dsp/patch-format.js';
import { hints } from '../src/editor/hints.js';
import { tiltSources, tiltFromMIDI, phoneAnswer, screenAngles, tiltBetween, initTiltStrip } from '../src/tilt.js';
import { ActiveSensing } from '../src/midi-sensing.js';

function parse(...lines) {
  const store = new InstanceStore();
  const result = new Parser({ ...S }, store).parse(lines.join('\n'));
  return { store, result, text: lines.join('\n') };
}
const labels = (h) => h.groups.flatMap(g => g.items.map(i => i.label));

describe('tilt and lean in the text', () => {
  it('move any number, one of master\'s and a variable included', () => {
    const { result } = parse(
      'variable bright = 800', '  modulation lean',
      'oscillator lead', '  pitch 0', '    modulation tilt * 0.5', '  attack 100', '    modulation lean',
      'lfo slow', '  rate 1', '    modulation tilt',
      'reverb hall', '  mix 30', '    modulation lean',
      'master', '  effect hall', '  volume 60', '    modulation tilt');
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('read -1 to 1, and 0 where nothing tips', () => {
    const { store } = parse('oscillator lead');
    const at = (v) => sourceValue(store, 'tilt', null, { control: () => v });
    expect([at(-1), at(0.5), at(4), at(undefined)]).toEqual([-100, 50, 100, 0]);
    expect(sourceValue(store, 'lean', null, {})).toBe(0);
    expect(sourceValue(store, 'knob1', null, { control: () => -1 })).toBe(0);
  });

  it('reach the synth as controls of their own', () => {
    const { store } = parse('oscillator lead', '  pitch 0', '    modulation tilt');
    const built = buildPatch({ store, components: store.getAllComponentsInScope('global'), scopeKey: null, env: {}, when: 0 });
    expect(built.patch.modulators).toContainEqual({ kind: 'control', source: 'tilt' });
    expect([controlIndex('tilt'), controlIndex('lean')]).toEqual([321, 322]);
  });

  it('a document\'s own lfo called tilt is still that lfo', () => {
    const { store, result, text } = parse('oscillator lead', '  pitch 0', '    modulation tilt', 'lfo tilt', '  rate 2');
    expect(result.errors).toEqual([]);
    expect(isBuiltInSource('tilt', store)).toBe(false);
    expect(isBuiltInSource('tilt')).toBe(true);
    expect(tiltSources(text, store)).toEqual([]);
    const built = buildPatch({ store, components: store.getAllComponentsInScope('global'), scopeKey: null, env: {}, when: 0 });
    expect(built.patch.modulators[0].kind).toBe('lfo');
  });

  it('are offered where a source is', () => {
    const doc = 'oscillator lead\n  pitch 0';
    expect(labels(hints(doc, doc.length))).toEqual(expect.arrayContaining(['tilt', 'lean']));
    const own = `${doc}\n\nlfo tilt\n  rate 2`;
    expect(labels(hints(own, doc.length)).filter(l => l === 'tilt')).toHaveLength(1);
  });

  it('is known to be in use only from a modulation line', () => {
    expect(tiltSources('eq\n  tilt 4')).toEqual([]);
    expect(tiltSources('# modulation tilt')).toEqual([]);
    expect(tiltSources('a\n    modulation lean * 2')).toEqual(['lean']);
  });
});

describe('a phone\'s motion', () => {
  it('goes right, and away, up from however it was held', () => {
    for (const beta of [0, 45, 90]) { // flat, in the hand, upright
      const from = screenAngles({ beta, gamma: 0 });
      const away = tiltBetween(from, screenAngles({ beta: beta - 15, gamma: 0 }));
      expect(away.lean).toBeCloseTo(0.5);
      expect(away.tilt).toBeCloseTo(0);
    }
    const flat = screenAngles({ beta: 0, gamma: 0 });
    expect(tiltBetween(flat, screenAngles({ beta: 0, gamma: 15 })).tilt).toBeCloseTo(0.5);
    expect(tiltBetween(flat, screenAngles({ beta: 0, gamma: -80 })).tilt).toBe(-1);
  });

  it('follows the screen when it is turned', () => {
    const flat = screenAngles({ beta: 0, gamma: 0 }, 90);
    // Turned a quarter left, the phone's right edge is the screen's top
    expect(tiltBetween(flat, screenAngles({ beta: 0, gamma: 15 }, 90)).lean).toBeCloseTo(0.5);
    expect(tiltBetween(flat, screenAngles({ beta: 15, gamma: 0 }, 90)).tilt).toBeCloseTo(0.5);
  });

  it('is nothing on a computer', () => {
    expect(screenAngles({ beta: null, gamma: null })).toBe(null);
  });

  it('arrives from the app as MIDI, 64 the centre', () => {
    expect(tiltFromMIDI(16, 16, 64)).toEqual({ name: 'tilt', value: 0 });
    expect(tiltFromMIDI(16, 17, 127)).toEqual({ name: 'lean', value: 1 });
    expect(tiltFromMIDI(16, 17, 0)).toEqual({ name: 'lean', value: -1 });
    expect(tiltFromMIDI(1, 16, 64)).toBe(null);
  });

  it('is answered when it asks if it is heard, and nothing else is', () => {
    expect(phoneAnswer([0xbf, 119, 5])).toEqual([0xbf, 118, 5]);
    expect(phoneAnswer([0xb0, 119, 5])).toBe(null);
    expect(phoneAnswer([0xbf, 118, 5])).toBe(null);
  });
});

describe('the phone browser\'s tilt line', () => {
  function page({ asks = null, coarse = true } = {}) {
    const on = {};
    const win = {
      DeviceOrientationEvent: Object.assign(function () {}, asks ? { requestPermission: vi.fn(async () => asks) } : {}),
      matchMedia: () => ({ matches: coarse }),
      screen: { orientation: { angle: 0 } },
      addEventListener: (type, fn) => { on[type] = fn; },
      removeEventListener: (type) => { delete on[type]; },
    };
    const strip = { hidden: true, textContent: '', addEventListener: (_, fn) => { strip.tap = fn; } };
    const values = {};
    return { on, win, strip, values, line: initTiltStrip(strip, { win, set: (k, v) => { values[k] = v; } }) };
  }

  it('asks an iPhone only on a tap, and only while the text reads tilt', async () => {
    const { win, strip, on, line } = page({ asks: 'granted' });
    line.follow(false);
    expect(strip.hidden).toBe(true);
    line.follow(true);
    expect(strip.hidden).toBe(false);
    expect(win.DeviceOrientationEvent.requestPermission).not.toHaveBeenCalled();
    expect(on.deviceorientation).toBeUndefined();
    await strip.tap();
    expect(win.DeviceOrientationEvent.requestPermission).toHaveBeenCalledTimes(1);
    expect(on.deviceorientation).toBeTypeOf('function');
  });

  it('plays, centres on a tap, and lets go when the text no longer reads it', async () => {
    const { strip, on, values, line } = page();
    line.follow(true);
    on.deviceorientation({ beta: 40, gamma: 0 });
    on.deviceorientation({ beta: 25, gamma: 0 });
    expect(values.lean).toBeCloseTo(0.5);
    await strip.tap();
    on.deviceorientation({ beta: 25, gamma: 0 });
    expect(values.lean).toBe(0);
    on.deviceorientation({ beta: 10, gamma: 0 });
    line.follow(false);
    expect(values).toEqual({ tilt: 0, lean: 0 });
    expect(on.deviceorientation).toBeUndefined();
  });

  it('stays away on a computer, and says so when it is refused', async () => {
    const computer = page({ coarse: false });
    computer.line.follow(true);
    expect(computer.strip.hidden).toBe(true);
    const no = page({ asks: 'denied' });
    no.line.follow(true);
    await no.strip.tap();
    expect(no.strip.textContent).toContain('isn\'t allowed');
    expect(no.on.deviceorientation).toBeUndefined();
  });
});

describe('active sensing', () => {
  it('lets go of what a device held once it goes quiet, and never of one that doesn\'t sense', () => {
    vi.useFakeTimers();
    const lost = [];
    const sensing = new ActiveSensing({ onLost: (p) => lost.push(p) });
    sensing.heard('keys');
    sensing.sensed('phone');
    for (let i = 0; i < 20; i++) { vi.advanceTimersByTime(250); sensing.sensed('phone'); }
    expect(lost).toEqual([]);
    vi.advanceTimersByTime(3000);
    expect(lost).toEqual(['phone']);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});
