/**
 * Roland TR-8S Rhythm Performer, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Roland's TR-8S MIDI Implementation Chart, Version 1.10, Oct. 4,
 * 2018, https://static.roland.com/assets/media/pdf/TR-8S_MIDIImpleChart_eng02_W.pdf
 *   Default channel 10. Control changes transmitted: Shuffle 9, External In
 *   Level 12, Delay Level 16, Delay Time 17, Delay Feedback 18, Master FX
 *   Ctrl 19, Accent 71, Reverb Level 91; per instrument Tune, Decay, Level:
 *   BD 20 23 24, SD 25 28 29, LT 46 47 48, MT 49 50 51, HT 52 53 54,
 *   RS 55 56 57, HC 58 59 60, CH 61 62 63, OH 80 81 82, CC 83 84 85,
 *   RC 86 87 88; Ctrl knobs BD 96, SD 97, LT 102, MT 103, HT 104, RS 105,
 *   HC 106, CH 107, OH 108, CC 109, RC 110.
 *   Instrument notes (*1): BD 36, SD 38, LT 43, MT 47, HT 50, RS 37, HC 39,
 *   CH 42, OH 46, CC 49, RC 51, "configurable on UTILITY:MIDI:Inst Note".
 * Size: 409 × 263 mm (retailers' listing of Roland's specifications:
 * "409 x 263 x 58 mm"; one listing says 236 mm deep, which the photo's
 * proportions rule out).
 *
 * The step keys 1-11 are drawn as the instruments' pads: they play them
 * in INST PLAY mode, which is where they send these notes. In step
 * entry they program the pattern instead.
 *
 * Left out: Volume, Value, Tempo, the Auto Fill and Master FX switches
 * (on/off messages, not knobs), and the buttons.
 *
 * Layout measured from Sweetwater's top-down product photo (item TR8S,
 * read 2026-12-25), scaled to the maker's width and depth.
 */
// photo pixels to mm: the body runs 18-732 px across and 18-470 px down
const X = (px) => Math.round((px - 18) * (409 / 714) * 10) / 10;
const Y = (py) => Math.round((py - 18) * (263 / 452) * 10) / 10;
const knob = (id, label, cc, px, py) => ({ id, kind: 'knob', label, cc, x: X(px) - 5.5, y: Y(py) - 5.5, w: 11, h: 11 });
const fader = (id, label, cc, px) => ({ id, kind: 'fader', label, cc, x: X(px) - 4, y: Y(232), w: 8, h: 54 });

// name, tune, decay, level, ctrl, note, column centre in photo pixels
const INSTRUMENTS = [
  ['bd', 20, 23, 24, 96, 36, 162],
  ['sd', 25, 28, 29, 97, 38, 201],
  ['lt', 46, 47, 48, 102, 43, 240],
  ['mt', 49, 50, 51, 103, 47, 279],
  ['ht', 52, 53, 54, 104, 50, 318],
  ['rs', 55, 56, 57, 105, 37, 357],
  ['hc', 58, 59, 60, 106, 39, 396],
  ['ch', 61, 62, 63, 107, 42, 435],
  ['oh', 80, 81, 82, 108, 46, 474],
  ['cc', 83, 84, 85, 109, 49, 513],
  ['rc', 86, 87, 88, 110, 51, 550],
];

const columns = INSTRUMENTS.flatMap(([name, tune, decay, level, ctrl, , px]) => [
  knob(`${name}-tune`, `${name} tune`, tune, px, 130),
  knob(`${name}-decay`, `${name} decay`, decay, px, 168),
  knob(`${name}-ctrl`, `${name} ctrl`, ctrl, px, 207),
  fader(`${name}-level`, `${name} level`, level, px),
]);

const pads = INSTRUMENTS.map(([name, , , , , note], i) => {
  const px = 138 + i * 36.2;
  return { id: `${name}-pad`, kind: 'pad', label: name, note, channel: 10, pad: i + 1, x: X(px) - 8, y: Y(408) - 11, w: 16, h: 22 };
});

export default {
  id: 'roland-tr-8s',
  name: 'TR-8S',
  maker: 'Roland',
  match: ['tr-8s', 'tr8s'],
  width: 409,
  height: 263,
  controls: [
    knob('ext-in', 'ext in', 12, 113, 72),
    knob('accent', 'accent', 71, 162, 77),
    knob('reverb', 'reverb', 91, 240, 77),
    knob('delay-level', 'delay', 16, 279, 77),
    knob('delay-time', 'time', 17, 318, 77),
    knob('delay-feedback', 'feedback', 18, 357, 77),
    knob('master-fx', 'master fx', 19, 435, 77),
    knob('shuffle', 'shuffle', 9, 682, 256),
    ...columns,
    ...pads,
  ],
};
