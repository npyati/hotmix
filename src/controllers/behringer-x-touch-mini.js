/**
 * Behringer X-TOUCH MINI, as it leaves the factory, in standard mode (not
 * MC mode).
 * The format is described in src/controllers/README.md.
 *
 * Source: Behringer's X-TOUCH MINI Quick Start Guide, "X-TOUCH MINI MIDI
 * MAP" (page 16), https://www.adorama.com/col/productManuals/BEXTOUCHMINK.pdf
 *   PRESET A (MIDI Channel = 11): encoders turn "CC1" to "CC8", push
 *        "C-2" to "G-2" (notes 0-7); upper buttons "G#-2" to "D#-1"
 *        (notes 8-15); lower buttons "E-1" to "B-1" (notes 16-23);
 *        fader "CC9".
 *   PRESET B (MIDI Channel = 11): encoders "CC11" to "CC18", push "C0" to
 *        "G0" (notes 24-31); upper buttons "G#0" to "D#1" (32-39); lower
 *        buttons "E1" to "B1" (40-47); fader "CC10".
 *   Step 2, Controls: "Layer A and B buttons ... allow selection between
 *        preset A or preset B in standard mode".
 * The map's note names put C-2 at note 0 (the three rows run on without a
 * gap from C-2), so G#-2 is note 8 and C0 is note 24.
 *
 * Layers A and B are the two banks. Left out: the encoder pushes (each
 * sends a note, but shares its place with the encoder's turn, which is
 * drawn), and the layer buttons, which switch the preset and send nothing
 * in the map. Everything sends on channel 11 from the factory; the X-TOUCH
 * editor can change that, so any channel is accepted.
 *
 * Size: 325 × 102 mm (maker's spec: "47.0 x 325.0 x 102.0 mm", H x W x D).
 * Parts are placed by eye from the map's drawing.
 */
const LAYERS = [
  { id: 'a', cc: 1, fader: 9, notes: 0 },
  { id: 'b', cc: 11, fader: 10, notes: 24 },
];

const KNOB = 22;
const STEP = 31.4;
const LEFT = 15.8;
const centre = (i) => LEFT + KNOB / 2 + i * STEP;

const BUTTON_W = 14;
const BUTTON_H = 9;

const controls = LAYERS.flatMap(({ id, cc, fader, notes }) => [
  ...Array.from({ length: 8 }, (_, i) => ({
    id: `knob-${id}-${i + 1}`,
    kind: 'knob',
    label: String(i + 1),
    cc: cc + i,
    bank: id,
    x: LEFT + i * STEP,
    y: 16,
    w: KNOB,
    h: KNOB,
  })),
  // Upper row of buttons, then the lower row
  ...Array.from({ length: 16 }, (_, i) => ({
    id: `button-${id}-${i + 1}`,
    kind: 'button',
    label: String(i + 1),
    note: notes + 8 + i,
    bank: id,
    x: centre(i % 8) - BUTTON_W / 2,
    y: i < 8 ? 52 : 71.5,
    w: BUTTON_W,
    h: BUTTON_H,
  })),
  { id: `fader-${id}`, kind: 'fader', label: 'fader', cc: fader, bank: id, x: 272, y: 16, w: 14, h: 75 },
]);

export default {
  id: 'behringer-x-touch-mini',
  name: 'X-TOUCH MINI',
  maker: 'Behringer',
  match: ['x-touch mini', 'x-touch-mini', 'xtouch mini', 'x touch mini', 'xtouchmini'],
  width: 325,
  height: 102,
  banks: [
    { id: 'a', label: 'layer A' },
    { id: 'b', label: 'layer B' },
  ],
  controls,
};
