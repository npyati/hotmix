/**
 * Native Instruments Kontrol S49 MK3, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Native Instruments' Kontrol S-Series MK3 Manual, "MIDI Mode",
 * https://docs.native-instruments.com/online-guides/kontrol-s-mk3-manual/en/midi-mode
 * and the same manual as a PDF, https://www.adorama.com/col/productManuals/NI29855.pdf
 *   MIDI mode is SHIFT + SETTINGS (MIDI), and comes on by itself when no
 *   Kontakt or Komplete Kontrol is running. In it, on channel 1:
 *     Knobs 1-8 send cc 14-21 on page 1 and cc 22-29 on page 2;
 *     Buttons 1-8, above the display, send cc 112-119 (toggles).
 *   The keys, wheels and touch strip send in every mode: the keys on
 *   channel 1; the Touch Strip "sends by default MIDI CC #11 (Expression)";
 *   the Pitch wheel bends the pitch.
 *   The Modulation wheel's and the SUSTAIN socket's numbers aren't given;
 *   they are drawn with the MIDI standard's, cc 1 and cc 64.
 *
 * Left out: the transport, browser and other buttons, and the 4-D encoder
 * (they drive the software or the DAW, and no numbers are published), and
 * the EXPRESSION and ASSIGN pedal sockets (numbers not given).
 *
 * The keys: the manual doesn't give the note of the lowest key at the
 * default octave. They are drawn as C2 to C6 (36-84), the usual 49-key
 * range; if yours plays an octave off, use the OCTAVE buttons.
 *
 * The port name, "KONTROL S49 MK3", is the one Native Instruments' DAW setup
 * pages use for this family.
 *
 * Size: 802 × 323 mm: the maker's product page for the Kontrol S-Series gives
 * "Width: 802.2 mm, Depth: 323 mm" for the S49 without naming the
 * generation; the outline in its MK3 photo has the same proportions.
 * Layout measured from the maker's own top-down photo
 * (https://www.native-instruments.com/cdn/shop/files/d51743bd3594-kontrol-s49-featured-image.png,
 * read 2026-12-29).
 */
const CH = 1;
const eight = Array.from({ length: 8 }, (_, i) => i);

// Knobs under the display: the Page buttons switch between two sets of eight
const knobs = ['a', 'b'].flatMap((bank, page) => eight.map(i => ({
  id: `knob-${page * 8 + i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc: 14 + page * 8 + i,
  channel: CH,
  bank,
  x: 301.1 + i * 26.2,
  y: 132.5,
  w: 17,
  h: 17,
})));

const buttons = eight.map(i => ({
  id: `button-${i + 1}`,
  kind: 'button',
  label: String(i + 1),
  cc: 112 + i,
  channel: CH,
  x: 298.9 + i * 26.1,
  y: 11,
  w: 23,
  h: 8,
}));

export default {
  id: 'native-instruments-kontrol-s49-mk3',
  name: 'Kontrol S49 MK3',
  maker: 'Native Instruments',
  match: ['kontrol s49 mk3', 'kontrol s49 mkiii'],
  width: 802,
  height: 323,
  banks: [{ id: 'a', label: 'knobs page 1' }, { id: 'b', label: 'knobs page 2' }],
  controls: [
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, x: 10, y: 4, w: 40, h: 8 },
    ...buttons,
    ...knobs,
    { id: 'touch-strip', kind: 'strip', label: 'touch', cc: 11, x: 7, y: 210, w: 83, h: 14 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 21, y: 247, w: 16, h: 56 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 56, y: 247, w: 16, h: 56 },
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 100, y: 183, w: 687, h: 139 },
  ],
};
