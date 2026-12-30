/**
 * Novation FLkey 2 49, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's FLkey 2 49 User Guide (v5),
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/flkey_2_49_user_guide_v5_en.pdf
 *   Octave buttons: the keyboard "defaults to the note range C1 - C5 where
 *     C3 is middle C" (MIDI 60): notes 36-84.
 *   Pitch wheel: "send pitch bend messages". Modulation wheel: "an
 *     assignable wheel"; it is drawn with the MIDI standard's modulation,
 *     cc 1 (the guide doesn't give the number).
 *   Sustain input: a sustain pedal; sustain is cc 64 in the MIDI standard.
 *   Size: "Width 730mm", 264 mm deep.
 *
 * Left out: the nine faders and their buttons, the eight encoders and the
 * sixteen pads. In FL Studio they follow the DAW; in a Custom mode they send
 * what Novation Components says, and the guide doesn't list the defaults.
 * Click one and move it, and HOT MIX learns the number.
 *
 * Layout measured from the maker's top-down picture in the guide (p. 10,
 * read 2026-12-29), scaled to its size.
 */
export default {
  id: 'novation-flkey-2-49',
  name: 'FLkey 2 49',
  maker: 'Novation',
  match: ['flkey 2 49'],
  width: 730,
  height: 264,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 20, y: 13, w: 14, h: 59 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 53.6, y: 13, w: 14, h: 59 },
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, x: 680, y: 8, w: 40, h: 8 },
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 22, y: 111, w: 687, h: 139 },
  ],
};
