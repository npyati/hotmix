/**
 * Arturia MiniFreak, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Arturia's MiniFreak User Manual 4.0.1,
 * https://www.arturia.com/api/download/products/minifreak/manual/minifreak_Manual_4_0_1_EN.pdf
 *   16.2, "Here is the MIDI implementation chart": Mod Wheel 1, Sustain
 *       64, Glide 5; OSC 1 Tune 70, Wave 14, Timbre 15, Shape 16, Volume
 *       17; Analog Filter Cutoff 74, Resonance 71, VCF Env Amt 24; Cycling
 *       Envelope Rise 76, Fall 77, Hold 78; Envelope Attack 80, Decay 81,
 *       Sustain 82, Release 83; LFO 1 Rate 85; FX1 Time 22, Intensity 23,
 *       Amount 25. "The Wheel Touch Strip, the Sustain pedal, and most of
 *       the front-panel knobs send unique CC messages"; Utility > MIDI >
 *       Knob Send CC turns that on or off.
 *   The keyboard is "a 37-note Arturia Slim Keys keybed"; key tracking is
 *       "relative to the center which is C3".
 * Size: 578 × 231 mm (Arturia's store: "578 x 231 x 55 mm").
 *
 * The oscillator, LFO and effects knobs send the numbers of oscillator 1,
 * LFO 1 and FX1 as drawn; with oscillator 2, LFO 2 or another effect
 * selected they send that one's numbers (OSC 2 Tune 73, Wave 18 and so on).
 * Move one with the drawing open and HOT MIX learns it.
 *
 * The keys are drawn as C2 to C5 (48-84) with C3 as middle C, as for
 * Arturia's other 37-key boards; a photo can't show note numbers.
 *
 * Left out: the knobs the chart doesn't list (oscillator Type, LFO Wave,
 * FX Type, Master, Tempo, Preset), the buttons and the sequencer keys.
 *
 * Layout measured from Sweetwater's top-down product photo (item
 * MiniFreak, read 2026-12-25), scaled to the maker's width.
 */
const knob = (id, label, cc, cx, cy) => ({ id, kind: 'knob', label, cc, x: cx - 7, y: cy - 7, w: 14, h: 14 });

const TOP = 33;    // oscillators, analog filter, digital effects
const LOWER = 69;  // lfo, cycling envelope, envelope

export default {
  id: 'arturia-minifreak',
  name: 'MiniFreak',
  maker: 'Arturia',
  match: ['minifreak', 'mini freak'],
  width: 578,
  height: 231,
  controls: [
    knob('tune', 'tune', 70, 185, TOP),
    knob('wave', 'wave', 14, 231.5, TOP),
    knob('timbre', 'timbre', 15, 256.4, TOP),
    knob('shape', 'shape', 16, 281, TOP),
    knob('volume', 'volume', 17, 306, TOP),
    knob('cutoff', 'cutoff', 74, 363.6, TOP),
    knob('resonance', 'reso', 71, 386, TOP),
    knob('env', 'env', 24, 407.5, TOP),
    knob('fx-time', 'time', 22, 485, TOP),
    knob('fx-intensity', 'intensity', 23, 505.5, TOP),
    knob('fx-amount', 'amount', 25, 526, TOP),
    knob('lfo-rate', 'rate', 85, 185, LOWER),
    knob('rise', 'rise', 76, 366, LOWER),
    knob('fall', 'fall', 77, 387, LOWER),
    knob('hold', 'hold', 78, 408, LOWER),
    knob('attack', 'attack', 80, 465, LOWER),
    knob('decay', 'decay', 81, 485, LOWER),
    knob('sustain-level', 'sustain', 82, 505.5, LOWER),
    knob('release', 'release', 83, 526, LOWER),
    knob('glide', 'glide', 5, 130, 93),
    { id: 'sustain', kind: 'pedal', label: 'sustain', cc: 64, x: 10, y: 128, w: 40, h: 10 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 29, y: 144, w: 10, h: 78 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 52, y: 144, w: 10, h: 78 },
    { id: 'keys', kind: 'keys', from: 48, to: 84, x: 93, y: 122, w: 466, h: 107 },
  ],
};
