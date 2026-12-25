/**
 * Novation Circuit Tracks, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Novation's Circuit Tracks Programmer's Reference Guide, Version 3,
 * https://fael-downloads-prod.focusrite.com/customer/prod/downloads/circuit_tracks_programmer_s_reference_guide_v3.pdf
 *   "Send messages on MIDI Channel 1 for Synth 1 and Channel 2 for Synth"
 *   2; Macro Knobs: "macro knob 1 position CC 80" up to macro knob 8, CC 87.
 *   Project Control, "Send messages on MIDI Channel 16": Master Filter
 *   frequency CC 74 (0-63 low pass, 64 off, 65-127 high pass).
 * And the Circuit Tracks User Guide (Full Compass's copy,
 * https://www.fullcompass.com/common/files/60911-CIRCUITTRACKSUserManual.pdf):
 *   "By default, both MIDI Rx and MIDI Tx are ON ... for all data
 *   categories", Note, CC, Program Change and Clock.
 * Size: 240 × 210 mm (Novation's product page: length 240 mm, depth 210 mm).
 *
 * The eight macro knobs are drawn as Synth 1's (channel 1). With Synth 2
 * selected they send the same numbers on channel 2; on a drum track they
 * send that drum's controls on channel 10 instead (the guide's Drum Control
 * table). Move one with the drawing open and HOT MIX learns it.
 *
 * Left out: the 32 pads, whose notes follow the selected track, scale and
 * octave (the guide gives no fixed map; drums 1-4 play notes 60, 62, 64,
 * 65 on channel 10), Master Volume, and the buttons.
 *
 * Layout measured from Sweetwater's top-down product photo (item
 * CircuitTrks, read 2026-12-25), scaled to the maker's width and depth.
 */
// photo pixels to mm: the body runs 18-730 px across and 10-652 px down
const X = (px) => Math.round((px - 18) * (240 / 712) * 10) / 10;
const Y = (py) => Math.round((py - 10) * (210 / 642) * 10) / 10;
const knob = (id, label, cc, px, py, channel) => ({ id, kind: 'knob', label, cc, channel, x: X(px) - 9, y: Y(py) - 9, w: 18, h: 18 });

export default {
  id: 'novation-circuit-tracks',
  name: 'Circuit Tracks',
  maker: 'Novation',
  match: ['circuit tracks'],
  width: 240,
  height: 210,
  controls: [
    knob('macro-1', '1 oscillator', 80, 145, 178, 1),
    knob('macro-2', '2 osc mod', 81, 210, 103, 1),
    knob('macro-3', '3 amp env', 82, 275, 178, 1),
    knob('macro-4', '4 filter env', 83, 340, 103, 1),
    knob('macro-5', '5 filter freq', 84, 407, 178, 1),
    knob('macro-6', '6 resonance', 85, 472, 103, 1),
    knob('macro-7', '7 modulation', 86, 538, 178, 1),
    knob('macro-8', '8 fx', 87, 604, 103, 1),
    knob('master-filter', 'master filter', 74, 672, 178, 16),
  ],
};
