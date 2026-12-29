/**
 * Arturia KeyLab 61 mk3, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's KeyLab mk3 User Manual 1.0.4 (one manual for the 49
 * and 61),
 * https://www.arturia.com/api/download/products/keylab-49-mk3/manual/keylab-mk3_Manual_1_0_4_EN.pdf
 *   2.3: "The Modulation Wheel is assigned to MIDI CC# 1 by default".
 *   2.10 Pads: "The default output of the 12 pads are": pad 1-4 notes
 *       44-47, pad 5-8 notes 40-43, pad 9-12 notes 36-39, all on channel
 *       10 (so the top row is 1-4).
 *   5.4.10.4 Default Values for Encoders, in a User Program: encoders 1-9
 *       send CC 74, 71, 76, 77, 93, 18, 19, 16, 17.
 *   5.4.11.3 Default Values for Faders, in a User Program: faders 1-9 send
 *       CC 73, 75, 79, 72, 80, 81, 82, 83, 85.
 *   3.2.5: "the lowest note on your keyboard will still be C1" after an
 *       octave shift.
 * Size: 873 × 278 mm (Thomann: "873 x 278 x 74 mm").
 *
 * The encoders and faders send those numbers in a User Program; in the
 * Arturia Program, the one it starts in, they drive Analog Lab. Move one
 * with the drawing open and HOT MIX learns what it sends.
 *
 * The keys are drawn as C1 to C6 (36-96) with C3 as middle C, as on the
 * KeyLab Essential mk3. A photo can't show note numbers, so this stays a
 * convention.
 *
 * Left out: pad banks B to D (an octave higher each), the main encoder,
 * the buttons and the pedal inputs.
 *
 * Layout measured from Sweetwater's top-down product photo (shown for
 * item KeyLab61MK3Bk, read 2026-12-25), scaled to the maker's width:
 * wheels top left, 3 × 4 pads, buttons and the screen, then nine encoders
 * above nine faders on the right.
 */
const PAD = 27.6;
const PAD_STEP = 33.7;
// Rows top to bottom, as printed: pads 1-4, 5-8, 9-12
const PAD_NOTES = [[44, 45, 46, 47], [40, 41, 42, 43], [36, 37, 38, 39]];
const PAD_ROWS_Y = [14.5, 48, 81.6];

const pads = PAD_NOTES.flatMap((row, r) => row.map((note, c) => ({
  id: `pad-${r * 4 + c + 1}`,
  kind: 'pad',
  label: String(r * 4 + c + 1),
  note,
  channel: 10,
  x: 145.5 + c * PAD_STEP,
  y: PAD_ROWS_Y[r],
  w: PAD,
  h: PAD,
})));

const STEP = 30;
const ENCODER_CCS = [74, 71, 76, 77, 93, 18, 19, 16, 17];
const FADER_CCS = [73, 75, 79, 72, 80, 81, 82, 83, 85];

const knobs = ENCODER_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  x: 583.5 + i * STEP,
  y: 20,
  w: 16,
  h: 16,
}));

const faders = FADER_CCS.map((cc, i) => ({
  id: `fader-${i + 1}`,
  kind: 'fader',
  label: String(i + 1),
  cc,
  x: 588.5 + i * STEP,
  y: 51,
  w: 6,
  h: 55,
}));

export default {
  id: 'arturia-keylab-61-mk3',
  name: 'KeyLab 61 mk3',
  maker: 'Arturia',
  match: ['keylab 61 mk3', 'keylab mk3 61', 'keylab 61 mkiii'],
  width: 873,
  height: 278,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 41, y: 58, w: 13, h: 53 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 67, y: 58, w: 13, h: 53 },
    ...pads,
    ...knobs,
    ...faders,
    { id: 'keys', kind: 'keys', from: 36, to: 96, x: 20, y: 140, w: 831, h: 137 },
  ],
};
