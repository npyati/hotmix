/**
 * Arturia MiniLab 37, as it leaves the factory (ARTURIA mode).
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's MiniLab 3 & MiniLab 37 user manual, v1.0.5,
 * https://www.arturia.com/api/download/products/minilab-3/manual/minilab-3_37_Manual_1_0_5_EN.pdf
 *   Two MiniLab versions: "almost entirely identical, except for their
 *       physical appearances and the number of keys"; "two rows of 4 Pads
 *       on MiniLab 37".
 *   4.3 Touch Strips: "The modulation strip sends MIDI CC 1 ... by default";
 *       the pitch-bend strip "acts like a spring-loaded pitch wheel".
 *   4.4 Pads: "In their default state, they send MIDI notes on channel 10";
 *       bank A pads 1-8 send 36-43, bank B 44-51.
 *   5.4 Knobs and Faders, in ARTURIA mode: knobs 1-4 "74", "71", "76", "77";
 *       knobs 5-8 "93", "18", "19", "16"; faders 1-4 "82", "83", "85", "17".
 *   The USB ports are "MiniLab37 MIDI" and "MiniLab37 DAW".
 *
 * Left out: the main encoder and the buttons, and the pedal input, as on
 * the MiniLab 3. In DAW mode or a User Program the knobs and faders send
 * other numbers: move one and HOT MIX learns it.
 *
 * The manual doesn't give the keys' note numbers; they are drawn as C3 to
 * C6 (48-84), the MiniLab 3's centre octave extended by one. A photo can't
 * show note numbers, so this is a convention.
 *
 * Size: 503 × 183 mm (Thomann's and Scan's listings, from Arturia's spec).
 * Layout measured from Sweetwater's top-down product photo (item
 * MiniLabMk3-37W, read 2026-12-24), scaled to that width: the two strips at
 * the far left, then the buttons, the pads in two rows of four (1-4 on top,
 * as printed: Arp, Fx, Prog, Loop over Stop, Play, Rec, Tap), the screen,
 * knobs in two rows of four and four faders.
 */
const KNOB_CCS = [74, 71, 76, 77, 93, 18, 19, 16];
const FADER_CCS = [82, 83, 85, 17];

const knobs = KNOB_CCS.map((cc, i) => ({
  id: `knob-${i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  x: 275.5 + (i % 4) * 31,
  y: i < 4 ? 15 : 47.5,
  w: 13,
  h: 13,
}));

const faders = FADER_CCS.map((cc, i) => ({
  id: `fader-${i + 1}`,
  kind: 'fader',
  label: String(i + 1),
  cc,
  x: 403.5 + i * 21.8,
  y: 16,
  w: 7,
  h: 45,
}));

// Two rows of four, two banks: A sends notes 36-43, B 44-51, on channel 10
const pads = Array.from({ length: 16 }, (_, i) => {
  const n = i % 8;
  return {
    id: `pad-${i + 1}`,
    kind: 'pad',
    label: String(n + 1),
    note: 36 + i,
    channel: 10,
    bank: i < 8 ? 'a' : 'b',
    x: 98.7 + (n % 4) * 32.6,
    y: n < 4 ? 10.4 : 42.3,
    w: 23.7,
    h: 23.7,
  };
});

export default {
  id: 'arturia-minilab-37',
  name: 'MiniLab 37',
  maker: 'Arturia',
  match: ['minilab37', 'minilab 37'],
  width: 503,
  height: 183,
  banks: [
    { id: 'a', label: 'bank A: notes 36–43' },
    { id: 'b', label: 'bank B: notes 44–51' },
  ],
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 21, y: 7, w: 19, h: 54 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 44, y: 7, w: 19, h: 54 },
    ...knobs,
    ...faders,
    ...pads,
    { id: 'keys', kind: 'keys', from: 48, to: 84, x: 17, y: 82, w: 467, h: 99 },
  ],
};
