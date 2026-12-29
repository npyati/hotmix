/**
 * M-Audio Keystation 61 MK3, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: M-Audio's Keystation 61 MKIII User Guide v1.6,
 * https://cdn.inmusicbrands.com/m-audio/maudio_documentation/Keystation%2061%20MKIII%20-%20User%20Guide%20-%20v1.6.pdf
 *   Volume Slider: "sends a MIDI message that controls the volume of the
 *       notes you are playing" (volume is cc 7 in the MIDI standard).
 *   Pitch Bend Wheel and Modulation Wheel, as on the 49 (modulation is cc 1
 *       in the MIDI standard).
 *   Sustain Pedal Input: "accepts a momentary-contact foot pedal"; sustain
 *       is cc 64 in the MIDI standard (the guide doesn't give the number).
 *   Octave: the default octave shift is "0" at every power-on.
 *   Specifications: "99.3 x 18.7 x 6.6 cm".
 * Everything sends on one MIDI channel, which can be changed, so any
 * channel is accepted.
 *
 * The keys: the guide doesn't give the note of the lowest key at octave 0.
 * They are drawn as C1 to C6 (36-96), the usual 61-key default; if yours
 * plays an octave off, use the octave buttons.
 *
 * Left out: the transport and octave buttons (assignable, defaults not
 * listed).
 *
 * Layout measured from Sweetwater's top-down product photo (item
 * KeyStatn3-61, read 2026-12-25), scaled to the maker's width: the volume
 * slider and buttons top left, the two wheels below them, keys to the right.
 */
export default {
  id: 'm-audio-keystation-61-mk3',
  name: 'Keystation 61 MK3',
  maker: 'M-Audio',
  match: ['keystation 61 mk3', 'keystation 61mk3', 'keystation 61 mkiii'],
  width: 993,
  height: 187,
  controls: [
    { id: 'volume', kind: 'fader', label: 'volume', cc: 7, x: 18, y: 50, w: 8, h: 45 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 40, y: 50, w: 40, h: 10 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 22, y: 106, w: 20, h: 62 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 53, y: 106, w: 20, h: 62 },
    { id: 'keys', kind: 'keys', from: 36, to: 96, x: 116, y: 40, w: 857, h: 140 },
  ],
};
