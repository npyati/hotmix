/**
 * Akai Professional LPD8 mk2 (the current LPD8; the first LPD8 isn't
 * drawn), as it leaves the factory (Program 1).
 * The format is described in src/controllers/README.md.
 *
 * Source:
 *   Akai's Program 1 file, as Akai ships it in the LPD8 mk2 Program Editor
 *   (linked from https://www.akaipro.com/lpd8-mk2, Downloads):
 *   https://cdn.inmusicbrands.com/akai/MACEDITORS/AkaiProfessionalLPD8mk2EditorOSX%201.0.2.dmg
 *   → "Preset1.lpd8mk2". Read from that file:
 *     pads 1-8: notes 36-43 (CC 12-19 and program changes 0-7 when the
 *     CC or Prog Chng button is on);
 *     knobs K1-K8: CC 70, 71, 72, 73, 74, 75, 76, 77 (range 0-127).
 *   LPD8 mk2 User Guide v1.2,
 *   https://cdn.inmusicbrands.com/akai/LPD8/LPD8%20mk2%20-%20User%20Guide%20-%20v1.2.pdf
 *     Features 2: "Pads (1–8): Press these pads to send MIDI Note On
 *     messages"; "You can store up to 4 programs ... To select a program,
 *     press and hold Program, and press one of Pads 1–4 (Prog 1–4)."
 *
 * Pads are drawn in their factory Note mode and name their number in the
 * document (pad 1-8), so any channel is accepted.
 *
 * Left out: the four buttons (Program, Note, Prog Chng, CC), which only set
 * what the pads send.
 *
 * Size: 306 × 81 mm (maker's spec). Parts are placed by eye.
 */

// Factory Program 1: knob K1..K8 → cc
const KNOB_CCS = [70, 71, 72, 73, 74, 75, 76, 77];

const knobs = KNOB_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: `K${i + 1}`,
  cc,
  x: 60 + (i % 4) * 22,
  y: i < 4 ? 16 : 48,
  w: 15,
  h: 15,
}));

// 2 × 4 pads: 1-4 on the bottom row, 5-8 above
const PAD = 30;
const GAP = 5;
const pads = Array.from({ length: 8 }, (_, i) => ({
  id: `pad-${i + 1}`,
  kind: 'pad',
  label: String(i + 1),
  note: 36 + i,
  pad: i + 1,
  x: 160 + (i % 4) * (PAD + GAP),
  y: i < 4 ? 8 + PAD + GAP : 8,
  w: PAD,
  h: PAD,
}));

export default {
  id: 'akai-lpd8-mk2',
  name: 'LPD8 mk2',
  maker: 'Akai Professional',
  match: ['lpd8 mk2', 'lpd8 mkii', 'lpd8mk2', 'lpd8 mk ii'],
  width: 306,
  height: 81,
  controls: [...knobs, ...pads],
};
