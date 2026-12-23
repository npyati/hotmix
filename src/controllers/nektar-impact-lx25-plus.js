/**
 * Nektar Impact LX25+, as it leaves the factory, with the Preset button's
 * user preset 1 ("GM Instrument") on the pots and fader and Pad Map 1 on
 * the pads.
 * The format is described in src/controllers/README.md.
 *
 * Source: Nektar's "Impact LX25+ User Guide" (v2). Nektar's own copy,
 * https://support.nektartech.com/wp-content/uploads/my-downloads/GX_LX+_SE49/Impact_LX25+_User_Guide_ENG_v2.pdf,
 * no longer answers; read from the copy at
 * https://www.manualslib.com/manual/4088380/Nektar-Impact-Lx25Plus.html
 *   Introduction, features (p. 4): "25 note full-sized velocity sensitive
 *        keys", "8 velocity sensitive, LED illuminated pads", "8 MIDI
 *        assignable controller pots", "1 MIDI assignable faders".
 *   User Preset 1 GM Instrument (p. 22): pots P1-P8 send MIDI CC 74
 *        (Brightness), 71 (Harmonic Content), 5 (Portamento Rate), 84
 *        (Portamento Depth), 78 (Vibrato Delay), 76 (Vibrato Rate), 77
 *        (Vibrato Depth), 10 (Pan); fader F1 CC 7 (Channel Volume); all on
 *        the global channel.
 *   Pads Maps Default Settings (p. 13): Map 1 pads P1-P8 send notes "C1"
 *        36 to "G1" 43; Map 2 continues with 44 to 51; channel "Global".
 *   Wheels and Foot Switch (p. 7): the pitch bend wheel is spring loaded;
 *        the modulation wheel "is programmed to control modulation by
 *        default" (cc 1 in the MIDI standard).
 *   Setup Menu (p. 14): the menus printed over the keys run "C3-F#3" and
 *        "C4-G#4", so the keys are C3 to C5 at the default octave; in the
 *        guide's own note names (Map 3 lists "C3" as note 60) that is notes
 *        60 to 84.
 *
 * The pads send on the global channel, not channel 10, so each names its
 * pad number: Map 1 is pad 1 to 8, Map 2 (Shift + pad 2) pad 9 to 16.
 * Left out: the foot switch (the guide doesn't say what it sends), the
 * transport and function buttons, and the Mixer and Instrument modes,
 * which give the pots and fader other jobs. If your pots send something
 * else, click one and move it: HOT MIX learns the number. Which row of pots
 * is 1-4 is from Spectrasonics' LX25+ setup page (bottom row 1-4, top row
 * 5-8); the pad rows are a guess (top row 1-4).
 *
 * Size: 476 × 267 mm (from retailers' spec listings, Juno and Bax-shop;
 * Nektar's product page refused to load). Parts are placed by eye.
 */
const POT_CCS = [74, 71, 5, 84, 78, 76, 77, 10];

const pots = POT_CCS.map((cc, i) => ({
  id: `pot-${i + 1}`,
  kind: 'knob',
  label: String(i + 1),
  cc,
  x: 168 + (i % 4) * 32,
  // Pots 1-4 are the bottom row
  y: i < 4 ? 78 : 36,
  w: 22,
  h: 22,
}));

const pads = Array.from({ length: 16 }, (_, i) => {
  const n = i % 8;
  return {
    id: `pad-${i + 1}`,
    kind: 'pad',
    label: String(n + 1),
    note: 36 + i,
    pad: i + 1,
    bank: i < 8 ? 'map-1' : 'map-2',
    x: 330 + (n % 4) * 33,
    y: n < 4 ? 30 : 72,
    w: 29,
    h: 29,
  };
});

export default {
  id: 'nektar-impact-lx25-plus',
  name: 'Impact LX25+',
  maker: 'Nektar',
  match: ['impact lx25+', 'impact lx25 +', 'impact lx25plus', 'lx25+'],
  width: 476,
  height: 267,
  banks: [
    { id: 'map-1', label: 'Pad Map 1: pads 1–8' },
    { id: 'map-2', label: 'Pad Map 2: pads 9–16' },
  ],
  controls: [
    ...pots,
    { id: 'fader', kind: 'fader', label: 'fader', cc: 7, x: 302, y: 30, w: 14, h: 72 },
    ...pads,
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 28, y: 170, w: 20, h: 72 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 60, y: 170, w: 20, h: 72 },
    { id: 'keys', kind: 'keys', from: 60, to: 84, x: 102, y: 135, w: 362, h: 124 },
  ],
};
