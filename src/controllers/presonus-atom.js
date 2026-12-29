/**
 * PreSonus ATOM, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: PreSonus's ATOM Owner's Manual (Adorama's copy,
 * https://www.adorama.com/col/productManuals/PRSATOM.pdf):
 *   "Knobs 1-4. These knobs transmit MIDI CC14-17 respectively."
 *   5.1 Pads and Banks: Bank 1 plays C1 to D#2 on pads 1-16.
 *   5.4.1: "By default, the 16 pads send their MIDI messages on MIDI
 *   Channel 10." 5.4.2: "By default, the 4 knobs send their MIDI messages
 *   on MIDI Channel 1."
 * Size: 202 × 195 mm (Thomann and MusicTech's review: 202 x 195 x 21 mm).
 *
 * C1 to D#2 is read as notes 36-51, with C1 as 36 (PreSonus counts
 * middle C as C3); the manual gives note names, not numbers. Pads are
 * numbered as printed on them: 1-4 along the bottom row, 13-16 along
 * the top. The Bank button moves the pads up sixteen notes at a time.
 *
 * The match piece "atom" would also catch an ATOM SQ, which isn't drawn.
 *
 * Left out: the buttons (they send CC 20-31, 85-90 and 102-112 but
 * light and work for Studio One first) and pad pressure.
 *
 * Layout measured from Sweetwater's top-down product photo (item ATOMpad,
 * read 2026-12-25), scaled to the maker's width and depth.
 */
// photo pixels to mm: the body runs 12-738 px across and 10-708 px down
const X = (px) => Math.round((px - 12) * (202 / 726) * 10) / 10;
const Y = (py) => Math.round((py - 10) * (195 / 698) * 10) / 10;

const COLUMNS = [200, 318, 436, 553];
const ROWS = [602, 485, 368, 250]; // bottom row first: pads 1-4

const knobs = [198, 316, 433, 551].map((px, i) => ({
  id: `knob-${i + 1}`, kind: 'knob', label: `${i + 1}`, cc: 14 + i, knob: i + 1,
  x: X(px) - 9, y: Y(120) - 9, w: 18, h: 18,
}));

const pads = ROWS.flatMap((py, row) => COLUMNS.map((px, col) => {
  const n = row * 4 + col + 1;
  return { id: `pad-${n}`, kind: 'pad', label: `${n}`, note: 35 + n, channel: 10, x: X(px) - 14, y: Y(py) - 14, w: 28, h: 28 };
}));

export default {
  id: 'presonus-atom',
  name: 'ATOM',
  maker: 'PreSonus',
  match: ['atom'],
  width: 202,
  height: 195,
  controls: [...knobs, ...pads],
};
