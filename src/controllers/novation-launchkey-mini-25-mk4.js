/**
 * Novation Launchkey Mini 25 MK4, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launchkey Mini 25 MK4 User Guide v3,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launchkey_mk4_mini_25_user_guide_v3_en.pdf
 *   Hardware overview (p. 9): "Pitch touch strip - bend the pitch ... and
 *        send pitch bend messages"; drum pad terminology (p. 11): "The pads
 *        are numbered left to right: the top row 1 to 8 and the bottom row
 *        9 to 16".
 *   Playing the keyboard (p. 15): "When you power on your Launchkey Mini 25
 *        its keyboard defaults to the note range C2 - C4 where C3 is middle
 *        C" (notes 48 to 72).
 *   Pad modes (p. 20-21): "Drum mode is the default selected mode"; "the
 *        notes are arranged from C1 to D♯2 (bottom left to top right) and on
 *        MIDI channel 10" (notes 36 to 51: the bottom row 36-43, the top row
 *        44-51). Settings (p. 48): Drums Channel default 10.
 * And Novation's Launchkey MK4 Components Guide,
 * https://support.novationmusic.com/hc/en-gb/articles/20229018847506
 *   Pedal: "default is CC 64"; Mod Wheel/Strip: "default is CC 1".
 *
 * The pads send channel 10, notes 36-51, so they are pad 1 to pad 16 in
 * the document in note order (the bottom row first), not in the order the
 * guide numbers them; the label shows the guide's number.
 *
 * Left out: the eight encoders, because the guide doesn't list the CCs the
 * factory Custom 1 mode sends. Move one with the drawing open and HOT MIX
 * learns its cc.
 *
 * Size: 338.5 × 176.8 mm (maker's spec). Parts are placed by eye from the
 * guide's hardware overview.
 */
const PAD = 19;
const STEP = 21.9;
const LEFT = 129;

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
    y: top ? 34 : 56,
    w: PAD,
    h: PAD,
  };
});

export default {
  id: 'novation-launchkey-mini-25-mk4',
  name: 'Launchkey Mini 25 MK4',
  maker: 'Novation',
  match: ['launchkey mini 25 mk4', 'launchkey mk4 mini 25', 'launchkey mini mk4 25'],
  width: 338.5,
  height: 176.8,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 21, y: 5, w: 12, h: 72 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 38, y: 5, w: 13, h: 72 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 60, y: 66, w: 40, h: 11 },
    ...pads,
    // 25 keys, C2 to C4 at power-on
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 17, y: 89, w: 303, h: 85 },
  ],
};
