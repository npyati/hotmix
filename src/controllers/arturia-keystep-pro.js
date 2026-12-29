/**
 * Arturia KeyStep Pro, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's KeyStep Pro User Manual 2.5.2,
 * https://www.arturia.com/api/download/products/keystep-pro/manual/keystep-pro_Manual_2_5_2_EN.pdf
 *   8 Control Mode: "When the KeyStep Pro is in Control mode and you turn
 *       one of the five main encoders, a CC# message will be transmitted.
 *       The default CC# messages that will be transmitted are: Pitch 74,
 *       Gate 75, Velocity 76, Time Shift 77, Randomness 78."
 *   4.2.11.1 Pitchbend / Mod Touch Strips: the Mod strip "transmits the
 *       standard MIDI CC# modulation value" (cc 1).
 *   4.2.11.2: the Octave buttons transpose "two octaves up and three
 *       octaves down".
 * Size: 589 × 209 mm (Arturia's product page: "589 x 55 x 209 mm").
 *
 * The encoders send their ccs only in Control mode (press Control); in the
 * sequencer modes they edit steps.
 *
 * The keys: the manual doesn't give the lowest note untransposed. They
 * are drawn as on the KeyStep 37, C2 = 48 to 84, whose manual puts middle
 * C at C3; if yours plays an octave off, use the octave buttons.
 *
 * Left out: the track, transport and step buttons, the tempo and swing
 * knobs (they work the sequencer itself).
 *
 * Layout measured from Sweetwater's top-down product photo (item
 * KeystepPro, read 2026-12-25), scaled to the maker's width.
 */
const ENCODERS = [['pitch', 74], ['gate', 75], ['velocity', 76], ['time shift', 77], ['randomness', 78]];

const knobs = ENCODERS.map(([label, cc], i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label,
  cc,
  x: 334 + i * 32.5,
  y: 25,
  w: 24,
  h: 24,
}));

export default {
  id: 'arturia-keystep-pro',
  name: 'KeyStep Pro',
  maker: 'Arturia',
  match: ['keystep pro'],
  width: 589,
  height: 209,
  controls: [
    ...knobs,
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 21, y: 123, w: 16, h: 59 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 47, y: 123, w: 14, h: 59 },
    { id: 'keys', kind: 'keys', from: 48, to: 84, x: 103, y: 99, w: 485, h: 109 },
  ],
};
