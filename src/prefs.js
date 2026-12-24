/**
 * Preferences: every personal setting, in one place (Nick, Dec 23: "Store
 * in localstorage for guests, and once accounts are available stored
 * there"). They describe the person, not the instrument, so none of them
 * is ever written into the document.
 *
 * One storage key holds them all as one versioned object. Before this,
 * each module kept its own key; the first load after it moves those keys
 * in here and removes them. Moving to an account later means swapping
 * `storage` (anything with getItem/setItem) for the account's.
 */

export const PREFS_KEY = 'hotmix.prefs';
export const PREFS_VERSION = 1;

/** Every preference and its value when nothing is saved */
export const PREF_DEFAULTS = Object.freeze({
  night: null,            // 'on', 'off', or null: follow the system
  engine: null,           // 'synth', 'new' or 'classic'; null: the default
  phoneMode: 'play',      // the phone's mode: play, shape or write
  visualizer: null,       // which display the scope shows; null: the first
  editor: { fontSize: 14, lineHeight: 1.6 },
  layout: { topbar: true },
  octave: 0,              // the computer keyboard's octave shift
  autosave: true,         // keep the open document in this browser
  panelScrollsText: false, // a click in the panel scrolls the text to that line
  midiOff: [],            // MIDI inputs turned off, by device name
  midiPads: {},           // pads learned for a device with no drawing, by name
  midiKnobs: {},          // knobs and sliders learned for a device with no drawing, by name
  controllerLearned: {},  // the controller view's learned controls, by drawing
  colourSliders: 'rgb',   // the colour picker's sliders: 'rgb' (with Lt) or 'hsl'
});

const json = (raw) => JSON.parse(raw);
const word = (raw) => raw;

// The keys each setting lived under before, and how its text reads
const LEGACY = [
  ['night', 'hotmix.night', (raw) => (raw === 'on' || raw === 'off' ? raw : null)],
  ['engine', 'hotmix.engine', (raw) => (raw === 'new' ? null : raw)],
  ['phoneMode', 'hotmix.phoneMode', word],
  ['visualizer', 'hotmix.visualizer', word],
  ['editor', 'hotmix.appearance', json],
  ['layout', 'hotmix.layout', json],
  ['midiOff', 'hotmix.midi.off', json],
  ['midiPads', 'hotmix.midi.pads', json],
  ['controllerLearned', 'hotmix.controller.learned', json],
];
export const LEGACY_KEYS = LEGACY.map(([, key]) => key);

const local = () => {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
};

const clone = (value) => (value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** A saved value, or the default when it's missing or the wrong shape */
function settle(name, value) {
  const fallback = PREF_DEFAULTS[name];
  if (value === undefined) return clone(fallback);
  if (fallback === null) return value;
  if (Array.isArray(fallback)) return Array.isArray(value) ? value : [];
  if (isPlainObject(fallback)) {
    if (!isPlainObject(value)) return clone(fallback);
    // Nested settings with fixed fields (editor, layout) keep their defaults
    // for missing fields; open-ended maps (midiPads...) are taken as they are
    return Object.keys(fallback).length ? { ...fallback, ...value } : value;
  }
  return typeof value === typeof fallback ? value : fallback;
}

/** Move the old one-key-per-setting storage into one object, removing the old keys */
export function migrateLegacy(storage) {
  const values = {};
  for (const [name, key, read] of LEGACY) {
    let raw = null;
    try { raw = storage.getItem(key); } catch { /* unreadable: skip */ }
    if (raw === null || raw === undefined) continue;
    try {
      const value = read(raw);
      if (value !== null && value !== undefined) values[name] = value;
    } catch { /* damaged: the default */ }
  }
  return values;
}

function load(storage) {
  if (!storage) return {};
  let raw = null;
  try { raw = storage.getItem(PREFS_KEY); } catch { return {}; }
  if (raw !== null && raw !== undefined) {
    try {
      const saved = JSON.parse(raw);
      if (isPlainObject(saved)) {
        const { version, ...values } = saved;
        return values;
      }
    } catch { /* damaged: start again from the defaults */ }
    return {};
  }
  // First load since preferences moved here
  const values = migrateLegacy(storage);
  save(storage, values);
  for (const key of LEGACY_KEYS) {
    try { storage.removeItem?.(key); } catch { /* best effort */ }
  }
  return values;
}

function save(storage, values) {
  if (!storage) return;
  try { storage.setItem(PREFS_KEY, JSON.stringify({ version: PREFS_VERSION, ...values })); } catch { /* full or denied */ }
}

const listeners = new Set();

/** Every preference, saved or default */
export function allPrefs(storage = local()) {
  const values = load(storage);
  const out = {};
  for (const name of Object.keys(PREF_DEFAULTS)) out[name] = settle(name, values[name]);
  return out;
}

export function getPref(name, storage = local()) {
  return settle(name, load(storage)[name]);
}

/** Set one preference (undefined or null where the default is null: back to the default) */
export function setPref(name, value, storage = local()) {
  if (!(name in PREF_DEFAULTS)) throw new Error(`no preference called ${name}`);
  const values = load(storage);
  if (value === undefined) delete values[name];
  else values[name] = clone(value);
  save(storage, values);
  for (const fn of listeners) fn(name, getPref(name, storage));
}

/** Change part of a preference: updatePref('editor', e => ({ ...e, fontSize: 15 })) */
export function updatePref(name, change, storage = local()) {
  setPref(name, change(getPref(name, storage)), storage);
}

/** Be told when a preference changes: returns an unsubscribe */
export function onPrefChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
