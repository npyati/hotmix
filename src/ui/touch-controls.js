/**
 * On-screen controls for the document's bindings: every `knob N`,
 * `slider N`, `wheel` or `cc N` that controls a variable gets a knob, every `cc N` that holds a chord or taps
 * a variable a button, every `pad N` a pad and every MIDI key section
 * (`key c1`, or a `note c4` with a chord) a key. Clicking or touching one
 * does what the hardware part would, so a shared device plays with no
 * hardware and on a phone.
 *
 * Read from the parsed store, like the panel: nothing here is written by
 * hand, and the controls change when the text does. Play mode
 * (src/ui/play-mode.js) draws the same controls at full size.
 */
import './touch.css';
import { noteName, bindingOf } from './controller-bind.js';

const NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const MIDI_KEY = /^key_([a-g]#?)(-?\d)$/;
const NOTE_KEY = /^note_([a-g]#?)(-?\d)$/;
const CC = /^cc_(\d+)$/;
// Controls by their place (CL-69): knob_1, slider_2, wheel
const PORTABLE = /^(knob|slider)_(\d+)$|^(wheel)$/;
const PORTABLE_ORDER = { knob: 0, slider: 1000, wheel: 2000 };
const PAD = /^pad_(\d+)$/;

const plain = (v) => (v && typeof v === 'object' && 'value' in v ? v.value : v);

/** A note name as HOT MIX writes it (c4, f#-1) as a MIDI number, or null */
export function noteNumber(pitch, octave) {
  const i = NAMES.indexOf(pitch);
  const n = i + (Number(octave) + 1) * 12;
  return i < 0 || n < 0 || n > 127 ? null : n;
}

/** Where a variable sits in its range, 0 to 1 (null when it has none) */
export function variableFraction(meta) {
  if (!meta) return null;
  if (meta.choices?.length) {
    const at = meta.choices.indexOf(meta.value);
    return meta.choices.length > 1 ? Math.max(0, at) / (meta.choices.length - 1) : 0;
  }
  if (typeof meta.value !== 'number') return null;
  const min = meta.min ?? 0;
  const max = meta.max ?? 100;
  return max > min ? Math.min(1, Math.max(0, (meta.value - min) / (max - min))) : 0;
}

/** What a held section does, in a word or two: its chord and mode, else what it taps */
function heldLabel(store, scope) {
  const chord = plain(store.getTriggerAttribute(scope, 'chord'));
  const mode = plain(store.getTriggerAttribute(scope, 'mode'));
  const words = [chord && chord !== 'none' ? chord : '', mode || ''].filter(Boolean);
  if (words.length) return words.join(' ');
  const attrs = store.components?.triggers?.[scope]?.attributes || {};
  const tap = plain(attrs.cycles) || plain(attrs.sets);
  if (tap) return String(tap);
  // What a pad does to the loop, the mix or the scene (CL-62)
  const said = (word, value) => {
    const v = plain(value);
    if (v === undefined || v === null || v === false) return '';
    return v === true || v === '' ? word : `${word} ${Array.isArray(v) ? v.join(' ') : v}`;
  };
  return [
    said('starts', attrs.starts), said('stops', attrs.stops), said('goes to', attrs.goes),
    said('scene', attrs.scene), said('turns', attrs.turns), said('adds', attrs.adds),
    said('octave', attrs.octave), said('voicing', attrs.voicing),
  ].filter(Boolean)[0] || '';
}

/**
 * Every binding in the document that a hand can play, in a stable order:
 * knobs (by place, then by cc), then buttons, pads and keys.
 * [{ kind: 'knob' | 'button' | 'pad' | 'key', id, number, scope, name, label,
 *    fraction (knobs: 0-1 or null) }]
 * A knob's `number` is its cc; a button's its cc; a pad's its pad number;
 * a key's its MIDI note.
 */
export function touchBindings(store) {
  const triggers = store?.components?.triggers || {};
  const knobs = [];
  const buttons = [];
  const pads = [];
  const keys = [];
  for (const scope of Object.keys(triggers)) {
    // A section written `from <device>` (CL-79) plays as that device would
    const fromMatch = / from (\S+)$/.exec(scope);
    const device = fromMatch ? fromMatch[1] : null;
    const base = fromMatch ? scope.slice(0, fromMatch.index) : scope;
    const tag = device ? `@${device}` : '';
    const named = (name) => (device ? `${name} · ${device}` : name);
    let m;
    if ((m = PORTABLE.exec(base))) {
      const word = m[1] || m[3];
      const place = m[2] ? Number(m[2]) : null;
      const name = place === null ? word : `${word} ${place}`;
      const id = `${word}${place === null ? '' : `-${place}`}${tag}`;
      // A knob's number orders knobs: by place, sliders after knobs, the wheel last
      const number = PORTABLE_ORDER[word] + (place ?? 0);
      const variable = plain(store.getTriggerAttribute(scope, 'controls'));
      if (variable) {
        const meta = store.getVariableMetadata?.(variable) || null;
        knobs.push({ kind: 'knob', word, place, id, number, device, scope, name: named(name), label: String(variable), fraction: variableFraction(meta) });
      } else {
        const label = heldLabel(store, scope);
        if (label || store.holdsSettings?.(scope)) buttons.push({ kind: 'button', word, place, id, number, device, scope, name: named(name), label });
      }
    } else if ((m = CC.exec(base))) {
      const cc = Number(m[1]);
      if (cc > 127) continue;
      const variable = plain(store.getTriggerAttribute(scope, 'controls'));
      if (variable) {
        const meta = store.getVariableMetadata?.(variable) || null;
        knobs.push({ kind: 'knob', id: `cc-${cc}${tag}`, number: cc, device, scope, name: named(`cc ${cc}`), label: String(variable), fraction: variableFraction(meta) });
      } else {
        const label = heldLabel(store, scope);
        const holds = label || store.holdsSettings?.(scope);
        if (holds) buttons.push({ kind: 'button', id: `cc-${cc}${tag}`, number: cc, device, scope, name: named(`cc ${cc}`), label });
      }
    } else if ((m = PAD.exec(base))) {
      const pad = Number(m[1]);
      pads.push({ kind: 'pad', id: `pad-${pad}${tag}`, number: pad, device, scope, name: named(`pad ${pad}`), label: heldLabel(store, scope) });
    } else if ((m = MIDI_KEY.exec(base))) {
      const note = noteNumber(m[1], m[2]);
      if (note !== null) keys.push({ kind: 'key', id: `key-${note}${tag}`, number: note, device, scope, name: named(noteName(note)), label: heldLabel(store, scope) });
    } else if (!device && (m = NOTE_KEY.exec(base))) {
      // A note with a chord of its own plays that chord, as the drawing binds keys
      const note = noteNumber(m[1], m[2]);
      if (note === null) continue;
      const binding = bindingOf({ kind: 'note', note, scopeKey: scope }, store);
      if (binding.label && !keys.some(k => k.number === note)) {
        keys.push({ kind: 'key', id: `key-${note}`, number: note, scope, name: noteName(note), label: binding.label });
      }
    }
  }
  // Knobs by their place come before knobs by cc number
  const by = (a, b) => (!!b.word - !!a.word) || a.number - b.number;
  return [...knobs.sort(by), ...buttons.sort(by), ...pads.sort(by), ...keys.sort(by)];
}

/** A knob's cc value (0-127) from its place in its variable's range */
export const ccOf = (fraction) => Math.round(Math.min(1, Math.max(0, fraction ?? 0)) * 127);

/** The message a press or a turn sends: { kind: 'cc' | 'knob' | 'slider' | 'wheel' | 'pad' | 'note', number, down, value } */
export function messageFor(item, { down = true, value } = {}) {
  const from = item.device ? { device: item.device } : {};
  // A control by its place: { kind: 'knob' | 'slider' | 'wheel', number, value }
  if (item.word) {
    const v = item.kind === 'knob' ? Math.round(value) : (down ? 127 : 0);
    return { kind: item.word, number: item.place, value: v, ...(item.kind === 'button' ? { down } : {}), ...from };
  }
  if (item.kind === 'knob') return { kind: 'cc', number: item.number, value: Math.round(value), ...from };
  if (item.kind === 'button') return { kind: 'cc', number: item.number, value: down ? 127 : 0, down, ...from };
  if (item.kind === 'pad') return { kind: 'pad', number: item.number, down, ...from };
  return { kind: 'note', number: item.number, down, ...from };
}

// ---------------------------------------------------------------------------
// On screen

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DRAG_PX = 160; // a knob's whole travel, dragged up or down

let deps = null;      // { getStore, send, getColors }
const hosts = new Set();
const turning = new Map(); // knob id -> cc value while a drag holds it

function colorOf(item) {
  return deps?.getColors?.().get(`trigger:${item.scope}`)?.css || '';
}

function itemHTML(item) {
  const color = colorOf(item);
  const style = color ? ` style="--sec:${esc(color)}"` : '';
  const caption = item.label ? `<span class="touch-label">${esc(item.label)}</span>` : '';
  if (item.kind === 'knob') {
    const value = turning.has(item.id) ? turning.get(item.id) : ccOf(item.fraction);
    const angle = -135 + (value / 127) * 270;
    return `<button type="button" class="touch touch-knob" data-touch="${esc(item.id)}"${style} role="slider" aria-label="${esc(`${item.name}, ${item.label}`)}" aria-valuemin="0" aria-valuemax="127" aria-valuenow="${value}">
      <span class="touch-dial" style="--turn:${angle}deg" aria-hidden="true"></span>
      ${caption}<span class="touch-name">${esc(item.name)}</span></button>`;
  }
  return `<button type="button" class="touch touch-${item.kind}" data-touch="${esc(item.id)}"${style} aria-label="${esc(`${item.name}${item.label ? `, ${item.label}` : ''}`)}">
    <span class="touch-name">${esc(item.name)}</span>${caption}</button>`;
}

/** The controls as HTML, in groups (knobs and buttons, then pads, then keys) */
export function touchHTML(items) {
  const groups = [
    items.filter(i => i.kind === 'knob' || i.kind === 'button'),
    items.filter(i => i.kind === 'pad'),
    items.filter(i => i.kind === 'key'),
  ].filter(g => g.length);
  return groups.map(g => `<div class="touch-group touch-group-${g[0].kind}">${g.map(itemHTML).join('')}</div>`).join('');
}

function itemsNow() {
  return deps ? touchBindings(deps.getStore()) : [];
}

function paint(host) {
  const items = itemsNow();
  // A control with focus keeps it across the redraw (arrow keys turn knobs)
  const focused = host.contains(document.activeElement) ? document.activeElement.closest('[data-touch]')?.dataset.touch : null;
  host.innerHTML = touchHTML(items);
  if (host.id === 'touch-controls') host.hidden = !items.length;
  if (focused) host.querySelector(`[data-touch="${CSS.escape(focused)}"]`)?.focus();
}

function itemFor(el) {
  const id = el?.closest?.('[data-touch]')?.dataset.touch;
  return id ? itemsNow().find(i => i.id === id) || null : null;
}

/** Make `host` show the controls and play them; returns a function that detaches it */
export function attachTouch(host) {
  hosts.add(host);
  const held = new Map(); // pointerId -> { item, el, startY, startValue }

  const press = (item, down) => deps?.send(messageFor(item, { down }));
  const onDown = (e) => {
    const el = e.target.closest('[data-touch]');
    const item = itemFor(el);
    if (!item) return;
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks */ }
    el.classList.add('down');
    const startValue = item.kind === 'knob' ? (turning.get(item.id) ?? ccOf(item.fraction)) : 0;
    held.set(e.pointerId, { item, el, startY: e.clientY, startValue });
    if (item.kind !== 'knob') press(item, true);
  };
  const onMove = (e) => {
    const h = held.get(e.pointerId);
    if (!h || h.item.kind !== 'knob') return;
    const value = Math.round(Math.min(127, Math.max(0, h.startValue + ((h.startY - e.clientY) / DRAG_PX) * 127)));
    if (value === turning.get(h.item.id)) return;
    turning.set(h.item.id, value);
    const dial = h.el.querySelector('.touch-dial');
    if (dial) dial.style.setProperty('--turn', `${-135 + (value / 127) * 270}deg`);
    h.el.setAttribute('aria-valuenow', String(value));
    deps?.send(messageFor(h.item, { value }));
  };
  const onUp = (e) => {
    const h = held.get(e.pointerId);
    if (!h) return;
    held.delete(e.pointerId);
    h.el.classList.remove('down');
    if (h.item.kind === 'knob') turning.delete(h.item.id);
    else press(h.item, false);
  };
  // Keys for the knobs (arrows) and the rest (Enter or Space, held)
  const onKey = (e) => {
    const item = itemFor(e.target);
    if (!item) return;
    if (item.kind === 'knob') {
      const step = { ArrowUp: 4, ArrowRight: 4, ArrowDown: -4, ArrowLeft: -4, PageUp: 16, PageDown: -16 }[e.key];
      if (step === undefined) return;
      e.preventDefault();
      deps?.send(messageFor(item, { value: Math.min(127, Math.max(0, ccOf(item.fraction) + step)) }));
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.type === 'keydown' && !e.repeat) press(item, true);
    if (e.type === 'keyup') press(item, false);
  };

  host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerup', onUp);
  host.addEventListener('pointercancel', onUp);
  host.addEventListener('keydown', onKey);
  host.addEventListener('keyup', onKey);
  host.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-touch]')) e.preventDefault(); });
  paint(host);
  return () => {
    hosts.delete(host);
    for (const h of held.values()) if (h.item.kind !== 'knob') press(h.item, false);
    held.clear();
  };
}

/** Redraw every host after the document changed (a drag keeps its own knob) */
export function refreshTouchControls() {
  for (const host of hosts) {
    // A host mid-press keeps its buttons; only the knobs' values move
    if (host.querySelector('.touch.down')) {
      for (const item of itemsNow()) {
        if (item.kind !== 'knob' || turning.has(item.id)) continue;
        const el = host.querySelector(`[data-touch="${item.id}"] .touch-dial`);
        el?.style.setProperty('--turn', `${-135 + (ccOf(item.fraction) / 127) * 270}deg`);
      }
      continue;
    }
    paint(host);
  }
}

/** Wire the controls to the app: { getStore, send(message), getColors } */
export function setupTouchControls(app) {
  deps = app;
  const bar = document.getElementById('touch-controls');
  if (bar) attachTouch(bar);
}
