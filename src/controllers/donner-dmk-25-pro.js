/**
 * Donner DMK-25 Pro, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Donner's DMK-25 PRO user manual (the maker's own booklet, read on
 * ManualsLib), https://www.manualslib.es/manual/974917/Donner-Dmk-25-Pro.html
 *   Page 14 of the scan, the table of "default parameters for each module":
 *     PITCH: pitch bend, channel 1.  MODULATION: cc 1, channel 1.
 *     Pads 1-8, channel 10: bank A notes 36-43, B 44-51, C 52-59.
 *     BUTTONS: cc 15-20, channel 1.
 *     K1-K4, channel 1: bank A cc 30-33, B 34-37, C 38-41.
 *     S1-S4: cc 7 (Volume) in every bank, on channels 1-12: bank A 1-4,
 *       B 5-8, C 9-12.
 *     PEDAL: cc 64, channel 1.  Keyboard: channel 1.
 *   Specifications: 337 × 183 × 26 mm.
 *
 * The table gives the six transport buttons one range, "15-20", not a
 * number each; they are drawn in the order printed on the panel (loop,
 * rewind, forward, stop, play, record), which is also the order the manual
 * lists them in. If one is off, click it and press the button.
 *
 * The pads, knobs and sliders each have a bank button of their own on the
 * device. A drawing has one bank switch, so here it turns all three.
 *
 * The keys: the manual doesn't give the note of the lowest key at the
 * default octave. They are drawn as C3 to C5 (48-72), the usual 25-key
 * default; if yours plays an octave off, use the octave buttons.
 *
 * The manual doesn't give the port name; the model's name is used.
 *
 * Layout measured from the manual's front panel (page 3), scaled to the
 * maker's size, and checked against Donner's product photos,
 * https://donnermusic.com/products/dmk25 (read 2026-12-29).
 */
const BANKS = ['a', 'b', 'c'];
const four = [0, 1, 2, 3];

const pads = BANKS.flatMap((bank, b) => Array.from({ length: 8 }, (_, i) => ({
  id: `pad-${b * 8 + i + 1}`,
  kind: 'pad',
  label: String(i + 1),
  note: 36 + b * 8 + i,
  pad: b * 8 + i + 1,
  channel: 10,
  bank,
  x: 72.4 + (i % 4) * 30.2,
  y: i < 4 ? 39.8 : 9,                   // pads 1-4 are the lower row
  w: 26.2,
  h: 26.9,
})));

const knobs = BANKS.flatMap((bank, b) => four.map(i => ({
  id: `knob-${b * 4 + i + 1}`,
  kind: 'knob',
  label: `k${i + 1}`,
  cc: 30 + b * 4 + i,
  channel: 1,
  bank,
  x: 239.6 + i * 22.2,
  y: 9.5,
  w: 11,
  h: 11,
})));

const sliders = BANKS.flatMap((bank, b) => four.map(i => ({
  id: `slider-${b * 4 + i + 1}`,
  kind: 'fader',
  label: `s${i + 1}`,
  cc: 7,
  channel: b * 4 + i + 1,
  bank,
  x: 239.6 + i * 22.2,
  y: 30.7,
  w: 11,
  h: 51.3,
})));

const transport = ['loop', 'rewind', 'forward', 'stop', 'play', 'record'].map((id, i) => ({
  id,
  kind: 'button',
  label: ['loop', 'rew', 'fwd', 'stop', 'play', 'rec'][i],
  cc: 15 + i,
  channel: 1,
  x: 72.4 + i * 20.1,
  y: 73.4,
  w: 16,
  h: 8.6,
}));

export default {
  id: 'donner-dmk-25-pro',
  name: 'DMK-25 Pro',
  maker: 'Donner',
  match: ['dmk-25 pro', 'dmk25 pro', 'dmk 25 pro', 'dmk-25pro', 'dmk25pro'],
  width: 337,
  height: 183,
  banks: [{ id: 'a', label: 'bank A' }, { id: 'b', label: 'bank B' }, { id: 'c', label: 'bank C' }],
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, channel: 1, x: 24.3, y: 20.6, w: 16, h: 62 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, channel: 1, x: 45.2, y: 20.6, w: 16, h: 62 },
    ...pads,
    ...transport,
    ...knobs,
    ...sliders,
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, channel: 1, x: 20, y: 88, w: 40, h: 8 },
    { id: 'keys', kind: 'keys', from: 48, to: 72, channel: 1, x: 19.5, y: 99.4, w: 297, h: 82.5 },
  ],
};
