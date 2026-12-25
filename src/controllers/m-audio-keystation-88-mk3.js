/**
 * M-Audio Keystation 88 MK3, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: M-Audio's Keystation 88 MKIII User Guide v1.9,
 * https://cdn.inmusicbrands.com/m-audio/maudio_documentation/Keystation%2088%20MKIII%20-%20User%20Guide%20-%20v1.9.pdf
 *   Volume Slider: "sends a MIDI message that controls the volume of the
 *       notes you are playing" (volume is cc 7 in the MIDI standard).
 *   Modulation Wheel: "fully MIDI-assignable" (cc 1 in the MIDI standard).
 *   Sustain Pedal Input: "accepts a momentary-contact foot pedal" (sustain
 *       is cc 64 in the MIDI standard; the guide doesn't give the number).
 *   "The default octave shift designation is “0” and will be the octave
 *       setting each time you power" it on.
 *   Specifications: "137.8 x 21.6 x 7.3 cm".
 * Everything sends on one MIDI channel, so any channel is accepted.
 *
 * The keys: the guide doesn't give the lowest note at octave 0. They are
 * drawn as a piano's A0 to C8 (21-108), the usual 88-key default.
 *
 * Left out: the transport and octave buttons and the expression pedal
 * input (assignable, defaults not listed).
 *
 * Layout measured from Sweetwater's top-down product photo (shown for
 * item KeyStatn88MK3, read 2026-12-25), scaled to the maker's width.
 */
export default {
  id: 'm-audio-keystation-88-mk3',
  name: 'Keystation 88 MK3',
  maker: 'M-Audio',
  match: ['keystation 88 mk3', 'keystation 88mk3', 'keystation 88 mkiii'],
  width: 1378,
  height: 216,
  controls: [
    { id: 'volume', kind: 'fader', label: 'volume', cc: 7, x: 18, y: 62, w: 8, h: 40 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 40, y: 62, w: 40, h: 10 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 29, y: 115, w: 22, h: 57 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 63, y: 115, w: 22, h: 57 },
    { id: 'keys', kind: 'keys', from: 21, to: 108, x: 121, y: 67, w: 1222, h: 146 },
  ],
};
