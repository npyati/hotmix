/**
 * Arturia MiniLab 3, as it leaves the factory (ARTURIA mode).
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's MiniLab 3 & MiniLab 37 user manual, v1.0.5,
 * https://www.arturia.com/api/download/products/minilab-3/manual/minilab-3_37_Manual_1_0_5_EN.pdf
 *   4.3 Touch Strips: "The modulation strip sends MIDI CC 1 ... by default";
 *       the pitch-bend strip "acts like a spring-loaded pitch wheel".
 *   4.4 Pads: "In their default state, they send MIDI notes on channel 10";
 *       bank A pads 1-8 send 36-43, bank B 44-51 (Shift + pad 2 switches).
 *   5.4 Knobs and Faders, in ARTURIA mode: knobs 1-4 "74", "71", "76", "77";
 *       knobs 5-8 "93", "18", "19", "16"; faders 1-4 "82", "83", "85", "17".
 *   5.2: the USB port is "MiniLab3 MIDI" (MiniLab 37's is "MiniLab37 MIDI").
 *
 * Left out: the main encoder and the buttons (they drive Arturia software
 * and the DAW, not plain messages the manual lists), and the pedal input
 * (the manual doesn't give its message). In DAW mode or a User Program the
 * knobs and faders send other numbers: move one and HOT MIX learns it.
 *
 * The manual doesn't give the keys' note numbers; they are drawn at the
 * centre octave, C3 to C5 (48-72), as on the MiniLab mkII.
 *
 * Size: 356 × 219 mm (maker's spec). Parts are placed by eye.
 */
const KNOB_CCS = [74, 71, 76, 77, 93, 18, 19, 16];
const FADER_CCS = [82, 83, 85, 17];

const knobs = KNOB_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  x: 128 + (i % 4) * 26,
  y: i < 4 ? 12 : 38,
  w: 18,
  h: 18,
}));

const faders = FADER_CCS.map((cc, i) => ({
  id: `fader-${i + 1}`,
  kind: 'fader',
  label: String(i + 1),
  cc,
  x: 248 + i * 25,
  y: 12,
  w: 10,
  h: 52,
}));

// Eight pads in a row, two banks: A sends notes 36-43, B 44-51, on channel 10
const pads = Array.from({ length: 16 }, (_, i) => ({
  id: `pad-${i + 1}`,
  kind: 'pad',
  label: String((i % 8) + 1),
  note: 36 + i,
  channel: 10,
  bank: i < 8 ? 'a' : 'b',
  x: 102 + (i % 8) * 31,
  y: 72,
  w: 26,
  h: 26,
}));

export default {
  id: 'arturia-minilab-3',
  name: 'MiniLab 3',
  maker: 'Arturia',
  match: ['minilab3', 'minilab 3'],
  width: 356,
  height: 219,
  banks: [
    { id: 'a', label: 'bank A: notes 36–43' },
    { id: 'b', label: 'bank B: notes 44–51' },
  ],
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 14, y: 12, w: 12, h: 70 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 34, y: 12, w: 12, h: 70 },
    ...knobs,
    ...faders,
    ...pads,
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 10, y: 110, w: 336, h: 100 },
  ],
};
