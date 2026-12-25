/**
 * Korg minilogue xd, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Korg's minilogue xd MIDI Implementation (minilogue_xd__MIDIImp.txt),
 * from https://www.korg.com/us/support/download/manual/0/811/4440/
 * (cdn.korg.com/us/support/download/files/5227b0b2f7c1da5acd0911ac3e8c4f38.txt).
 *   Transmitted control changes: Modulation1 (Joystick, +Y) 1, Modulation2
 *   (Joystick, -Y) 2, Portamento Time 5, AMP EG Attack 16, Decay 17,
 *   Sustain 18, Release 19, EG Attack 20, Decay 21, EG Int 22, LFO Rate 24,
 *   LFO Int 26, Voice Mode Depth 27, Mod FX Time 28, Depth 29, Multi Level
 *   33, VCO 1 Pitch 34, VCO 2 Pitch 35, VCO 1 Shape 36, VCO 2 Shape 37,
 *   VCO 1 Level 39, VCO 2 Level 40, Cross Mod Depth 41, Cutoff 43,
 *   Resonance 44, Multi Shape 54, Hold1 (damper) 64. Pitch bend is sent
 *   "when the MIDI Tx PitchBend is set to On"; control changes likewise
 *   need the global MIDI Tx CC setting on, which is the factory setting.
 * Size: 500 × 300 mm (Korg's specifications: 500 x 300 x 85 mm).
 *
 * The effects knobs are drawn as the mod effect's time and depth (28, 29).
 * With delay or reverb selected the same knobs send Delay Time 105 and
 * Depth 106, or Reverb Time 108 and Depth 109; move one with the drawing
 * open and HOT MIX learns it.
 *
 * The keys are 37 slim keys from C to C, drawn as C2 to C5 (48-84); the
 * Octave buttons move them, and a photo can't show note numbers.
 *
 * Left out: Master, Tempo and Program/Value, which the chart doesn't list
 * as control changes, the switches (octave, wave, sync, ring and so on;
 * they send stepped values) and the sixteen step keys.
 *
 * Layout measured from Sweetwater's top-down product photo (item
 * MinilogueXD, read 2026-12-25). The photo is slightly foreshortened, so
 * across and down are scaled separately to the maker's width and depth.
 */
// photo pixels to mm: the body runs 30-720 px across and 12-450 px down
const X = (px) => Math.round((px - 30) * (500 / 690) * 10) / 10;
const Y = (py) => Math.round((py - 12) * (300 / 438) * 10) / 10;
const knob = (id, label, cc, px, py) => ({ id, kind: 'knob', label, cc, x: X(px) - 6.5, y: Y(py) - 6.5, w: 13, h: 13 });

export default {
  id: 'korg-minilogue-xd',
  name: 'minilogue xd',
  maker: 'Korg',
  match: ['minilogue xd'],
  width: 500,
  height: 300,
  controls: [
    knob('portamento', 'portamento', 5, 115, 70),
    knob('voice-depth', 'voice depth', 27, 115, 110),
    knob('vco1-pitch', 'vco1 pitch', 34, 208, 70),
    knob('vco1-shape', 'vco1 shape', 36, 252, 70),
    knob('vco2-pitch', 'vco2 pitch', 35, 208, 110),
    knob('vco2-shape', 'vco2 shape', 37, 252, 110),
    knob('cross-mod', 'cross mod', 41, 295, 110),
    knob('multi-shape', 'multi shape', 54, 295, 155),
    knob('vco1-level', 'vco1', 39, 338, 70),
    knob('vco2-level', 'vco2', 40, 338, 110),
    knob('multi-level', 'multi', 33, 338, 155),
    knob('cutoff', 'cutoff', 43, 381, 70),
    knob('resonance', 'resonance', 44, 381, 110),
    knob('amp-attack', 'attack', 16, 424, 70),
    knob('amp-decay', 'decay', 17, 466, 70),
    knob('amp-sustain', 'sustain', 18, 509, 70),
    knob('amp-release', 'release', 19, 551, 70),
    knob('eg-attack', 'eg attack', 20, 424, 110),
    knob('eg-decay', 'eg decay', 21, 466, 110),
    knob('eg-int', 'eg int', 22, 509, 110),
    knob('lfo-rate', 'lfo rate', 24, 466, 155),
    knob('lfo-int', 'lfo int', 26, 509, 155),
    knob('fx-time', 'time', 28, 636, 70),
    knob('fx-depth', 'depth', 29, 680, 70),
    // the joystick: up, across, down
    { id: 'joystick-up', kind: 'strip', label: 'mod', cc: 1, x: 17, y: 112, w: 24, h: 7 },
    { id: 'joystick-across', kind: 'strip', label: 'pitch', bend: true, x: 17, y: 121, w: 24, h: 10 },
    { id: 'joystick-down', kind: 'strip', label: 'cc 2', cc: 2, x: 17, y: 133, w: 24, h: 7 },
    { id: 'keys', kind: 'keys', label: 'keys', from: 48, to: 84, x: 8.7, y: 171, w: 483, h: 122 },
  ],
};
