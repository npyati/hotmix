/**
 * MIDI inputs can be turned off one by one, remembered by device name in
 * this browser, for when several are plugged in. Off means its messages
 * are ignored; it still shows in the list so it can be turned back on.
 *
 * Also kept here: pads learned for a device that isn't drawn (see
 * src/midi-pads.js), by device name.
 */
import { getPref, setPref } from './prefs.js';

// Kept in the preferences (src/prefs.js); `storage` stands in for them in tests
const OFF_KEY = 'midiOff';
const PADS_KEY = 'midiPads';

function read(key, fallback, storage) {
  return getPref(key, ...(storage ? [storage] : [])) ?? fallback;
}
function write(key, value, storage) {
  setPref(key, value, ...(storage ? [storage] : []));
}

/** Names of the inputs turned off */
export function inputsOff(storage) {
  const list = read(OFF_KEY, [], storage);
  return new Set(Array.isArray(list) ? list : []);
}

export function isInputOn(name, storage) {
  return !inputsOff(storage).has(name);
}

/** Turn an input on or off; returns the new set of names turned off */
export function setInputOn(name, on, storage) {
  const off = inputsOff(storage);
  if (on) off.delete(name);
  else off.add(name);
  write(OFF_KEY, [...off].sort(), storage);
  return off;
}

/** Pads learned for a device: [{ channel, note }] */
export function learnedPads(name, storage) {
  const all = read(PADS_KEY, {}, storage);
  return Array.isArray(all?.[name]) ? all[name] : [];
}

export function saveLearnedPads(name, list, storage) {
  const all = read(PADS_KEY, {}, storage) || {};
  if (list.length) all[name] = list;
  else delete all[name];
  write(PADS_KEY, all, storage);
}

// Knobs and sliders learned for a device nobody has drawn (src/midi-knobs.js)
const KNOBS_KEY = 'midiKnobs';

/** Knobs and sliders learned for a device: { knobs: [cc...], sliders: [cc...] } */
export function learnedKnobs(name, storage) {
  const all = read(KNOBS_KEY, {}, storage);
  const rec = all?.[name];
  return rec && typeof rec === 'object'
    ? { knobs: Array.isArray(rec.knobs) ? rec.knobs : [], sliders: Array.isArray(rec.sliders) ? rec.sliders : [] }
    : { knobs: [], sliders: [] };
}

export function saveLearnedKnobs(name, rec, storage) {
  const all = read(KNOBS_KEY, {}, storage) || {};
  if (rec && (rec.knobs?.length || rec.sliders?.length)) all[name] = { knobs: rec.knobs || [], sliders: rec.sliders || [] };
  else delete all[name];
  write(KNOBS_KEY, all, storage);
}
