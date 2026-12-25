/**
 * Preferences (src/prefs.js): one storage key, a versioned shape, the old
 * keys moved in on first load; and what the Preferences dialog shows.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  PREFS_KEY, PREFS_VERSION, PREF_DEFAULTS, LEGACY_KEYS, allPrefs, getPref, setPref, updatePref, onPrefChange,
} from '../src/prefs.js';
import { preferenceSections } from '../src/ui/preferences.js';

function memory(entries = {}) {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k),
  };
}

describe('preferences', () => {
  it('are the defaults when nothing is saved', () => {
    const storage = memory();
    expect(allPrefs(storage)).toEqual(PREF_DEFAULTS);
    expect(getPref('autosave', storage)).toBe(true);
    expect(getPref('octave', storage)).toBe(0);
  });

  it('live under one key, with a version', () => {
    const storage = memory();
    setPref('night', 'on', storage);
    setPref('octave', 2, storage);
    const saved = JSON.parse(storage.getItem(PREFS_KEY));
    expect(saved).toMatchObject({ version: PREFS_VERSION, night: 'on', octave: 2 });
    expect([...storage.data.keys()]).toEqual([PREFS_KEY]);
    expect(getPref('night', storage)).toBe('on');
  });

  it('move the old keys in on first load, and remove them', () => {
    const storage = memory({
      'hotmix.night': 'off',
      'hotmix.engine': 'classic',
      'hotmix.phoneMode': 'shape',
      'hotmix.visualizer': 'trace',
      'hotmix.appearance': JSON.stringify({ fontSize: 16, lineHeight: 1.8 }),
      'hotmix.layout': JSON.stringify({ topbar: false, sheet: 'ruled' }),
      'hotmix.midi.off': JSON.stringify(['EP-133']),
      'hotmix.midi.pads': JSON.stringify({ 'Pads 8': [{ channel: 1, note: 40 }] }),
      'hotmix.controller.learned': JSON.stringify({ minilab: { k1: 74 } }),
      'hotmix.doc': '{"text":"master"}', // the document is not a preference
    });
    const prefs = allPrefs(storage);
    expect(prefs).toMatchObject({
      night: 'off', phoneMode: 'shape', visualizer: 'trace',
      editor: { fontSize: 16, lineHeight: 1.8 }, layout: { topbar: false, sheet: 'ruled' },
      midiOff: ['EP-133'], midiPads: { 'Pads 8': [{ channel: 1, note: 40 }] },
      controllerLearned: { minilab: { k1: 74 } },
    });
    for (const key of LEGACY_KEYS) expect(storage.getItem(key)).toBe(null);
    expect(storage.getItem('hotmix.doc')).not.toBe(null);
    // and only once: a later old key is not read
    storage.setItem('hotmix.night', 'on');
    expect(getPref('night', storage)).toBe('off');
  });

  it("drop old values that don't mean anything now", () => {
    const storage = memory({ 'hotmix.engine': 'new', 'hotmix.night': 'maybe', 'hotmix.layout': '{broken' });
    expect(allPrefs(storage)).not.toHaveProperty('engine');
    expect(getPref('night', storage)).toBe(null);
    expect(getPref('layout', storage)).toEqual(PREF_DEFAULTS.layout);
  });

  it('survive damaged storage and wrong shapes', () => {
    expect(allPrefs(memory({ [PREFS_KEY]: '{nope' }))).toEqual(PREF_DEFAULTS);
    const storage = memory({ [PREFS_KEY]: JSON.stringify({ version: 1, midiOff: 'x', octave: 'high', editor: { fontSize: 18 } }) });
    expect(getPref('midiOff', storage)).toEqual([]);
    expect(getPref('octave', storage)).toBe(0);
    expect(getPref('editor', storage)).toEqual({ fontSize: 18, lineHeight: 1.6 });
    expect(allPrefs(null)).toEqual(PREF_DEFAULTS);
  });

  it('tell listeners, and change in part', () => {
    const storage = memory();
    const heard = [];
    const off = onPrefChange((name, value) => heard.push([name, value]));
    updatePref('editor', e => ({ ...e, fontSize: 20 }), storage);
    off();
    setPref('octave', 1, storage);
    expect(heard).toEqual([['editor', { fontSize: 20, lineHeight: 1.6 }]]);
    expect(() => setPref('theme', 'riso', storage)).toThrow();
  });

  it('are read before first paint from the same key', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain(`localStorage.getItem('${PREFS_KEY}')`);
    expect(html).toContain('data-action="prefs"');
  });
});

describe('the Preferences dialog', () => {
  const ids = (sections) => sections.flatMap(s => s.rows.map(r => r.id));

  it('shows every setting', () => {
    const sections = preferenceSections(PREF_DEFAULTS);
    expect(ids(sections)).toEqual(expect.arrayContaining(['night', 'octave', 'autosave', 'fontSize', 'lineHeight', 'topbar']));
    expect(ids(sections)).not.toContain('engine'); // not a preference (Dec 24)
    const night = sections[0].rows.find(r => r.id === 'night');
    expect(night.options.find(o => o.value === night.value).label).toBe('system');
  });

  it('lists MIDI inputs connected or turned off, and what was learned', () => {
    const prefs = { ...PREF_DEFAULTS, midiOff: ['Old Keys'], midiPads: { 'Pads 8': [{ channel: 1, note: 40 }, { channel: 1, note: 41 }] }, controllerLearned: { minilab: { a: 1 } } };
    const midi = preferenceSections(prefs, { devices: ['EP-133'] }).find(s => s.title === 'MIDI').rows;
    expect(midi.map(r => [r.id, r.label, r.value ?? r.text])).toEqual([
      ['midi:EP-133', 'EP-133', true],
      ['midi:Old Keys', 'Old Keys (not connected)', false],
      ['pads:Pads 8', 'Pads 8 pads', '2 learned'],
      ['learned:minilab', 'minilab controls', '1 learned'],
    ]);
  });
});
