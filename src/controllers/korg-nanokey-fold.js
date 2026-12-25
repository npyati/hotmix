/**
 * Korg nanoKEY Fold, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Korg's nanoKEY Fold Owner's Manual (nanoKEY_fold_om_E2.pdf, from
 * https://www.korg.com/us/support/download/manual/0/978/5333/):
 *   "The touch sliders are used to transmit pitch bend messages (PITCH
 *   slider) and modulation messages (MOD slider)." Modulation is cc 1 in
 *   the MIDI standard; the manual and the MIDI Implementation
 *   (nanoKeyFold_MIDIimp.txt, /0/978/5397/) give the MOD slider's CC
 *   Number as a setting, 0-127, without its factory value.
 *   Keyboard: 25 keys, octave shift -4 to +4.
 *   Dimensions: "While in use: 282 x 73 x 14 mm".
 *
 * The keys are drawn as C3 to C5, 48-72, the usual 25-key
 * default; the manual doesn't give the lowest key's note at octave 0.
 *
 * Left out: the sustain, chord, scale and arpeggiator buttons, and the
 * keys' CC/PC mode.
 *
 * Layout measured from Sweetwater's top-down product photo (search
 * nanoKEYFold, read 2026-12-25; checked against Korg's product photo),
 * scaled to the maker's width and depth: the two touch sliders along the
 * top left, 25 flat keys below, 15 white.
 */
export default {
  id: 'korg-nanokey-fold',
  name: 'nanoKEY Fold',
  maker: 'Korg',
  match: ['nanokey fold', 'nanokeyfold'],
  width: 282,
  height: 73,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 28.2, y: 6.7, w: 50.5, h: 6 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 84.6, y: 6.7, w: 51.2, h: 6 },
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 21.6, y: 17.3, w: 256, h: 45 },
  ],
};
