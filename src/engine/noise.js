/**
 * One shared smooth-noise buffer per AudioContext. The buffer wiggles at
 * NOISE_BASE_RATE Hz so playbackRate maps 1:1 to the requested rate.
 *
 * The buffer loops seamlessly (its last segment glides back to its first
 * value), so each voice can start it at a random point and no voice hears
 * a jump where the loop wraps.
 */
export const NOISE_BASE_RATE = 1;

const buffers = new WeakMap();

export function getSharedNoiseBuffer(audioContext) {
  let buffer = buffers.get(audioContext);
  if (buffer) return buffer;

  const sampleRate = audioContext.sampleRate;
  // Smooth random walk: interpolated control points, 4 per base-rate cycle
  const interval = Math.max(1, Math.floor(sampleRate / (NOISE_BASE_RATE * 4)));
  const segments = Math.max(2, Math.round((10 * sampleRate) / interval)); // ~10 s
  const size = segments * interval;
  buffer = audioContext.createBuffer(1, size, sampleRate);
  const data = buffer.getChannelData(0);

  const points = [];
  for (let i = 0; i < segments; i++) points.push(Math.random() * 2 - 1);
  points.push(points[0]); // the loop closes on its starting value

  for (let i = 0; i < size; i++) {
    const cp = Math.floor(i / interval);
    const t = (i - cp * interval) / interval;
    const smoothT = t * t * (3 - 2 * t);
    data[i] = points[cp] + (points[cp + 1] - points[cp]) * smoothT;
  }

  buffers.set(audioContext, buffer);
  return buffer;
}

/**
 * Held values (`random`, an lfo's `wave random`, `steps`): each value is
 * HELD_SAMPLES samples of a buffer at HELD_SAMPLE_RATE, so playing it at
 * playbackRate 1 moves HELD_BASE_RATE values a second. The low rate keeps
 * the buffers small; the browser's interpolation softens each edge over a
 * hundredth of a step, which keeps a held step from clicking.
 */
export const HELD_SAMPLE_RATE = 3000;
const HELD_SAMPLES = 100;
export const HELD_BASE_RATE = HELD_SAMPLE_RATE / HELD_SAMPLES; // values a second
/** Values in the shared random row before it comes round again */
export const HELD_VALUES = 256;

const heldBuffers = new WeakMap();
const stepsBuffers = new WeakMap();

function heldBuffer(ctx, values) {
  let buffer;
  try {
    buffer = ctx.createBuffer(1, values.length * HELD_SAMPLES, HELD_SAMPLE_RATE);
  } catch (e) {
    // A browser that won't make a buffer this slow: the context's own rate
    const per = Math.max(1, Math.round(ctx.sampleRate / HELD_BASE_RATE));
    buffer = ctx.createBuffer(1, values.length * per, per * HELD_BASE_RATE);
  }
  const per = buffer.length / values.length;
  const data = buffer.getChannelData(0);
  for (let i = 0; i < values.length; i++) data.fill(values[i], i * per, (i + 1) * per);
  return buffer;
}

/** One shared row of random values, -1..1, per context */
export function getHeldRandomBuffer(ctx) {
  let buffer = heldBuffers.get(ctx);
  if (!buffer) {
    buffer = heldBuffer(ctx, Array.from({ length: HELD_VALUES }, () => Math.random() * 2 - 1));
    heldBuffers.set(ctx, buffer);
  }
  return buffer;
}

/** A steps row (values as written, read /100: depth 100 plays them as written) */
export function getStepsBuffer(ctx, values) {
  let byRow = stepsBuffers.get(ctx);
  if (!byRow) stepsBuffers.set(ctx, byRow = new Map());
  const key = values.join(' ');
  let buffer = byRow.get(key);
  if (!buffer) {
    buffer = heldBuffer(ctx, values.map(v => v / 100));
    if (byRow.size > 64) byRow.delete(byRow.keys().next().value);
    byRow.set(key, buffer);
  }
  return buffer;
}

// ---------------------------------------------------------------------------
// Noise you can hear (`wave noise`), for notes the browser's nodes play: two
// seconds of white or pink noise per context, looped from a random point
// ---------------------------------------------------------------------------

const audioBuffers = new WeakMap();
const AUDIO_NOISE_SECONDS = 2;

/** One sample of pink from white: Paul Kellet's filter (as dsp/src/synth/audio.rs) */
export function pinkFilter() {
  const b = [0, 0, 0, 0, 0, 0, 0];
  return (white) => {
    b[0] = 0.99886 * b[0] + white * 0.0555179;
    b[1] = 0.99332 * b[1] + white * 0.0750759;
    b[2] = 0.96900 * b[2] + white * 0.1538520;
    b[3] = 0.86650 * b[3] + white * 0.3104856;
    b[4] = 0.55000 * b[4] + white * 0.5329522;
    b[5] = -0.7616 * b[5] - white * 0.0168980;
    const y = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362;
    b[6] = white * 0.115926;
    return y * 0.2;
  };
}

/** A looped buffer of white or pink noise for `wave noise` */
export function getAudioNoiseBuffer(audioContext, color = 'white') {
  let byColor = audioBuffers.get(audioContext);
  if (!byColor) audioBuffers.set(audioContext, byColor = new Map());
  if (byColor.has(color)) return byColor.get(color);
  const size = Math.round(audioContext.sampleRate * AUDIO_NOISE_SECONDS);
  const buffer = audioContext.createBuffer(1, size, audioContext.sampleRate);
  const data = buffer.getChannelData(0);
  const pink = color === 'pink' ? pinkFilter() : null;
  // (pink runs a second in first, so the loop starts settled)
  if (pink) for (let i = 0; i < audioContext.sampleRate; i++) pink(Math.random() * 2 - 1);
  for (let i = 0; i < size; i++) {
    const w = Math.random() * 2 - 1;
    data[i] = pink ? pink(w) : w;
  }
  byColor.set(color, buffer);
  return buffer;
}
