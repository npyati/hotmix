/**
 * Korg nanoKEY2, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Korg's nanoKEY2 Parameter Guide (E1) and Owner's Manual, from
 * https://www.korg.com/us/support/download/product/0/156/
 *   Parameter Guide, "SUSTAIN/MOD buttons" (p. 7): "With the factory
 *        settings, control change number 64 (sustain) is assigned to the
 *        SUSTAIN button, and control change number 1 (modulation) is
 *        assigned to the MOD button."
 *   Parameter Guide, "PITCH-/PITCH+ buttons" (p. 6): "Pitch bend messages
 *        will be transmitted when you use the PITCH-/PITCH+ buttons."
 *   Owner's Manual, "Parts and their functions": "twenty-five
 *        velocity-sensitive keys"; the OCT-/OCT+ buttons shift the keyboard
 *        and send nothing themselves. "nanoKEY2 and driver ports": the port
 *        is "nanoKEY2 KEYBOARD" (Mac), "nanoKEY2" (Windows), "nanoKEY2 1
 *        KEYBOARD" (Korg driver).
 * Everything sends on the Global MIDI Channel, which the editor can change,
 * so any channel is accepted.
 *
 * The keys: Korg's documents don't give the note of the lowest key at
 * octave ±0 (the octave LEDs unlit). They are drawn as C3 to C5 (48-72),
 * the usual 25-key default; if yours plays an octave off, use OCT-/OCT+.
 * Left out: the OCT-/OCT+ buttons (they send nothing).
 *
 * Size: 325 × 83 mm (maker's spec: "325 x 83 x 16 mm"). Parts are placed
 * by eye from the Owner's Manual drawing, and checked against Sweetwater's
 * top-down product photo (item nanoKEY2bk, read 2026-12-24): the six
 * buttons sit where the manual puts them. On the real thing the black keys
 * are a separate row of flat keys above the white ones; the drawing shows
 * every keyboard the same way, with the black keys over the white.
 */
const BUTTON = 11;
const COLUMN = [12.2, 27.9, 43.7];   // left edges of the three button columns
const ROW = [46, 63.6];              // top edges of the two button rows

export default {
  id: 'korg-nanokey2',
  name: 'nanoKEY2',
  maker: 'Korg',
  match: ['nanokey2'],
  width: 325,
  height: 83,
  controls: [
    { id: 'sustain', kind: 'button', label: 'sustain', cc: 64, x: COLUMN[2], y: ROW[0], w: BUTTON, h: 10 },
    { id: 'pitch-down', kind: 'button', label: 'pitch −', bend: true, x: COLUMN[0], y: ROW[1], w: BUTTON, h: 10 },
    { id: 'pitch-up', kind: 'button', label: 'pitch +', bend: true, x: COLUMN[1], y: ROW[1], w: BUTTON, h: 10 },
    { id: 'mod', kind: 'button', label: 'mod', cc: 1, x: COLUMN[2], y: ROW[1], w: BUTTON, h: 10 },
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 60, y: 7, w: 259, h: 70 },
  ],
};
