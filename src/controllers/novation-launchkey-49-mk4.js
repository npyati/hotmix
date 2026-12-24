/**
 * Novation Launchkey 49 MK4, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launchkey 49 MK4 User Guide v3,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launchkey_mk4_49_user_guide_v3_en.pdf
 *   Hardware overview: "Pitch and Modulation wheels"; drum pad terminology: "The pads are
 *        numbered left to right: the top row 1 to 8 and the bottom row 9 to
 *        16".
 *   Playing the keyboard: "When you power on your Launchkey 49 its keyboard
 *        defaults to the note range C1 - C5 where C3 is middle C" (notes
 *        36 to 84).
 *   Drum Pad mode: "Drum mode is the default selected mode"; "the notes are
 *        arranged from C1 to D♯2 (bottom left to top right) and on MIDI
 *        channel 10" (notes 36 to 51: the bottom row 36-43, the top row
 *        44-51).
 *   Using the DAW: the USB port is "Launchkey 49 MIDI".
 *   Weight and Dimensions: width 730 mm, depth 264 mm.
 * And Novation's Launchkey MK4 Components Guide,
 * https://support.novationmusic.com/hc/en-gb/articles/20229018847506
 *   Pedal: "default is CC 64"; Mod Wheel/Strip: "default is CC 1".
 *
 * The pads send channel 10, notes 36-51, so they are pad 1 to pad 16 in
 * the document in note order (the bottom row first), not in the order the
 * guide numbers them; the label shows the guide's number.
 *
 * Left out: the eight encoders, nine faders and fader buttons, because the guide doesn't list what the factory
 * Custom 1 modes send ("You can set up the messages each control sends in
 * Novation Components"). Move one with the drawing open and HOT MIX learns
 * its cc.
 *
 * Layout measured from Sweetwater's top-down product photo (item LaunchK4-49,
 * read 2026-12-24), scaled to the maker's width.
 */
const PAD = 22;
const STEP = 25.2;
const LEFT = 397;

// Guide numbering: top row 1-8, bottom row 9-16. Notes run bottom left to top right.
const pads = Array.from({ length: 16 }, (_, i) => {
  const top = i < 8;
  const column = i % 8;
  return {
    id: `pad-${i + 1}`,
    kind: 'pad',
    label: String(i + 1),
    note: (top ? 44 : 36) + column,
    channel: 10,
    x: LEFT + column * STEP,
    y: top ? 52 : 77,
    w: PAD,
    h: PAD,
  };
});

export default {
  id: 'novation-launchkey-49-mk4',
  name: 'Launchkey 49 MK4',
  maker: 'Novation',
  match: ['launchkey 49 midi', 'launchkey 49 mk4', 'launchkey mk4 49'],
  width: 730,
  height: 264,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 19, y: 12, w: 16, h: 61 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 52, y: 12, w: 16, h: 61 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 8, y: 84, w: 40, h: 10 },
    ...pads,
    // 49 keys, C1 - C5 at power-on
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 27, y: 111, w: 680, h: 150 },
  ],
};
