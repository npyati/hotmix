/**
 * Akai Professional MPK mini mk3, as it leaves the factory (Program 1,
 * "PGM:MPC").
 * The format is described in src/controllers/README.md.
 *
 * Source:
 *   Akai's Program 1 file, as Akai ships it in the MPK mini mk3 Program
 *   Editor (linked from https://www.akaipro.com/mpk-mini-mk3, Downloads):
 *   https://cdn.inmusicbrands.com/akai/MACEDITORS/AkaiMPKMiniIIIProgramEditorOSX%201.0.4.dmg
 *   → "Program 1 PGM-MPC.mpkmini3". Read from that file:
 *     pads, bank A: notes 36-43; bank B: notes 44-51;
 *     knobs K1-K8: CC 70, 71, 72, 73, 74, 75, 76, 77 (range 0-127).
 *   MPK mini Quickstart Guide v1.3,
 *   https://cdn.inmusicbrands.com/akai/mpk3mini/MPK-mini-Quickstart-Guide-v1_3.pdf
 *     Features 8: "By default, moving this 4-axis thumbstick left and right
 *     will bend the keyboard's pitch, whereas moving it up and down will
 *     apply a mod wheel effect."
 *     Features 10: "Bank A/B ... switch MPK mini's pads between Pad Bank A
 *     (red) or Pad Bank B (green)."
 *     Features 2: a 1/4" sustain pedal input (drawn as sustain, cc 64, the
 *     MIDI sustain message).
 *
 * Pads name their number in the document (pad 1-16), so they work on
 * whatever channel the program sends; Akai's file doesn't spell the
 * channel out in a form the guide documents.
 *
 * Left out: the thumbstick's up/down (mod) axis, whose cc number the guide
 * doesn't give (move it and HOT MIX learns it); the buttons, which only
 * work the instrument itself.
 *
 * Keys: the guide says the 25 keys sit at a "default center octave" but
 * doesn't print the note numbers; 48-72 (C3 to C5) is that centre octave
 * as other 25-key controllers here have it, not a number from Akai.
 *
 * Size: 318 × 181 mm (maker's spec). Parts are placed by eye.
 */

// Factory Program 1: knob K1..K8 → cc
const KNOB_CCS = [70, 71, 72, 73, 74, 75, 76, 77];

const knobs = KNOB_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: `K${i + 1}`,
  cc,
  x: 224 + (i % 4) * 22,
  y: i < 4 ? 14 : 42,
  w: 16,
  h: 16,
}));

// Eight pads, two banks; pads 1-4 on the bottom row, 5-8 above
const PAD = 24;
const PAD_GAP = 5;
const pads = Array.from({ length: 16 }, (_, i) => {
  const n = i % 8;
  return {
    id: `pad-${i + 1}`,
    kind: 'pad',
    label: String(n + 1),
    note: 36 + i,
    pad: i + 1,
    bank: i < 8 ? 'a' : 'b',
    x: 100 + (n % 4) * (PAD + PAD_GAP),
    y: n < 4 ? 12 + PAD + PAD_GAP : 12,
    w: PAD,
    h: PAD,
  };
});

export default {
  id: 'akai-mpk-mini-mk3',
  name: 'MPK mini mk3',
  maker: 'Akai Professional',
  match: ['mpk mini 3', 'mpk mini mk3', 'mpk mini mkiii', 'mpkmini3', 'mpk mini iii'],
  width: 318,
  height: 181,
  banks: [
    { id: 'a', label: 'bank A: pads 1–8' },
    { id: 'b', label: 'bank B: pads 9–16' },
  ],
  controls: [
    { id: 'thumbstick', kind: 'strip', label: 'x-y', bend: true, x: 12, y: 12, w: 28, h: 28 },
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 10, y: 50, w: 34, h: 12 },
    ...pads,
    ...knobs,
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 8, y: 76, w: 302, h: 98 },
  ],
};
