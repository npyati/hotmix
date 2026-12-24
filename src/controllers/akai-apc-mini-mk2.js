/**
 * Akai Professional APC mini mk2, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Akai's "APC mini mk2 Communications Protocol (v1.0)",
 * https://cdn.inmusicbrands.com/akai/attachments/APC%20mini%20mk2%20-%20Communication%20Protocol%20-%20v1.0.pdf
 *   Pad/Button Values (p. 2): the pad matrix sends notes 0x00 (bottom left)
 *       to 0x3F (top right), eight to a row; Track Buttons 1-8 send notes
 *       0x64-0x6B, Scene Launch 1-8 send 0x70-0x77, Shift 0x7A, all on
 *       channel 0 (1 as manuals number it).
 *   Clip Launch Button 0-63: "Port 0, MIDI CH 00-0F used when in Session
 *       View" (channel 1 out of the box; Drum and Note modes, reached with
 *       Shift, send on channel 10 and on the second port instead).
 *   Channel Faders / Master Fader: "These faders will each send a MIDI CC#
 *       on USB Port 0": faders 1-9 send cc 0x30-0x38 (48-56) on channel 0.
 * And Akai's APC mini mk2 User Guide (v1.x), Specifications: "240 x 210 x
 *   32 mm".
 *
 * The pads don't send the usual channel 10, notes 36-51, so each names its
 * place in the document: pad 1 is the bottom-left pad, pad 64 the top
 * right, in the order of their notes.
 *
 * Layout measured from Sweetwater's top-down product photo (item APCmini2,
 * read 2026-12-24), scaled to the maker's width: the 8 × 8 grid, the scene
 * buttons in a column to its right, the track buttons in a row under it with
 * Shift at the end, and nine faders along the front.
 */
const CH = 1;

const pads = [];
for (let row = 0; row < 8; row++) {          // row 0 is the top row
  for (let col = 0; col < 8; col++) {
    const note = (7 - row) * 8 + col;
    pads.push({
      id: `pad-${note + 1}`,
      kind: 'pad',
      label: String(note + 1),
      note,
      pad: note + 1,
      channel: CH,
      x: 6.6 + col * 25.4,
      y: 22 + row * 14.3,
      w: 22.5,
      h: 11.2,
    });
  }
}

const scenes = Array.from({ length: 8 }, (_, i) => ({
  id: `scene-${i + 1}`,
  kind: 'button',
  label: `s${i + 1}`,
  note: 0x70 + i,
  channel: CH,
  x: 216.5,
  y: 23.6 + i * 14.3,
  w: 8,
  h: 8,
}));

const tracks = Array.from({ length: 8 }, (_, i) => ({
  id: `track-${i + 1}`,
  kind: 'button',
  label: `t${i + 1}`,
  note: 0x64 + i,
  channel: CH,
  x: 14.9 + i * 25.3,
  y: 138.5,
  w: 7,
  h: 7,
}));

const faders = Array.from({ length: 9 }, (_, i) => ({
  id: `fader-${i + 1}`,
  kind: 'fader',
  label: i === 8 ? 'master' : String(i + 1),
  cc: 48 + i,
  channel: CH,
  x: 14.9 + i * 25.3,
  y: 153,
  w: 8,
  h: 50,
}));

export default {
  id: 'akai-apc-mini-mk2',
  name: 'APC mini mk2',
  maker: 'Akai Professional',
  match: ['apc mini mk2', 'apc mini mk 2', 'apc mini mkii'],
  width: 240,
  height: 210,
  controls: [
    ...pads,
    ...scenes,
    ...tracks,
    { id: 'shift', kind: 'button', label: 'shift', note: 0x7a, channel: CH, x: 217.5, y: 138.5, w: 7, h: 7 },
    ...faders,
  ],
};
