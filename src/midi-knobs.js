/**
 * Controls that travel (CL-69): the document says `knob 1`, `slider 2`
 * or `wheel`, not `cc 74`, so a shared instrument works on anyone's
 * controller. Which cc each word is depends on the device:
 *
 *   1. its drawing (src/controllers/): knobs are numbered in the order the
 *      file lists them (or by a `knob: N` of their own), faders likewise as
 *      sliders, and the mod strip is the wheel; a cc learned for a drawn
 *      part counts as that part's;
 *   2. knobs and sliders learned in this browser for a device nobody has
 *      drawn, numbered in the order they were moved ("move knob 1...");
 *   3. otherwise only the wheel: cc 1, the mod wheel on every keyboard.
 *
 * `cc 74` stays valid for the raw number. Pure, so the app, the drawing
 * and the tests share it.
 */
import { PAD_MAX } from './controllers/spec.js';

/** The portable words, and the most of each the document takes */
export const PORTABLE = { knob: PAD_MAX, slider: PAD_MAX, wheel: 0 };
export const WHEEL_CC = 1;

/** Which portable word a drawn control is: { word, number } or null */
export function portableOf(control, controller) {
  // (a part of the plain drawing known only by its cc stays `cc N`)
  if (!control || control.cc === undefined || control.raw) return null;
  if (control.kind === 'strip' && (control.id === 'mod' || control.label === 'mod' || control.cc === WHEEL_CC)) {
    return { word: 'wheel', number: null };
  }
  const word = control.kind === 'knob' ? 'knob' : control.kind === 'fader' ? 'slider' : null;
  if (!word) return null;
  const own = control[word];
  if (Number.isInteger(own)) return { word, number: own };
  const same = (controller?.controls || []).filter(k => k.kind === control.kind && k.cc !== undefined && !k.raw);
  const at = same.findIndex(k => k.id === control.id);
  return at >= 0 && at < PORTABLE[word] ? { word, number: at + 1 } : null;
}

/** The section key a word is: knob 1 -> "knob_1", wheel -> "wheel" */
export const portableScope = ({ word, number }) => (number == null ? word : `${word}_${number}`);
/** Its name as a modulation source: knob1, slider2, wheel */
export const portableSource = ({ word, number }) => (number == null ? word : `${word}${number}`);
/** As written: knob 1, wheel */
export const portableName = ({ word, number }) => (number == null ? word : `${word} ${number}`);

/**
 * The portable words a cc from this device is: [{ word, number }].
 * `controller` is its drawing (with learned ccs applied) or null;
 * `learned` is { knobs: [cc...], sliders: [cc...] } for an undrawn device.
 */
export function portableFor({ controller = null, learned = null, cc, channel = null }) {
  const out = [];
  const seen = new Set();
  const add = (p) => {
    const key = portableScope(p);
    if (!seen.has(key)) { seen.add(key); out.push(p); }
  };
  if (controller) {
    for (const k of controller.controls || []) {
      if (k.cc !== cc) continue;
      if (k.channel != null && channel != null && k.channel !== channel) continue;
      const p = portableOf(k, controller);
      if (p) add(p);
    }
  } else if (learned) {
    const knob = (learned.knobs || []).indexOf(cc);
    if (knob >= 0) add({ word: 'knob', number: knob + 1 });
    const slider = (learned.sliders || []).indexOf(cc);
    if (slider >= 0) add({ word: 'slider', number: slider + 1 });
  }
  if (cc === WHEEL_CC && !out.some(p => p.word === 'wheel')) {
    // The mod wheel is cc 1 everywhere, unless the drawing gives cc 1 to something else
    const taken = controller?.controls?.some(k => k.cc === WHEEL_CC && portableOf(k, controller));
    if (!taken) add({ word: 'wheel', number: null });
  }
  return out;
}

/**
 * The cc a portable word is on this device, or null: the reverse of
 * portableFor, for the on-screen controls and the drawing.
 */
export function ccForPortable({ controller = null, learned = null, word, number }) {
  if (controller) {
    for (const k of controller.controls || []) {
      const p = portableOf(k, controller);
      if (p && p.word === word && (p.number ?? null) === (number ?? null)) return k.cc;
    }
  } else if (learned) {
    const list = word === 'knob' ? learned.knobs : word === 'slider' ? learned.sliders : null;
    if (list && number >= 1 && number <= list.length) return list[number - 1];
  }
  return word === 'wheel' ? WHEEL_CC : null;
}

/** Add a learned knob or slider's cc (no repeats, at most PAD_MAX); returns the new record */
export function learnPortable(learned = {}, word, cc) {
  const key = word === 'slider' ? 'sliders' : 'knobs';
  const list = learned?.[key] || [];
  const other = (learned?.[key === 'knobs' ? 'sliders' : 'knobs']) || [];
  if (list.includes(cc) || other.includes(cc) || list.length >= PAD_MAX || cc === 64 || cc === 120 || cc === 123) return learned;
  return { knobs: learned?.knobs || [], sliders: learned?.sliders || [], [key]: [...list, cc] };
}
