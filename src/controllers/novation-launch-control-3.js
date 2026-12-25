/**
 * Novation Launch Control 3, in its Default mode (Mode 8).
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launch Control 3 User Guide v1.1,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launch_control_3_user_guide_v1.1_pdf_en.pdf
 *   Mode button: Custom Modes "and one Default mode (slot eight)".
 *   Appendix, Default Mode (8) parameters: "You can't edit Mode 8, instead
 *       it's a default set of the following CCs that send on MIDI channel
 *       16", shown on a drawing of the unit: knob rows CC 13-20 and 21-28,
 *       the button row CC 37-44.
 *   Weight and Dimensions: width 250 mm, depth 122 mm.
 * The port name "LC3 1 MIDI" is by analogy with the XL 3's "LCXL3 1 MIDI";
 * the guide doesn't print it.
 *
 * Choose Mode 8 on the unit (press Mode) for these numbers; in a DAW or
 * Custom mode it sends others, which HOT MIX learns when you move a
 * control with the drawing open.
 *
 * Left out: the screen and the Page, Track, Shift, Mode and Function
 * buttons on the left.
 *
 * Layout measured from the guide's own top-down drawing of the unit
 * (appendix, p. 66), scaled to the maker's width.
 */
const STEP = 24.3;
const LEFT = 58.1; // centre of the first column

const knobs = [30, 60.8].flatMap((cy, r) => Array.from({ length: 8 }, (_, c) => ({
  id: `knob-${r * 8 + c + 1}`,
  kind: 'knob',
  label: String(13 + r * 8 + c),
  cc: 13 + r * 8 + c,
  channel: 16,
  x: LEFT + c * STEP - 7,
  y: cy - 7,
  w: 14,
  h: 14,
})));

const buttons = Array.from({ length: 8 }, (_, c) => ({
  id: `button-${c + 1}`,
  kind: 'button',
  label: String(37 + c),
  cc: 37 + c,
  channel: 16,
  x: LEFT + c * STEP - 10,
  y: 98,
  w: 20,
  h: 11,
}));

export default {
  id: 'novation-launch-control-3',
  name: 'Launch Control 3',
  maker: 'Novation',
  match: ['lc3 1 midi', 'launch control 3'],
  width: 250,
  height: 122,
  controls: [...knobs, ...buttons],
};
