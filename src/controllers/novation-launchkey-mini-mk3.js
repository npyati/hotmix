/**
 * Novation Launchkey Mini [MK3], as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Launchkey Mini [MK3] User Guide 1.1,
 * https://fael-downloads-prod.focusrite.com/customer/prod/s3fs-public/downloads/Launchkey%20Mini%20MK3%20User%20Guide%201.1%20English%20EN.pdf
 *   Hardware Overview (p. 8): "Pitch and Modulation touch strips for
 *        bending pitch or adding modulation"; "Octave + and - buttons move
 *        the keyboard up or down across 7 octaves (C-1 to C5)".
 *   Custom Modes and Components (p. 29): "the Note On/Note Off messages
 *        sent from the 25 keys"; pads and knobs send what the Custom Mode
 *        in Components says.
 * And Novation's Launchkey Mini MK3 Components Guide,
 * https://support.novationmusic.com/hc/en-gb/articles/360009345719
 *   Sustain Pedal: "the CC message sent by the sustain pedal, which by
 *        default is 64".
 *
 * The keys: the guide gives seven octave positions, C-1 to C5 (Novation
 * calls middle C "C3"), so the centre position C2 is taken as the power-on
 * one: C2 to C4, notes 48 to 72, as the Launchkey Mini MK4's guide states
 * for its 25 keys. The MK3 guide doesn't say it in so many words.
 *
 * Left out: the eight knobs and sixteen pads, because Novation's documents
 * don't list the CCs the factory Custom Mode sends or the notes Drum mode
 * plays; and the modulation strip, whose CC isn't stated. Move one with the
 * drawing open and HOT MIX learns what it sends.
 *
 * Size: 330 × 172 mm (maker's spec). Layout checked against Novation's
 * overhead product photo (novationmusic.com, "LKMini-Overhead", read
 * 2026-12-24): the pitch and modulation strips sit side by side top left;
 * the keys start about 11 mm in from the left edge. A photo can't show note
 * numbers, so the key range stays as above.
 */
export default {
  id: 'novation-launchkey-mini-mk3',
  name: 'Launchkey Mini MK3',
  maker: 'Novation',
  match: ['launchkey mini mk3', 'launchkey mini mk 3'],
  width: 330,
  height: 172,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 13, y: 11, w: 13, h: 65 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 262, y: 6, w: 40, h: 12 },
    // 25 keys, C2 to C4 at the centre octave
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 11, y: 94, w: 311, h: 76 },
  ],
};
