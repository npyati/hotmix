/**
 * Novation Launchkey 88 MK4, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launchkey 88 MK4 User Guide v5,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launchkey_mk4_88_user_guide_v5_en.pdf
 *   Hardware overview: "Pitch and Modulation wheels"; "The pads are
 *        numbered left to right: the top row 1 to 8 and the bottom row 9
 *        to 16".
 *   Changing Octave: "When you power on your Launchkey 88 its keyboard
 *        defaults to the note range A1 – C7 where C3 is middle C". With C3
 *        as 60, C7 is 108, and 88 keys up to it start at note 21; the guide's
 *        "A1" reads as A-1 in its own octave numbering. Drawn 21 to 108.
 *   Drum Pad mode: "the notes are arranged from C1 to D♯2 (bottom left to
 *        top right) and on MIDI channel 10" (notes 36 to 51).
 *   Specifications: width 1274 mm, depth 264 mm.
 * And Novation's Launchkey MK4 Components Guide,
 * https://support.novationmusic.com/hc/en-gb/articles/20229018847506
 *   Pedal: "default is CC 64"; Mod Wheel/Strip: "default is CC 1".
 *
 * The pads send channel 10, notes 36-51, so they are pad 1 to pad 16 in
 * the document in note order (the bottom row first); the label shows the
 * guide's number.
 *
 * Left out: the eight encoders, nine faders and fader buttons, as on the
 * other MK4 sizes: the guide doesn't list what the factory Custom modes
 * send. Move one with the drawing open and HOT MIX learns its cc.
 *
 * Layout measured from Sweetwater's top-down product photo (item
 * LaunchK4-88, read 2026-12-25), scaled to the maker's width: wheels and
 * faders left of centre, the screen, then the pads under the encoders.
 */
const PAD = 20;
const STEP = 28;
const LEFT = 667;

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
    y: top ? 54 : 77,
    w: PAD,
    h: PAD,
  };
});

export default {
  id: 'novation-launchkey-88-mk4',
  name: 'Launchkey 88 MK4',
  maker: 'Novation',
  match: ['launchkey 88 midi', 'launchkey 88 mk4', 'launchkey mk4 88'],
  width: 1274,
  height: 264,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 281, y: 14, w: 15, h: 64 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 313, y: 14, w: 16, h: 64 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 8, y: 86, w: 40, h: 10 },
    ...pads,
    // 88 keys, A-1 to C7 at power-on
    { id: 'keys', kind: 'keys', from: 21, to: 108, x: 23, y: 106, w: 1228, h: 148 },
  ],
};
