/**
 * Akai Professional MPD218, as it leaves the factory (Preset 1,
 * "chroma10").
 * The format is described in src/controllers/README.md.
 *
 * Source:
 *   Akai's factory presets, linked from https://www.akaipro.com/mpd218
 *   (Downloads): https://cdn.inmusicbrands.com/akai/MPD218-FactoryPresets.zip
 *   → "Preset1-chroma10.mpd218". Read from that file:
 *     pads, 48 of them over three pad banks, chromatic: bank A notes
 *     36-51, bank B 52-67, bank C 68-83;
 *     knobs, control bank 1: CC 3, 9, 12, 13, 14, 15; bank 2: CC 16-21;
 *     bank 3: CC 22-27 (range 0-127).
 *   MPD218 User Guide v1.0,
 *   https://cdn.inmusicbrands.com/akai/attachments/MPD218/MPD218-UserGuide-v1.0.pdf
 *     Features 6, Pad Bank: "access up to 48 different pads (16 pads across
 *     3 pad banks)"; Features 4, Ctrl Bank: three banks of the six knobs.
 *
 * Pads name their number in the document (pad 1-48), so banks B and C
 * work too and any channel is accepted.
 *
 * Left out: knob control banks 2 and 3 (CC 16-21 and 22-27). The drawing
 * switches one set of banks, which here are the pad banks; the knobs are
 * drawn as control bank 1. The six buttons only work the MPD218 itself.
 * Which knob is 1 to 6 is placed by eye (left to right, top to bottom).
 *
 * Size: 239 × 201 mm (maker's spec). Parts are placed by eye.
 */

// Factory Preset 1, control bank 1: knob 1..6 → cc
const KNOB_CCS = [3, 9, 12, 13, 14, 15];

const knobs = KNOB_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  x: 16 + (i % 2) * 30,
  y: 44 + Math.floor(i / 2) * 30,
  w: 20,
  h: 20,
}));

const BANKS = ['a', 'b', 'c'];
const PAD = 33;
const GAP = 5;
const LEFT = 84;
const TOP = 44;

// 4 × 4 pads, MPC order: pad 1 bottom left, pad 16 top right
const pads = BANKS.flatMap((bank, b) => Array.from({ length: 16 }, (_, i) => ({
  id: `pad-${b * 16 + i + 1}`,
  kind: 'pad',
  label: String(i + 1),
  note: 36 + b * 16 + i,
  pad: b * 16 + i + 1,
  bank,
  x: LEFT + (i % 4) * (PAD + GAP),
  y: TOP + (3 - Math.floor(i / 4)) * (PAD + GAP),
  w: PAD,
  h: PAD,
})));

export default {
  id: 'akai-mpd218',
  name: 'MPD218',
  maker: 'Akai Professional',
  match: ['mpd218', 'mpd 218', 'mpd-218'],
  width: 239,
  height: 201,
  banks: BANKS.map((bank, b) => ({ id: bank, label: `bank ${bank.toUpperCase()}: pads ${b * 16 + 1}–${b * 16 + 16}` })),
  controls: [...knobs, ...pads],
};
