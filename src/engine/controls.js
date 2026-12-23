/**
 * A knob or a pad as a modulation source (Nick, CL-62, Dec 23):
 * `modulation cc74` follows the knob that sends CC 74, 0 to 1;
 * `modulation pad3` follows how hard pad 3 is pressed (its aftertouch,
 * or how hard it was struck until aftertouch comes), 0 while it is up.
 *
 * One constant source per name and audio context, made the first time a
 * modulation asks for it, so every note and the master chain share it.
 */

export const CONTROL_SOURCE = /^(cc|pad)(\d+)$/;

/** Whether a modulation source name is a knob or pad (cc0-cc127, pad1-pad64) */
export function isControlSource(name) {
  const m = CONTROL_SOURCE.exec(name || '');
  if (!m) return false;
  const n = Number(m[2]);
  return m[1] === 'cc' ? n >= 0 && n <= 127 : n >= 1 && n <= 64;
}

const values = new Map(); // name -> 0..1, the latest from any controller
const nodes = new WeakMap(); // AudioContext -> Map(name -> ConstantSourceNode)

/** A source's value now, 0..1 (0 until it has moved) */
export function controlLevel(name) {
  return values.get(name) ?? 0;
}

/** The node that carries a source's value in this context, or null */
export function controlNode(ctx, name) {
  if (!ctx || typeof ctx.createConstantSource !== 'function') return null;
  let map = nodes.get(ctx);
  if (!map) nodes.set(ctx, map = new Map());
  let node = map.get(name);
  if (!node) {
    node = ctx.createConstantSource();
    node.offset.value = controlLevel(name);
    node.start();
    map.set(name, node);
  }
  return node;
}

/** A controller moved: a knob's CC, or a pad's pressure (0..1) */
export function setControl(ctx, name, value) {
  const v = Math.max(0, Math.min(1, Number(value) || 0));
  values.set(name, v);
  const node = ctx && nodes.get(ctx)?.get(name);
  if (!node) return;
  const t = ctx.currentTime;
  node.offset.cancelScheduledValues(t);
  node.offset.setTargetAtTime(v, t, 0.01);
}

/** Forget every value (tests) */
export function resetControls() {
  values.clear();
}
