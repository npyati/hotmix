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
 * centre octave, C3 to C5 (48-72), as on the MiniLab mkII. A photo can't
 * show note numbers, so this stays a convention.
 *
 * Size: 356 × 219 mm (maker's spec). Layout measured from Sweetwater's
 * top-down product photo (item MiniLabMk3, read 2026-12-24), scaled to the
 * maker's width: two transport-button pairs top left with the two touch
 * strips under them, the screen and main encoder, knobs in two rows of four,
 * four faders at the right, eight pads in one row, keys across the front.
 */
const KNOB_CCS = [74, 71, 76, 77, 93, 18, 19, 16];
const FADER_CCS = [82, 83, 85, 17];

const knobs = KNOB_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  x: 116 + (i % 4) * 33,
  y: i < 4 ? 16 : 49,
  w: 15,
  h: 15,
}));

const faders = FADER_CCS.map((cc, i) => ({
  id: `fader-${i + 1}`,
  kind: 'fader',
  label: String(i + 1),
  cc,
  x: 250 + i * 22,
  y: 20,
  w: 8,
  h: 40,
}));

// Eight pads in a row, two banks: A sends notes 36-43, B 44-51, on channel 10
const pads = Array.from({ length: 16 }, (_, i) => ({
  id: `pad-${i + 1}`,
  kind: 'pad',
  label: String((i % 8) + 1),
  note: 36 + i,
  channel: 10,
  bank: i < 8 ? 'a' : 'b',
  x: 80 + (i % 8) * 32.5,
  y: 79,
  w: 25,
  h: 25,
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
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 25, y: 50, w: 17, h: 53 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 48, y: 50, w: 17, h: 53 },
    ...knobs,
    ...faders,
    ...pads,
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 19, y: 121, w: 317, h: 94 },
  ],
};
