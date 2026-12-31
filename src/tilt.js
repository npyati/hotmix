/**
 * How a phone is held, as the modulation sources `tilt` (side to side) and
 * `lean` (toward you or away), each -1 to 1. Three things feed them, all
 * through the engine's setControl:
 *  - a phone's browser, from its motion sensor (startTilt, below)
 *  - the iPhone app, from its own (TiltReader.swift does the same sums)
 *  - the iPhone app playing a computer: MIDI channel 16, cc 16 and 17
 * A computer has nothing to tip, so there they rest at 0.
 *
 * 0 is however the phone is held when tilt starts, or was last centred, so
 * it plays the same lying on a table or held up. 30 degrees goes all the way.
 */
import { MOTION_SOURCES } from './dsl/schemas.js';

export const TILT_CHANNEL = 16;
export const TILT_CCS = { 16: 'tilt', 17: 'lean' };
/**
 * The app controlling a computer asks whether HOT MIX hears it, with cc 119
 * on the same channel. The answer to send back, the same number on cc 118,
 * tells it so, and how long there and back takes. null for anything else.
 */
export const phoneAnswer = ([status, cc, value]) =>
  (status === (0xb0 | (TILT_CHANNEL - 1)) && cc === 119 ? [status, 118, value] : null);
const FULL = 30; // degrees from the centre to 1

/** Which of the two the text reads; not a component of its own by that name */
export function tiltSources(text, store = null) {
  return MOTION_SOURCES.filter(name =>
    new RegExp(`^\\s*modulation\\s+${name}\\b`, 'm').test(text) && !store?.getComponent?.(name));
}

/**
 * A control change as { name, value }, when it is the app's tilt: 64 is
 * the centre, exactly. null for any other. `channel` counts from 1.
 */
export function tiltFromMIDI(channel, cc, value) {
  const name = channel === TILT_CHANNEL ? TILT_CCS[cc] : null;
  return name ? { name, value: Math.max(-1, Math.min(1, (value - 64) / 63)) } : null;
}

/**
 * The browser's angles as degrees across and up the screen as it is turned
 * (0, 90, 180 or 270), null when it gave none (a computer). Up is worked
 * out all the way round, so it is as fine held upright as lying flat.
 */
export function screenAngles({ beta, gamma }, turned = 0) {
  if (typeof beta !== 'number' || typeof gamma !== 'number') return null;
  const b = beta * Math.PI / 180;
  const g = gamma * Math.PI / 180;
  // Gravity along the phone's own right, top and face
  const right = Math.cos(b) * Math.sin(g);
  const top = -Math.sin(b);
  const face = -Math.cos(b) * Math.cos(g);
  const [x, y] = {
    90: [-top, right], 180: [-right, -top], 270: [top, -right],
  }[((turned % 360) + 360) % 360] || [right, top];
  const degrees = 180 / Math.PI;
  return { x: Math.asin(Math.max(-1, Math.min(1, x))) * degrees, y: Math.atan2(y, -face) * degrees };
}

/** From one set of angles to another, as { tilt, lean } */
export function tiltBetween(from, to) {
  const part = (d) => Math.max(-1, Math.min(1, (d > 180 ? d - 360 : d < -180 ? d + 360 : d) / FULL));
  return { tilt: part(to.x - from.x), lean: part(to.y - from.y) };
}

/** Whether this is a device with something to tip: a touch screen that can report motion */
export const canTilt = (w = window) => typeof w.DeviceOrientationEvent === 'function'
  && !!w.matchMedia?.('(pointer: coarse)').matches;

/**
 * The phone browser's strip: shown while the text reads tilt, on a device
 * that can. iPhones ask permission, and only on a tap, so there it says
 * what to tap; elsewhere it starts by itself. Running, it shows where both
 * are, and a tap makes the way it's held now the centre.
 */
export function initTiltStrip(strip, { set, win = window }) {
  const asks = typeof win.DeviceOrientationEvent?.requestPermission === 'function';
  let wanted = false;
  let running = false;
  let allowed = !asks; // an iPhone asks once a visit
  let from = null;
  let turned = null;
  let shown = '';

  const say = (text) => { if (text !== shown) strip.textContent = shown = text; };
  const percent = (v) => String(Math.round(v * 100));
  function rest() {
    for (const name of MOTION_SOURCES) set(name, 0);
  }
  function moved(event) {
    const now = win.screen?.orientation?.angle ?? 0;
    const angles = screenAngles(event, now);
    if (!angles) return;
    // Turned to landscape or back: a new centre, as across is now up
    if (now !== turned) { turned = now; from = null; }
    from ??= angles;
    const at = tiltBetween(from, angles);
    for (const name of MOTION_SOURCES) set(name, at[name]);
    say(`tilt ${percent(at.tilt)} · lean ${percent(at.lean)} · tap to centre`);
  }
  function start() {
    if (running) return;
    running = true;
    from = null;
    say('tilt is on');
    win.addEventListener('deviceorientation', moved);
  }
  function stop() {
    if (!running) return;
    running = false;
    win.removeEventListener('deviceorientation', moved);
    rest();
  }
  strip.addEventListener('click', async () => {
    if (running) { from = null; return; }
    if (!allowed) {
      try { allowed = await win.DeviceOrientationEvent.requestPermission() === 'granted'; } catch (e) { allowed = false; }
      if (!allowed) { say('tilt isn\'t allowed; to change that, close this tab and open it again'); return; }
    }
    if (wanted) start();
  });
  // Out of sight: let go, as a phone put away is no longer being played
  win.document?.addEventListener('visibilitychange', () => {
    if (win.document.hidden) stop();
    else if (wanted && allowed) start();
  });

  return {
    /** The text changed: whether it reads tilt now */
    follow(uses) {
      const now = uses && canTilt(win);
      if (now === wanted) return;
      wanted = now;
      strip.hidden = !now;
      if (!now) stop();
      else if (allowed) start();
      else say('tap to use tilt');
    },
  };
}
