/**
 * An oscillator's own effects, as test/synth-own-effects.test.js and the
 * browser render (scripts/own-effects-reference.mjs) both play them: each
 * case is a document, the note at `freq` held `hold` seconds, `length`
 * rendered.
 */
const ENV = ['master', '  attack 5', '  decay 0', '  sustain 100', '  release 60'];
const PLUCK = ['master', '  attack 3', '  decay 40', '  sustain 0', '  release 3'];
const saw = (effect, ...lines) => ['oscillator tone', '  wave sawtooth', '  volume 40', `  effect ${effect}`, ...lines, ...ENV];

export const SAMPLE_RATE = 48000;

export const CASES = [
  { name: 'plain', doc: ['oscillator tone', '  wave sawtooth', '  volume 40', ...ENV] },
  { name: 'chorus', doc: saw('fx', 'chorus fx') },
  { name: 'chorus deep, all wet', doc: saw('fx', 'chorus fx', '  rate 4', '  depth 100', '  mix 100') },
  { name: 'chorus after unison', doc: ['oscillator tone', '  wave sawtooth', '  volume 40', '  unison 3', '  spread 0', '  width 100', '  effect fx', 'chorus fx', ...ENV] },
  { name: 'flanger', doc: saw('fx', 'flanger fx') },
  { name: 'flanger deep, all wet', doc: saw('fx', 'flanger fx', '  rate 3', '  depth 100', '  mix 100') },
  { name: 'phaser', doc: saw('fx', 'phaser fx') },
  { name: 'phaser deep and fast', doc: saw('fx', 'phaser fx', '  rate 8', '  depth 100') },
  { name: 'eq', doc: saw('fx', 'eq fx', '  low 9', '  mid -12', '  high 6') },
  { name: 'eq tilt', doc: saw('fx', 'eq fx', '  tilt -10') },
  { name: 'tape', doc: saw('fx', 'tape fx') },
  { name: 'tape driven, no hiss', doc: saw('fx', 'tape fx', '  wobble 80', '  flutter 60', '  hiss 0', '  saturation 90') },
  { name: 'tape hiss', doc: saw('fx', 'tape fx', '  wobble 0', '  flutter 0', '  hiss 100', '  saturation 0') },
  { name: 'shift up', doc: saw('fx', 'shift fx', '  pitch 700', '  mix 100') },
  { name: 'shift down, half', doc: saw('fx', 'shift fx', '  pitch -1200') },
  { name: 'compressor', doc: saw('fx', 'compressor fx') },
  { name: 'compressor hard', doc: saw('fx', 'compressor fx', '  threshold -40', '  ratio 20', '  knee 0', '  attack 0', '  release 50') },
  { name: 'compressor slow, soft', doc: saw('fx', 'compressor fx', '  threshold -30', '  ratio 4', '  knee 20', '  attack 80', '  release 600') },
  { name: 'compressor then pan', doc: saw('fx side', 'compressor fx', 'pan side', '  position 60') },
  { name: 'chorus, a pluck', doc: [...saw('fx', 'chorus fx').slice(0, -ENV.length), ...PLUCK] },
  { name: 'shift, a pluck', doc: [...saw('fx', 'shift fx').slice(0, -ENV.length), ...PLUCK] },
  { name: 'eq then chorus then pan', doc: saw('fx wide side', 'eq fx', '  high -9', 'chorus wide', 'pan side', '  position -40') },
].map(c => ({ freq: 220, hold: 0.8, length: 1.1, ...c }));
