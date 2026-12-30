/**
 * Donner STARRYPAD, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Donner's STARRYPAD user manual (the maker's own booklet, read on
 * ManualsLib), https://www.manualslib.es/manual/972398/Donner-Starrypad.html
 *   "PAD BANK" (page 59 of the scan), "Default CN" 10 for all 48 pads:
 *     Bank A, Pad 1-16: notes 36-51.  Bank B, Pad 17-32: notes 52-67.
 *     Bank C, Pad 33-48: notes 68-83.
 *   Page 5: STARRYPAD "will show as an input device" under that name.
 *   Page 12, specifications: 215 × 150 × 32.4 mm.
 *
 * Pads 17-48 fall outside the usual notes 36-51, so they name their place in
 * the document: pad 17 to pad 48, as Donner numbers them.
 *
 * Left out, because the manual gives no default numbers in words: the two
 * knobs (K1-K6 over three banks), the two faders (F1-F6), the A and B
 * buttons and the two transport buttons. Its small pictures of the editor
 * show numbers in those boxes, but nothing says they are the factory ones.
 * Click one and move it, and HOT MIX learns the number.
 *
 * Layout measured from the manual's top view (page 5), scaled to the
 * maker's size: pads in a 4 × 4 square with pad 1 at the bottom left. Checked
 * against the product photo in Performer magazine's review,
 * https://performermag.com/wp-content/uploads/2023/06/Donner-starry-pad-1.jpg
 * (read 2026-12-29).
 */
const BANKS = ['a', 'b', 'c'];

const pads = BANKS.flatMap((bank, b) => Array.from({ length: 16 }, (_, i) => ({
  id: `pad-${b * 16 + i + 1}`,
  kind: 'pad',
  label: String(b * 16 + i + 1),
  note: 36 + b * 16 + i,
  pad: b * 16 + i + 1,
  channel: 10,
  bank,
  x: 87.8 + (i % 4) * 29.9,
  y: 111.3 - Math.floor(i / 4) * 29.9,   // pad 1 is at the bottom left
  w: 25.8,
  h: 25.8,
})));

export default {
  id: 'donner-starrypad',
  name: 'STARRYPAD',
  maker: 'Donner',
  match: ['starrypad'],
  width: 215,
  height: 150,
  banks: [
    { id: 'a', label: 'pads 1–16' },
    { id: 'b', label: 'pads 17–32' },
    { id: 'c', label: 'pads 33–48' },
  ],
  controls: pads,
};
