/**
 * Novation Launchkey Mini 37 MK4, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launchkey Mini 37 MK4 User Guide v3,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launchkey_mk4_mini_37_user_guide_v3_en.pdf
 *   Hardware overview: "Pitch touch strip - bend the pitch of the note(s) you're playing and send pitch bend"; drum pad terminology: "The pads are
 *        numbered left to right: the top row 1 to 8 and the bottom row 9 to
 *        16".
 *   Playing the keyboard: "When you power on your Launchkey Mini 37 its keyboard
 *        defaults to the note range C2 - C5 where C3 is middle C" (notes
 *        48 to 84).
 *   Drum Pad mode: "Drum mode is the default selected mode"; "the notes are
 *        arranged from C1 to D♯2 (bottom left to top right) and on MIDI
 *        channel 10" (notes 36 to 51: the bottom row 36-43, the top row
 *        44-51).
 *   Using the DAW: the USB port is "Launchkey Mini 37 MIDI".
 *   Weight and Dimensions: width 478 mm, depth 177 mm.
 * And Novation's Launchkey MK4 Components Guide,
 * https://support.novationmusic.com/hc/en-gb/articles/20229018847506
 *   Pedal: "default is CC 64"; Mod Wheel/Strip: "default is CC 1".
 *
 * The pads send channel 10, notes 36-51, so they are pad 1 to pad 16 in
 * the document in note order (the bottom row first), not in the order the
 * guide numbers them; the label shows the guide's number.
 *
 * Left out: the eight encoders, because the guide doesn't list what the factory
 * Custom 1 modes send ("You can set up the messages each control sends in
 * Novation Components"). Move one with the drawing open and HOT MIX learns
 * its cc.
 *
 * Layout measured from Sweetwater's top-down product photo (item LaunchK4-M37,
 * read 2026-12-24), scaled to the maker's width.
 */
const PAD = 19;
const STEP = 21.9;
const LEFT = 175.6;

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
    y: top ? 35 : 57,
    w: PAD,
    h: PAD,
  };
});

export default {
  id: 'novation-launchkey-mini-37-mk4',
  name: 'Launchkey Mini 37 MK4',
  maker: 'Novation',
  match: ['launchkey mini 37 midi', 'launchkey mini 37 mk4', 'launchkey mk4 mini 37', 'launchkey mini mk4 37'],
  width: 478,
  height: 177,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 23, y: 4, w: 14, h: 75 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 41, y: 4, w: 14, h: 75 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 60, y: 66, w: 40, h: 11 },
    ...pads,
    // 37 keys, C2 - C5 at power-on
    { id: 'keys', kind: 'keys', from: 48, to: 84, x: 19, y: 96, w: 441, h: 80 },
  ],
};
