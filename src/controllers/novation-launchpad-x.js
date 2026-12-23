/**
 * Novation Launchpad X, as it leaves the factory, in Custom mode 1 (its
 * static drum layout).
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launchpad X User Guide v2,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/launchpad_x_user_guide_v2_en.pdf
 *   Default Custom Modes (p. 24): "Custom 1 is a Drum layout, similar to the
 *        Note mode drum layout. What differs is that this is a static layout
 *        ... and will not respond to changing octaves."
 *   Default MIDI Mappings (p. 37): "Custom 1: 8×8 grid, Momentary Note On
 *        messages", notes 36 to 99 in four 4×4 blocks: the left half runs
 *        36-67 from the bottom row up (36 37 38 39 on the bottom row,
 *        64 65 66 67 on the top), the right half 68-99 the same way.
 * And the Launchpad X Programmer's Reference Manual,
 * https://fael-downloads-prod.focusrite.com/customer/prod/s3fs-public/downloads/Launchpad%20X%20-%20Programmers%20Reference%20Manual.pdf
 *   "Custom mode 1 (Drum Rack by factory default)"; MIDI interfaces
 *        "LPX DAW In / Out" and "LPX MIDI In / Out".
 *
 * Custom 1 is drawn because its notes are fixed: Note mode (the playing
 * layout) moves with the octave and scale settings, and Session mode
 * talks only to the DAW. Press Custom for this drawing.
 *
 * Each pad names its number in the document: pad = note - 35, so the
 * bottom-left block is pad 1 to 16 and the grid is pad 1 to 64. The guide
 * doesn't give the Custom modes' channel, so any channel is accepted.
 *
 * Left out: the top row and right column of buttons, which choose modes
 * and launch scenes rather than send notes in a Custom mode.
 *
 * Size: 241 × 241 mm (maker's spec). Parts are placed by eye.
 */
const PAD = 22;
const STEP = 25.5;
const LEFT = 10;
const TOP = 36;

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
  id: 'novation-launchpad-x',
  name: 'Launchpad X',
  maker: 'Novation',
  match: ['lpx midi', 'lpx daw', 'launchpad x'],
  width: 241,
  height: 241,
  controls: pads,
};
