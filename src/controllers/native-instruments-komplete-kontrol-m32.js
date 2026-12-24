/**
 * Native Instruments KOMPLETE KONTROL M32, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Native Instruments' KOMPLETE KONTROL M32 Manual (English,
 * 28.10.2021),
 * https://docs.native-instruments.com/pdf-guides/komplete_kontrol/KOMPLETE_KONTROL_M32_Manual_English_28_10_2021.pdf
 *   6. Keyboard Overview, Top View: 32 keys, C to G; "7. Touch Strips: The
 *        Pitch Strip on the left allows you to adjust the pitch of the
 *        loaded Instrument. The Modulation Strip on the right enables you
 *        adjust the default modulation parameter".
 *   4.4 Connecting a Sustain Pedal: the FOOT PEDAL input is "to control
 *        sustain of the notes you play" (sustain is cc 64 in the MIDI
 *        standard).
 *   9.1 The Mapping System: "Assignable control elements are knobs, keys,
 *        and pedal"; the touch strips aren't.
 *   9 Using the MIDI Assignment Editor: the port is "KOMPLETE KONTROL M32".
 *
 * Left out: the eight knobs (the KOMPLETE KONTROL software or the DAW
 * drives them; in MIDI mode, SHIFT + PLUG-IN, they send what a MIDI
 * template says, and the manual doesn't list the factory template), the
 * 4-D encoder, every button, and the modulation strip (the manual doesn't
 * give its CC; click it and move it, and HOT MIX learns the number). If your knobs send CCs, click one and move
 * it: HOT MIX learns the number.
 *
 * The keys: the manual doesn't give the note of the lowest key at the
 * default octave. They are drawn as C3 to G5 (48-79); if yours plays an
 * octave off, use the OCTAVE buttons (pressing both resets the octave).
 *
 * Size: 475 × 167 mm (maker's spec: "475 x 167 x 50 mm"). Parts are placed
 * by eye from the manual's top view, and checked against Sweetwater's
 * top-down product photo (item KompKM-32, read 2026-12-24): the two touch
 * strips sit at the front left beside the keys, the eight knobs and the
 * 4-D encoder above the keys. A photo can't show note numbers, so the key
 * range stays a convention.
 */
export default {
  id: 'native-instruments-komplete-kontrol-m32',
  name: 'KOMPLETE KONTROL M32',
  maker: 'Native Instruments',
  match: ['komplete kontrol m32', 'kontrol m32'],
  width: 475,
  height: 167,
  controls: [
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, x: 10, y: 4, w: 40, h: 8 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 9, y: 102, w: 17, h: 60 },
    { id: 'keys', kind: 'keys', from: 48, to: 79, x: 64, y: 78, w: 397, h: 88 },
  ],
};
