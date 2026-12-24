/**
 * Arturia KeyLab Essential 49 mk3, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's KeyLab Essential mk3 user manual, v1.1.6 (one manual for
 * the 49, 61 and 88),
 * https://www.arturia.com/api/download/products/keylab-essential-49-mk3/manual/keylab-essential-mk3_Manual_1_1_6_EN.pdf
 *   4.1 Wheels: "The modulation wheel by default sends MIDI CC 1"; to its
 *       left "is the pitch-bend wheel".
 *   4.5 Pads: "In their default state, they send MIDI notes on channel 10";
 *       "Bank 1 plays MIDI notes 36 (C1) to 43 (G1). Bank 2 plays 44 (G#1) to
 *       51 (D#2)", pads 1-8: bank A 40 41 42 43 36 37 38 39, bank B
 *       48 49 50 51 44 45 46 47 (the table prints pad 2 of bank B as
 *       "48 (C#2)"; C#2 is 49, as the 44-51 range says).
 *       So pads 1-4 are the top row and 5-8 the bottom row.
 *   MIDI settings (p. 15): the USB port is "KL Essential 49 mk3 MIDI".
 *
 * Left out: the nine knobs and nine faders. The manual gives no numbers for
 * them (in ARTURIA mode they drive Analog Lab's macros; User programs are set
 * in MIDI Control Center): move one and HOT MIX learns its cc. Also left out:
 * the pedal input, the main encoder and the buttons.
 *
 * The manual doesn't give the keys' note numbers; they are drawn at the
 * centre octave, C2 to C6 (36-84). A photo can't show note numbers, so
 * this stays a convention.
 *
 * Size: 790 × 240 mm (maker's spec, 49-key model). Layout measured from
 * Sweetwater's top-down product photo (item KeyLabEss3-49, read
 * 2026-12-24), scaled to the maker's width: the two wheels sit at the front
 * left beside the keys, not above them; the 2 × 4 pads are top left, the
 * screen and encoder in the middle, knobs and faders top right.
 */
// Top row first, as printed
const ROWS = [[1, 2, 3, 4], [5, 6, 7, 8]];
const NOTES = {
  a: [40, 41, 42, 43, 36, 37, 38, 39],
  b: [48, 49, 50, 51, 44, 45, 46, 47],
};

const pads = Object.entries(NOTES).flatMap(([bank, notes]) => ROWS.flatMap((row, r) => row.map((n, c) => ({
  id: `pad-${n}-${bank}`,
  kind: 'pad',
  label: String(n),
  note: notes[n - 1],
  channel: 10,
  bank,
  x: 102 + c * 33,
  y: 18 + r * 33,
  w: 28,
  h: 28,
}))));

export default {
  id: 'arturia-keylab-essential-49-mk3',
  name: 'KeyLab Essential 49 mk3',
  maker: 'Arturia',
  match: ['kl essential 49 mk3', 'keylab essential 49 mk3'],
  width: 790,
  height: 240,
  banks: [
    { id: 'a', label: 'bank A: notes 36–43' },
    { id: 'b', label: 'bank B: notes 44–51' },
  ],
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 18, y: 143, w: 17, h: 58 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 45, y: 143, w: 17, h: 58 },
    ...pads,
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 83, y: 101, w: 688, h: 136 },
  ],
};
