/**
 * Devices the document names (CL-79): `device pads = launchpad` names the
 * MIDI device whose port name contains "launchpad". A pad, MIDI key or cc
 * section with `from pads` answers only that device; one without `from`
 * answers any device, as before.
 *
 * Pure functions over the parsed store's `devices` map, so the app and the
 * tests share them.
 */

/** Does a port's name contain the device's words? (case and spacing ignored) */
export function portMatches(portName, match) {
  const name = String(portName || '').toLowerCase().replace(/\s+/g, ' ');
  const piece = String(match || '').toLowerCase().replace(/\s+/g, ' ').trim();
  return !!name && !!piece && name.includes(piece);
}

/** The names of the document's devices this port is, in the order written */
export function devicesForPort(devices, portName) {
  const names = [];
  for (const device of devices?.values?.() ?? []) {
    if (portMatches(portName, device.match)) names.push(device.name);
  }
  return names;
}

/**
 * The section a message from this port reaches: `base` is "cc_74",
 * "pad_3" or "key_c1". One written `from` the port's device wins; else the
 * one without `from`; else null.
 */
export function sectionFor(triggers, devices, base, portName) {
  for (const name of devicesForPort(devices, portName)) {
    const scope = `${base} from ${name}`;
    if (triggers?.[scope]) return scope;
  }
  return triggers?.[base] ? base : null;
}

/** The section a scope key is ("cc_74 from pads" -> "cc_74") and its device, or null */
export function splitScope(scopeKey) {
  const m = /^(.*) from (\S+)$/.exec(scopeKey);
  return m ? { base: m[1], device: m[2] } : { base: scopeKey, device: null };
}

/**
 * The values a document sends its devices (`sends cc 74 cutoff` under a
 * device): [{ device, cc, channel, value }], value 0-127. A variable is
 * scaled from its [min, max] range, as a knob sweeping it would be; one
 * of choices by which choice it is.
 */
export function ccSends(devices, store) {
  const out = [];
  for (const device of devices?.values?.() ?? []) {
    for (const send of device.sends || []) {
      const value = sendValue(send.value, store);
      if (value === null) continue;
      out.push({ device: device.name, cc: send.cc, channel: send.channel ?? 1, value });
    }
  }
  return out;
}

function sendValue(value, store) {
  if (typeof value === 'number') return clamp(Math.round(value));
  const meta = store?.getVariableMetadata?.(value);
  if (!meta) return null;
  if (meta.choices?.length) {
    const i = meta.choices.indexOf(meta.value);
    if (i < 0) return null;
    return meta.choices.length === 1 ? 0 : clamp(Math.round(i * 127 / (meta.choices.length - 1)));
  }
  const v = typeof meta.value === 'number' ? meta.value : Number(meta.value);
  if (!Number.isFinite(v)) return null;
  const { min, max } = meta;
  if (min != null && max != null && max > min) return clamp(Math.round((v - min) / (max - min) * 127));
  return clamp(Math.round(v));
}

const clamp = (n) => Math.max(0, Math.min(127, n));
