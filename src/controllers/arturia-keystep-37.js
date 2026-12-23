/**
 * Arturia KeyStep 37 (the first model, not the mk2), as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's KeyStep 37 user manual, v1.1,
 * https://www.arturia.com/api/download/products/keystep-37/manual/keystep-37_Manual_1_1_EN.pdf
 *   8.2 The four CC Banks: "The default CC# messages stored in these banks are:
 *       White Bank (B1) 74 71 76 77; Blue Bank (B2) 73 75 79 72;
 *       Purple Bank (B3) 18 19 16 17; Green Bank (B4) 80 81 82 83".
 *       "When switched on, KeyStep 37 will default to chord mode": the knobs
 *       send CCs once Shift + Chord switches to Control mode, and pressing it
 *       again steps through the banks.
 *   9.10.6: each knob's MIDI channel defaults to "user" (the keyboard's), so
 *       no channel is given.
 *   2.1.3.1: "The Pitch strip ... bends the pitch".
 *   2.4: Scale is chosen with "Shift + C4 (the third 'C' from the left)", and
 *       9.10.3.7 puts middle C at "MIDI note #60, or middle C [C3]", so the
 *       lowest key is C2 = 48 and the 37 keys run 48-84.
 *
 * Left out: the mod strip and the sustain input (the manual doesn't give
 * their messages), and the sequencer, arpeggiator and transport controls.
 *
 * Size: 550 × 147 mm (maker's spec, arturia.com/store/keystep-37). Parts are
 * placed by eye.
 */
const BANKS = [
  { id: 'b1', label: 'white bank (B1)', ccs: [74, 71, 76, 77] },
  { id: 'b2', label: 'blue bank (B2)', ccs: [73, 75, 79, 72] },
  { id: 'b3', label: 'purple bank (B3)', ccs: [18, 19, 16, 17] },
  { id: 'b4', label: 'green bank (B4)', ccs: [80, 81, 82, 83] },
];

const knobs = BANKS.flatMap(bank => bank.ccs.map((cc, i) => ({
  id: `knob-${i + 1}-${bank.id}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  bank: bank.id,
  x: 400 + i * 34,
  y: 14,
  w: 20,
  h: 20,
})));

export default {
  id: 'arturia-keystep-37',
  name: 'KeyStep 37',
  maker: 'Arturia',
  match: ['keystep 37', 'keystep37'],
  width: 550,
  height: 147,
  banks: BANKS.map(({ id, label }) => ({ id, label })),
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 12, y: 58, w: 12, h: 76 },
    ...knobs,
    { id: 'keys', kind: 'keys', from: 48, to: 84, x: 52, y: 52, w: 488, h: 88 },
  ],
};
