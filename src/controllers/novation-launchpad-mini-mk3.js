/**
 * Novation Launchpad Mini [MK3], as it leaves the factory, in its Drums
 * mode (a Custom mode).
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launchpad Mini User Guide v2,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launchpad_mini_user_guide_v2-pdf-en.pdf
 *   Modes (p. 10): Session, Drum, Keys and User; "Drums, Keys and User are
 *        all Custom modes".
 *   Settings (p. 19): "Session mode where no Note or Custom data is sent
 *        to the first USB MIDI port", so Session (the mode Live puts it in)
 *        plays nothing: press Drums for this drawing.
 *   Default MIDI Mappings (p. 23): "Drums Mode (Custom): 8x8 grid,
 *        Momentary Note On messages", notes 36 to 99 in four 4×4 blocks:
 *        the left half runs 36-67 from the bottom row up (36 37 38 39 on the
 *        bottom row, 64 65 66 67 on the top), the right half 68-99 the same
 *        way (68-71 bottom, 96-99 top).
 * And the Launchpad Mini [MK3] Programmer's Reference Manual,
 * https://fael-downloads-prod.focusrite.com/customer/prod/s3fs-public/downloads/Launchpad%20Mini%20-%20Programmers%20Reference%20Manual.pdf
 *   MIDI interfaces: "LPMiniMK3 DAW In / Out" and "LPMiniMK3 MIDI In / Out".
 *
 * Each pad names its number in the document: pad = note - 35, so the
 * bottom-left block is pad 1 to 16 and the grid is pad 1 to 64. The guide
 * doesn't give the Custom modes' channel, so any channel is accepted.
 *
 * Left out: the top row and right column of buttons, which drive Session
 * and the modes rather than sending notes in a Custom mode.
 *
 * Size: 180 × 180 mm (maker's spec). Parts are placed by eye.
 */
const PAD = 16.5;
const STEP = 19;
const LEFT = 8;
const TOP = 27;

const pads = [];
for (let row = 0; row < 8; row++) {      // 0 is the top row
  const fromBottom = 7 - row;
  for (let column = 0; column < 8; column++) {
    const note = column < 4 ? 36 + fromBottom * 4 + column : 68 + fromBottom * 4 + (column - 4);
    pads.push({
      id: `pad-${note - 35}`,
      kind: 'pad',
      label: String(note),
      note,
      pad: note - 35,
      x: LEFT + column * STEP,
      y: TOP + row * STEP,
      w: PAD,
      h: PAD,
    });
  }
}

export default {
  id: 'novation-launchpad-mini-mk3',
  name: 'Launchpad Mini MK3',
  maker: 'Novation',
  match: ['lpminimk3', 'launchpad mini mk3', 'launchpad mini mk 3'],
  width: 180,
  height: 180,
  controls: pads,
};
