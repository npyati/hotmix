/**
 * Roland SP-404MKII, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Roland's SP-404MKII Reference Manual (version 5.5),
 *   "MIDI note map",
 *   https://static.roland.com/manuals/sp-404mk2_reference_v550/en-US/8012353178593931.html
 *     MIDI Mode A: each bank has a channel, bank A on channel 1 to bank J
 *     on channel 10. In every bank pads 1-4 are notes 48-51, pads 5-8
 *     44-47, pads 9-12 40-43 and pads 13-16 36-39.
 *   "MIDI implementation chart" (version 5),
 *   https://static.roland.com/manuals/sp-404mk2_reference_v550/en-US/8010996378593163.html
 *     Notes 35-51 are transmitted in mode A. Ctrl 1-3 are cc 16-18, sent on
 *     the channel of the bus whose effect they turn (bus 1-4 on channels
 *     1-4, input on 5), so the knobs here take any channel.
 *   "Main specifications",
 *   https://static.roland.com/manuals/sp-404mk2_reference_v550/en-US/8010023578592395.html
 *     "178 (W) x 276 (D) x 71 (H) mm".
 *
 * The manual lists MIDI Mode as "A, B" and doesn't say which one the unit
 * leaves the factory in. Mode A, the first, is drawn. If your pads light up
 * the wrong places, set UTILITY > SYSTEM > MIDI Mode to A: mode B sends five
 * banks on one channel, notes 12-91.
 *
 * The pads don't send channel 10 alone, so each names its place in the
 * document: bank A is pad 1-16 as printed, bank B pad 17-32, up to pad 64.
 *
 * Left out: banks E-J (the document's pads stop at 64), EXT SOURCE (note
 * 35), VOLUME and VALUE (nothing published), the effect buttons (they
 * share cc 19 and cc 83), Ctrl 4-6 (the same three knobs on a second page,
 * cc 80-82) and the DJ mode's numbers.
 *
 * Layout measured from Roland's own top-down photo
 * (https://static.roland.com/products/sp-404mk2/images/img_product_sp-404mk2_01.jpg,
 * read 2026-12-29), scaled to the maker's size: pad 1 is at the top left.
 */
const BANKS = ['a', 'b', 'c', 'd'];

const pads = BANKS.flatMap((bank, b) => Array.from({ length: 16 }, (_, i) => {
  const row = Math.floor(i / 4);         // row 0 is the top row, pads 1-4
  return {
    id: `pad-${b * 16 + i + 1}`,
    kind: 'pad',
    label: String(i + 1),
    note: 48 - row * 4 + (i % 4),
    pad: b * 16 + i + 1,
    channel: b + 1,
    bank,
    x: 21.6 + (i % 4) * 28.3,
    y: 164.7 + row * 24.5,
    w: 22,
    h: 18.4,
  };
}));

const knobs = [0, 1, 2].map(i => ({
  id: `ctrl-${i + 1}`,
  kind: 'knob',
  label: `ctrl ${i + 1}`,
  cc: 16 + i,
  x: 61 + i * 37.7,
  y: 22,
  w: 18,
  h: 18,
}));

export default {
  id: 'roland-sp-404mkii',
  name: 'SP-404MKII',
  maker: 'Roland',
  match: ['sp-404mkii', 'sp-404mk2', 'sp-404 mkii', 'sp-404 mk2'],
  width: 178,
  height: 276,
  banks: BANKS.map(id => ({ id, label: `bank ${id.toUpperCase()}` })),
  controls: [...knobs, ...pads],
};
