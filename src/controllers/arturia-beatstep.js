/**
 * Arturia BeatStep, as it leaves the factory (CNTRL mode, default preset).
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's BeatStep User's Manual 1.0.1,
 * https://www.arturia.com/api/download/products/beatstep/manual/BeatStep_Manual_1_0_1_EN.pdf
 *   3.1 The Default Preset: "Everything is set to transmit on the Global
 *       MIDI Channel"; "the default value for the Global MIDI Channel is
 *       Channel 1".
 *   8 Default Settings, CNTRL mode: Encoder 1-16 send CC# 7, 74, 71, 76,
 *       77, 93, 73, 75, 114, 18, 19, 16, 17, 91, 79, 72; Pad 1-8 send
 *       Note# 44-51, Pad 9-16 send Note# 36-43.
 *   2.2.1: the big Level/Rate encoder "controls the master level by
 *       default" in CNTRL mode, without saying what it sends.
 * Size: 324 × 127 mm (Arturia's store: "324 x 127 x 16mm").
 *
 * The pads send channel 1, notes 36-51, so each names its number in the
 * document in note order (the bottom row is pad 1 to 8, the top row pad 9
 * to 16), not the order printed on it; the label shows the printed number.
 *
 * Left out: the big Level/Rate encoder (what it sends isn't listed), the
 * transport buttons (MMC, not notes or ccs) and the mode buttons.
 *
 * Layout measured from Sweetwater's top-down product photo (item BeatStep,
 * read 2026-12-25), scaled to the maker's width: two rows of eight
 * encoders above two rows of eight pads, the big encoder top left.
 */
const STEP = 32.7;
const KNOB_CCS = [7, 74, 71, 76, 77, 93, 73, 75, 114, 18, 19, 16, 17, 91, 79, 72];

const knobs = KNOB_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  x: 62 + (i % 8) * STEP,
  y: i < 8 ? 5 : 32,
  w: 17,
  h: 17,
}));

// Printed numbering: top row 1-8 (notes 44-51), bottom row 9-16 (notes 36-43)
const pads = Array.from({ length: 16 }, (_, i) => {
  const top = i < 8;
  const note = (top ? 44 : 36) + (i % 8);
  return {
    id: `pad-${i + 1}`,
    kind: 'pad',
    label: String(i + 1),
    note,
    pad: note - 35,
    x: 57 + (i % 8) * STEP,
    y: top ? 59 : 92,
    w: 24,
    h: 24,
  };
});

export default {
  id: 'arturia-beatstep',
  name: 'BeatStep',
  maker: 'Arturia',
  match: ['beatstep'],
  width: 324,
  height: 127,
  controls: [...knobs, ...pads],
};
