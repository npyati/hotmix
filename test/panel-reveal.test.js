import { describe, it, expect } from 'vitest';
import { panelQuery, panelLine } from '../src/ui/panel-reveal.js';
import * as schemas from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { preferenceSections } from '../src/ui/preferences.js';
import { allPrefs, PREF_DEFAULTS } from '../src/prefs.js';

const TEXT = [
  'oscillator lead',
  '  wave sawtooth',
  '  volume 40',
  '',
  'master',
  '  tempo 100',
].join('\n');

// A small stand-in for the panel's elements: closest() and contains()
// over [data-…] selectors, which is all panelQuery reads
function el(dataset = {}, ...children) {
  const node = { dataset, parent: null, children };
  for (const c of children) c.parent = node;
  node.contains = (other) => { for (let n = other; n; n = n.parent) if (n === node) return true; return false; };
  node.closest = (selector) => {
    const wanted = selector.split(',').map(s => s.trim().match(/^\[data-([\w-]+)\]$/)[1]
      .replace(/-(\w)/g, (_, c) => c.toUpperCase()));
    for (let n = node; n; n = n.parent) if (wanted.some(k => k in n.dataset)) return n;
    return null;
  };
  return node;
}

describe('a panel click shows its line in the text', () => {
  const map = new Parser(schemas, new InstanceStore()).parse(TEXT).sourceMap;

  it('a component card header goes to the component line', () => {
    const name = el();
    el({ componentName: 'lead', componentType: 'oscillator' }, el({}, name));
    expect(panelLine(map, panelQuery(name))).toBe(1);
  });

  it('a control goes to its attribute line', () => {
    const input = el();
    el({ componentName: 'lead' }, el({ attr: 'volume' }, input));
    expect(panelLine(map, panelQuery(input))).toBe(3);
  });

  it('a control for an attribute the text leaves out goes to its card', () => {
    const input = el();
    el({ componentName: 'lead' }, el({ attr: 'detune' }, input));
    expect(panelLine(map, panelQuery(input))).toBe(1);
  });

  it('a section card goes to its section line', () => {
    const input = el();
    const master = el({ sectionName: 'master' }, el({ attr: 'tempo' }, input));
    expect(panelLine(map, panelQuery(input))).toBe(6);
    expect(panelLine(map, panelQuery(master))).toBe(5);
  });

  it('outside any card, nothing', () => {
    expect(panelQuery(el({}, ))).toBeNull();
    expect(panelLine(map, null)).toBeNull();
  });
});

describe('the preference', () => {
  it('is off unless chosen', () => {
    expect(PREF_DEFAULTS.panelScrollsText).toBe(false);
  });

  it('shows in Preferences under document', () => {
    const doc = preferenceSections(allPrefs({ getItem: () => null, setItem() {} })).find(s => s.title === 'document');
    const row = doc.rows.find(r => r.id === 'panelScrollsText');
    expect(row.value).toBe(false);
    expect(row.options.map(o => o.label)).toEqual(['on', 'off']);
  });
});
