/**
 * Akai Professional LPK25 mk2, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Akai's LPK25 mk2 User Guide, from akaipro.com (read 2026-12-24):
 *   "This 25-note keyboard is velocity-sensitive and, in conjunction with
 *   the Octave Down/Up buttons, can access the full range of 127 available
 *   MIDI notes".
 *   Sustain: "hold down the Sustain button to sustain the currently held
 *   notes", a hold inside the keyboard, not a cc; Arp On/Off, Tap Tempo
 *   and Octave Down/Up work inside the keyboard too.
 * So only the keys send anything, and the drawing is the keys alone.
 *
 * The guide doesn't give the note of the lowest key at octave zero; they
 * are drawn as C3 to C5 (48-72), the usual 25-key default. If yours plays an
 * octave off, use Octave Down/Up (press both to reset). A photo can't show
 * note numbers, so this stays a convention. The guide doesn't name the USB
 * port either; the match pieces are the model name as Akai writes it.
 *
 * Size: 348 × 102 mm (the guide's specifications, "348 x 102 x 38mm"). Layout measured
 * from Sweetwater's top-down product photo (item LPK25mk2, read
 * 2026-12-24), scaled to the maker's width: the six buttons sit two
 * across in three rows at the left, the keys fill the rest.
 */
export default {
  id: 'akai-lpk25-mk2',
  name: 'LPK25 mk2',
  maker: 'Akai Professional',
  match: ['lpk25 mk2', 'lpk25 mkii', 'lpk25mk2'],
  width: 348,
  height: 102,
  controls: [
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 41, y: 18, w: 296, h: 81 },
  ],
};
