/**
 * Arturia MicroLab mk3, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's MicroLab mk3 User Manual 1.0.0,
 * https://www.arturia.com/api/download/products/microlab-mk3/manual/microlab-mk3_Manual_1_0_0_EN.pdf
 *   2.3 Top Panel: "Pitch and Mod Touch Strips: These touch-sensitive
 *       strips generate pitch bend and modulation MIDI messages"
 *       (modulation is cc 1 in the MIDI standard; the manual gives no
 *       number); "a 25-key velocity-sensitive, slim-key keyboard".
 *   2.5.3 Octave Buttons: transpose up to four octaves either way; both
 *       buttons together reset it.
 * Size: 406 × 125 mm (Arturia's product page: "406 x 39 x 125 mm").
 *
 * The keys: the manual doesn't give the lowest note untransposed. They
 * are drawn as C3 to C5 (48-72), as on the MiniLab 3, whose keyboard this
 * one shares; if yours plays an octave off, use the octave buttons.
 *
 * Left out: Shift, Hold and the octave buttons (they work the keyboard
 * itself) and the pedal input (sustain, switch or expression; its default
 * isn't listed).
 *
 * Layout measured from Arturia's catalogue photo
 * (https://medias.arturia.net/images/products/microlab-mk3/catalog-image.png,
 * read 2026-12-25), the front, white unit, scaled to the maker's width:
 * buttons top left, the two strips below them, keys to the right.
 */
export default {
  id: 'arturia-microlab-mk3',
  name: 'MicroLab mk3',
  maker: 'Arturia',
  match: ['microlab mk3', 'microlab mkiii', 'microlab'],
  width: 406,
  height: 125,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 16, y: 59, w: 13, h: 55 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 40, y: 59, w: 13, h: 55 },
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 72, y: 24, w: 330, h: 99 },
  ],
};
