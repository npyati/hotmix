/**
 * Novation Launch Control XL 3, in its Default mode (Mode 16).
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launch Control XL 3 User Guide v2.0,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launch_control_xl_3-pdf-en.pdf
 *   Mode button: "two DAW modes (DAW Control and DAW Mixer), 15 Custom
 *       Modes, and one Default mode (slot 16)".
 *   Appendix, Default Mode (16) parameters: "You can't edit Mode 16,
 *       instead it's a default set of the following CCs that send on MIDI
 *       channel 16", shown on a drawing of the unit: knob rows CC 13-20,
 *       21-28, 29-36 (top to bottom); faders CC 5-12; the two button rows
 *       CC 37-44 and 45-52.
 *   Weight and Dimensions: width 250 mm, depth 239 mm.
 *   The USB ports show as "LCXL3 1 MIDI" and "LCXL3 DAW".
 *
 * Choose Mode 16 on the unit (press Mode) for these numbers; in a DAW mode
 * or a Custom mode it sends others, which HOT MIX learns when you move a
 * control with the drawing open.
 *
 * Left out: the screen, Page, Track, Shift, Mode and the transport and
 * DAW buttons on the left.
 *
 * Layout measured from the guide's own top-down drawing of the unit
 * (appendix, p. 88), scaled to the maker's width.
 */
const STEP = 24.1;
const LEFT = 58.7; // centre of the first column
const KNOB_ROWS = [30.5, 61, 91.5];

const knobs = KNOB_ROWS.flatMap((cy, r) => Array.from({ length: 8 }, (_, c) => ({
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

const faders = Array.from({ length: 8 }, (_, c) => ({
  id: `fader-${c + 1}`,
  kind: 'fader',
  label: String(c + 1),
  cc: 5 + c,
  channel: 16,
  x: LEFT + c * STEP - 3,
  y: 115,
  w: 6,
  h: 71,
}));

const buttons = [198, 217].flatMap((y, r) => Array.from({ length: 8 }, (_, c) => ({
  id: `button-${r * 8 + c + 1}`,
  kind: 'button',
  label: String(37 + r * 8 + c),
  cc: 37 + r * 8 + c,
  channel: 16,
  x: LEFT + c * STEP - 10,
  y,
  w: 20,
  h: 10,
})));

export default {
  id: 'novation-launch-control-xl-3',
  name: 'Launch Control XL 3',
  maker: 'Novation',
  match: ['lcxl3', 'launch control xl 3'],
  width: 250,
  height: 239,
  controls: [...knobs, ...faders, ...buttons],
};
