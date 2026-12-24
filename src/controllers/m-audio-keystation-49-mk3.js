/**
 * M-Audio Keystation 49 MK3, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: M-Audio's Keystation 49 MK3 User Guide v1.6,
 * https://cdn.inmusicbrands.com/m-audio/maudio_documentation/Keystation%2049%20MK3%20-%20User%20Guide%20-%20v1.6.pdf
 *   Volume Slider: "sends a MIDI message that controls the volume of the
 *       notes you are playing" (volume is cc 7 in the MIDI standard).
 *   Pitch Bend Wheel: "primarily used to bend the notes played on the
 *       keyboard up or down".
 *   Modulation Wheel: "typically used for modulation of the sound you are
 *       playing"; the guide lists "MIDI CC 01 (Modulation)" among the
 *       messages it can be given, and modulation is cc 1 in the MIDI
 *       standard.
 *   Octave: "The default octave shift designation is '0' and will be the
 *       octave setting each time you power" it on.
 *   Specifications: "82.0 x 18.8 x 6.6 cm".
 * Everything sends on one MIDI channel, which can be changed, so any
 * channel is accepted.
 *
 * The keys: the guide doesn't give the note of the lowest key at octave 0.
 * They are drawn as C2 to C6 (36-84), the usual 49-key default; if yours
 * plays an octave off, use the octave buttons.
 *
 * Left out: the transport and octave buttons (assignable, defaults not
 * listed). Move one with the drawing open and HOT MIX learns it.
 *
 * Layout measured from Sweetwater's top-down product photo (item
 * KeyStatn3-49, read 2026-12-24), scaled to the maker's width: the volume
 * slider and buttons top left, the two wheels below them, keys to the right.
 */
export default {
  id: 'm-audio-keystation-49-mk3',
  name: 'Keystation 49 MK3',
  maker: 'M-Audio',
  match: ['keystation 49 mk3', 'keystation 49mk3', 'keystation 49 mkiii'],
  width: 820,
  height: 188,
  controls: [
    { id: 'volume', kind: 'fader', label: 'volume', cc: 7, x: 17, y: 50, w: 8, h: 40 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 24, y: 102, w: 20, h: 70 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 56, y: 102, w: 20, h: 70 },
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 112, y: 47, w: 677, h: 138 },
  ],
};
