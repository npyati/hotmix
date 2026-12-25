/**
 * Alesis V49 MKII, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Alesis's V49 MKII User Guide v1.3,
 * https://www.alesis.com/rscdn/2071/documents/V49%20MKII%20-%20User%20Guide%20-%20v1.3.pdf
 *   "Pitch: Moving this wheel sends MIDI Pitch Bend information."
 *   "Mod (Modulation): Moving this wheel sends continuous controller
 *   data—MIDI CC #01 (modulation), by default."
 *   Sustain: "Connect an optional 1/4" TS sustain pedal"; sustain is cc 64
 *   in the MIDI standard (the guide doesn't give the number).
 *   "Port 1 (labeled V49 MKII in software)" carries the notes and controls.
 *   Dimensions: "81.2 x 24.4 x 9.4 cm".
 *
 * Not drawn, because the guide doesn't say what they send from the
 * factory: the four knobs and eight pads ("You can use the free,
 * downloadable V49 MKII Editor to assign what MIDI CC message each knob
 * sends"). Move one with the drawing open and HOT MIX learns it.
 *
 * The keys: the guide doesn't give the note of the lowest key at octave 0.
 * They are drawn as C2 to C6 (36-84), the usual 49-key default; if yours
 * plays an octave off, use the octave buttons.
 *
 * Layout measured from Sweetwater's top-down product photo (item V49mk2,
 * read 2026-12-25), scaled to the maker's width and depth: the two wheels
 * bottom left, knobs and pads above the keys.
 */
export default {
  id: 'alesis-v49-mkii',
  name: 'V49 MKII',
  maker: 'Alesis',
  match: ['v49 mkii', 'v49mkii', 'v49 mk2'],
  width: 812,
  height: 244,
  controls: [
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 20, y: 40, w: 40, h: 10 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 27.5, y: 132, w: 20, h: 58 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 65, y: 132, w: 20, h: 58 },
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 96, y: 93.5, w: 678, h: 143 },
  ],
};
