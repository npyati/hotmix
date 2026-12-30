/**
 * Native Instruments Kontrol S88 MK3, as it leaves the factory.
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
 * default octave. They are drawn as A0 to C8 (21-108), the whole piano, as on every 88-key
 * keyboard; if yours plays an octave off, use the OCTAVE buttons.
 *
 * The port name, "KONTROL S88 MK3", is the one Native Instruments' DAW setup
 * pages use for this family.
 *
 * Size: 1353 × 347 mm, from the maker's product page ("120 x 1353 x 347 mm").
 * Layout measured from the maker's own top-down photo
 * (https://www.native-instruments.com/cdn/shop/files/25d0815a8b94-kontrol-s88-featured-image.png,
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
  x: 572.9 + i * 26.3,
  y: 134.5,
  w: 17,
  h: 17,
})));

const buttons = eight.map(i => ({
  id: `button-${i + 1}`,
  kind: 'button',
  label: String(i + 1),
  cc: 112 + i,
  channel: CH,
  x: 571 + i * 26.2,
  y: 13,
  w: 23,
  h: 8,
}));

export default {
  id: 'native-instruments-kontrol-s88-mk3',
  name: 'Kontrol S88 MK3',
  maker: 'Native Instruments',
  match: ['kontrol s88 mk3', 'kontrol s88 mkiii'],
  width: 1353,
  height: 347,
  banks: [{ id: 'a', label: 'knobs page 1' }, { id: 'b', label: 'knobs page 2' }],
  controls: [
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, x: 10, y: 4, w: 40, h: 8 },
    ...buttons,
    ...knobs,
    { id: 'touch-strip', kind: 'strip', label: 'touch', cc: 11, x: 6, y: 207, w: 82, h: 14 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 19, y: 244, w: 16, h: 58 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 54, y: 244, w: 16, h: 58 },
    { id: 'keys', kind: 'keys', from: 21, to: 108, x: 102, y: 184, w: 1230, h: 154 },
  ],
};
