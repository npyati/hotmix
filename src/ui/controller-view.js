/**
 * The controller drawing: the connected MIDI controller (or any drawn one)
 * as a flat line drawing. Parts already bound in the document take their
 * section's colour; clicking a part opens a small picker that writes the
 * binding into the text (`cc 74`, `pad 3`, `note c4`, master `bend`), so
 * the document stays the source of truth.
 *
 * While it's open, moving a physical control lights it up. A knob whose
 * picker is open learns the cc it really sends, kept in this browser, for
 * controllers set up differently from the factory.
 *
 * With more than one device connected, a click writes which device the
 * part is from (`from pads`, and a `device pads = launchpad` line if the
 * document has none for it), so each device can drive its own things.
 *
 * Drawings are data (src/controllers/); this file never special-cases one.
 */
import './controller.css';
import { CONTROLLERS, matchController, genericController, withLearned, GENERIC_ID } from '../controllers/index.js';
import { messageOf, keyGeometry, controlMatches, readMessage } from '../controllers/spec.js';
import {
  targetOf, portableTarget, bindingOf, noteName, setAttribute, setPlayMode, removeSection, addVariable, wireSetting,
  freeName, ccChoices, QUICK_CHORDS, BEND_RANGES, fromDevice, addDevice, deviceFor, sectionBounds,
} from './controller-bind.js';
import { devicesForPort } from '../midi-devices.js';
import { mergeUpdate } from '../editor/doc-merge.js';
import { holdFocus } from './dialog.js';
import { learnedPads, saveLearnedPads, learnedKnobs, saveLearnedKnobs } from '../midi-inputs.js';
import { getPref, setPref } from '../prefs.js';
import { learnPad } from '../midi-pads.js';
import { portableOf, learnPortable } from '../midi-knobs.js';

const SPEC_URL = 'https://github.com/npyati/hotmix/blob/main/src/controllers/README.md';
const CHORD_ABBR = {
  major: 'maj', minor: 'min', diminished: 'dim', augmented: 'aug', major7: 'maj7', minor7: 'm7',
  dominant7: '7', minor7b5: 'm7b5', diminished7: 'dim7', sus4: 'sus4', sus2: 'sus2', add9: 'add9',
};

let deps = null;            // { getView, getStore, getSourceMap, getColors }
let devices = [];           // connected input port names
let devicesOff = new Set(); // of those, the ones turned off
let learningPads = false;   // the next notes become pad 1, 2... for their device
let learningKnobs = null;   // 'knob' | 'slider': the next ccs become knob 1, 2... for their device
let chosenId = null;        // a drawing picked in the view (null: follow the device)
let bank = null;
let dialog = null;
let release = null;
let picker = null;          // { controlId, note } of the open picker
let playHost = null;        // play mode's drawing (src/ui/play-mode.js), when it's open
let status = '';
const lit = new Map();      // 'id' or 'keys:60' -> timeout | true (held)
const seen = { ccs: new Set(), pads: new Set() };

function loadLearned() {
  return getPref('controllerLearned');
}
function saveLearned(all) {
  setPref('controllerLearned', all);
}

const devicesOn = () => devices.filter(n => !devicesOff.has(n));

/** The first device that's on and has no drawing: pads learned on the generic drawing are its */
function undrawnDevice() {
  return devicesOn().find(n => !matchController(n)) || '';
}

/** The drawing on show: a chosen one, else the connected device's, else generic or the first */
export function currentController() {
  let base = null;
  if (chosenId === GENERIC_ID) base = null;
  else if (chosenId) base = CONTROLLERS.find(c => c.id === chosenId) || null;
  else {
    for (const name of devicesOn()) { base = matchController(name); if (base) break; }
    if (!base && !devices.length) base = CONTROLLERS[0];
  }
  if (!base) {
    const device = undrawnDevice();
    return genericController({ ccs: [...seen.ccs], pads: [...seen.pads], learnedPads: learnedPads(device), learnedKnobs: device ? learnedKnobs(device) : null });
  }
  return withLearned(base, loadLearned()[base.id]);
}

// ---------------------------------------------------------------------------
// Drawing

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const r1 = (n) => Math.round(n * 10) / 10;

function colorOf(binding) {
  if (!binding.bound || !binding.scopeKey) return null;
  return deps.getColors().get(`trigger:${binding.scopeKey}`)?.css || 'var(--accent)';
}

function bindingFor(message, control = null) {
  return bindingOf(deviceTarget(partTarget(message, control)).target, deps.getStore());
}

/**
 * The section a part drives: a knob, slider or mod strip by its place
 * (`knob 1`, CL-69) when the drawing can say which it is, else by its
 * message (`cc 64`, `pad 3`, `note c4`)
 */
function partTarget(message, control) {
  const portable = control ? portableOf(control, currentController()) : null;
  return portable ? portableTarget(portable, control.cc) : targetOf(message);
}

/** The port the drawing on show is for: the connected device it matched, or '' */
function drawingPort() {
  const controller = currentController();
  if (controller.id === GENERIC_ID) return undrawnDevice();
  return devicesOn().find(n => matchController(n)?.id === controller.id) || '';
}

/**
 * The target as this drawing's device has it (CL-79): its own section
 * (`from pads`) when the document has one, or when more than one device
 * is connected, so a click binds this device only. `create` is the device
 * line to add first when the document doesn't name the device yet.
 */
function deviceTarget(target) {
  // (a key writes a note section, which every device plays)
  if (!target || !['cc', 'pad'].includes(target.kind)) return { target, create: null };
  const store = deps.getStore();
  const port = drawingPort();
  const devices = store?.devices || new Map();
  const named = port ? devicesForPort(devices, port)[0] : null;
  const triggers = store?.components?.triggers || {};
  if (named && triggers[`${target.scopeKey} from ${named}`]) return { target: fromDevice(target, named), create: null };
  if (!port || devicesOn().length < 2) return { target: fromDevice(target, null), create: null };
  if (named) return { target: fromDevice(target, named), create: null };
  const wanted = deviceFor(port, matchController(port));
  const name = freeName(wanted.name, new Set(devices.keys()));
  return { target: fromDevice(target, name), create: { name, match: wanted.match } };
}

/** The knobs and sliders the document names by place: [{ word, number }], highest first */
function portableWanted() {
  const triggers = deps.getStore()?.components?.triggers || {};
  const most = { knob: 0, slider: 0 };
  for (const scope of Object.keys(triggers)) {
    const m = /^(knob|slider)_(\d+)/.exec(scope);
    if (m) most[m[1]] = Math.max(most[m[1]], Number(m[2]));
  }
  return Object.entries(most).filter(([, n]) => n).map(([word, number]) => ({ word, number }));
}

function styleFor(color) {
  return color ? ` style="--sec:${esc(color)}"` : '';
}

function knobAngle(binding) {
  if (!binding.bound || !binding.value) return -135;
  const meta = deps.getStore().getVariableMetadata?.(binding.value);
  if (!meta || typeof meta.value !== 'number') return -135;
  const min = meta.min ?? 0;
  const max = meta.max ?? 100;
  const f = max > min ? Math.min(1, Math.max(0, (meta.value - min) / (max - min))) : 0;
  return -135 + f * 270;
}

/** How much bigger than usual the drawing's lettering is, set by drawingSVG */
let lettering = 1;

function drawControl(k) {
  const cls = (extra = '') => `ctl ctl-${k.kind}${extra}${picker?.controlId === k.id && picker.note === undefined ? ' picked' : ''}${lit.has(k.id) ? ' lit' : ''}`;
  if (k.kind === 'keys') return drawKeys(k);
  const message = messageOf(k);
  const binding = bindingFor(message, k);
  const color = colorOf(binding);
  const bound = color ? ' bound' : '';
  const portable = portableOf(k, currentController());
  const name = portable ? '' : message.type === 'cc' ? `cc ${message.number}` : '';
  const caption = binding.label || name;
  const attrs = `data-id="${esc(k.id)}"${styleFor(color)} role="button" tabindex="0" aria-label="${esc(`${k.kind} ${k.label || k.id}${caption ? `, ${caption}` : ''}`)}"`;
  const { x, y, w, h } = k;
  const cx = x + w / 2;
  const cy = y + h / 2;

  if (k.kind === 'knob') {
    const r = Math.min(w, h) / 2;
    const a = (knobAngle(binding) - 90) * Math.PI / 180;
    return `<g class="${cls(bound)}" ${attrs}>
      <circle class="ctl-hit" cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}"/>
      <line class="ctl-mark" x1="${r1(cx + Math.cos(a) * r * 0.35)}" y1="${r1(cy + Math.sin(a) * r * 0.35)}" x2="${r1(cx + Math.cos(a) * r * 0.9)}" y2="${r1(cy + Math.sin(a) * r * 0.9)}"/>
      ${k.label ? `<text class="ctl-num" x="${r1(cx)}" y="${r1(cy + 1.4 * lettering)}">${esc(k.label)}</text>` : ''}
      <text class="ctl-caption" x="${r1(cx)}" y="${r1(y + h + 5 * lettering)}">${esc(caption)}</text>
    </g>`;
  }
  if (k.kind === 'strip' || k.kind === 'fader') {
    const vertical = h >= w;
    const inner = vertical
      ? `<text class="ctl-caption" transform="translate(${r1(cx + 1.4 * lettering)} ${r1(cy)}) rotate(-90)">${esc(binding.label || name)}</text>`
      : `<text class="ctl-caption" x="${r1(cx)}" y="${r1(cy + 1.4 * lettering)}">${esc(binding.label || name)}</text>`;
    return `<g class="${cls(bound)}" ${attrs}>
      <rect class="ctl-hit" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/>
      ${inner}
      ${k.label ? `<text class="ctl-name" x="${r1(cx)}" y="${r1(y + h + 5 * lettering)}">${esc(k.label)}</text>` : ''}
    </g>`;
  }
  // pad, button, pedal: a box, its name in the corner, what it does in the middle
  const corner = k.kind === 'pad';
  return `<g class="${cls(bound)}" ${attrs}>
    <rect class="ctl-hit" x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/>
    ${k.label ? (corner
      ? `<text class="ctl-num ctl-corner" x="${r1(x + 2)}" y="${r1(y + 5 * lettering)}">${esc(k.label)}</text>`
      : `<text class="ctl-name" x="${r1(cx)}" y="${r1(cy + (binding.bound ? -0.6 : 1.4) * lettering)}">${esc(k.label)}</text>`) : ''}
    ${corner && binding.label ? `<text class="ctl-caption" x="${r1(cx)}" y="${r1(cy + 2.5)}">${esc(abbr(binding.label))}</text>` : ''}
    ${!corner && binding.bound ? `<text class="ctl-caption" x="${r1(cx)}" y="${r1(cy + 4)}">${esc(binding.label)}</text>` : ''}
  </g>`;
}

const abbr = (label) => label.split(' ').map(w => CHORD_ABBR[w] || w).join(' ');

function drawKeys(k) {
  const parts = [];
  for (const key of keyGeometry(k)) {
    const message = { type: 'note', number: key.note, channel: k.channel ?? 1 };
    const binding = bindingFor(message);
    const color = colorOf(binding);
    const id = `keys:${key.note}`;
    const cls = `ctl ctl-key ${key.white ? 'white' : 'black'}${color ? ' bound' : ''}${lit.has(id) ? ' lit' : ''}${picker?.controlId === k.id && picker.note === key.note ? ' picked' : ''}`;
    const name = noteName(key.note);
    const label = key.white && (key.note % 12 === 0 || binding.label)
      ? `<text class="ctl-caption" x="${r1(key.x + key.w / 2)}" y="${r1(key.y + key.h - 4)}">${esc(binding.label ? abbr(binding.label) : name)}</text>`
      : '';
    parts.push(`<g class="${cls}" data-id="${esc(k.id)}" data-note="${key.note}"${styleFor(color)} role="button" tabindex="-1" aria-label="${esc(`key ${name}${binding.label ? `, ${binding.label}` : ''}`)}">
      <rect class="ctl-hit" x="${r1(key.x)}" y="${r1(key.y)}" width="${r1(key.w)}" height="${r1(key.h)}"/>${label}</g>`);
  }
  return parts.join('');
}

export function drawingSVG(controller) {
  const shown = controller.controls.filter(k => !k.bank || k.bank === (bank || controller.banks?.[0]?.id));
  // Lettering is sized in millimetres for a 355 mm controller; a wider one
  // is drawn smaller, so its lettering grows to stay the same size on screen
  const scale = lettering = Math.max(1, controller.width / 355);
  // A name under a control at the bottom edge gets room below the outline
  const under = shown.filter(k => k.label && ['knob', 'strip', 'fader'].includes(k.kind)).map(k => k.y + k.h + 6 * scale);
  const bottom = Math.max(controller.height + 2, ...under);
  return `<svg class="ctl-svg" style="--ctl-scale:${scale.toFixed(2)}" viewBox="-2 -2 ${controller.width + 4} ${r1(bottom + 2)}" xmlns="http://www.w3.org/2000/svg">
    <rect class="ctl-body" x="0" y="0" width="${controller.width}" height="${controller.height}"/>
    ${shown.map(drawControl).join('')}
  </svg>`;
}

// ---------------------------------------------------------------------------
// The dialog

function deviceLine(controller) {
  if (!devices.length) {
    return controller.id === GENERIC_ID
      ? 'No MIDI controller connected. Connect one and move its knobs to add them here.'
      : 'No MIDI controller connected: this is how it would map.';
  }
  const names = devicesOn().join(', ') || 'every input is off';
  if (controller.id === GENERIC_ID && !chosenId) {
    const wants = portableWanted();
    const device = undrawnDevice();
    const missing = wants.find(w => (learnedKnobs(device)[`${w.word}s`].length < w.number));
    const ask = missing ? ` This instrument uses ${missing.word} ${missing.number}: choose learn ${missing.word}s, then move ${missing.word} 1, ${missing.word} 2… in order.` : '';
    return `${names} isn't drawn yet: move its knobs and pads to add them here, or <a href="${SPEC_URL}" target="_blank" rel="noopener">draw it for everyone</a>.${esc(ask)}`;
  }
  return `connected: ${esc(names)}`;
}

// Each connected input, on or off; and on the generic drawing, learning pads
function inputsHTML(controller) {
  if (!devices.length) return '';
  const toggles = devices.map(name => {
    const on = !devicesOff.has(name);
    return `<button type="button" data-input="${esc(name)}" aria-pressed="${on}" title="${on ? 'heard: click to ignore it' : 'ignored: click to hear it'}">${esc(name)} <span class="ctl-detail">${on ? 'on' : 'off'}</span></button>`;
  });
  const parts = [`<span>${devices.length > 1 ? 'inputs' : 'input'}</span>`, ...toggles];
  const device = undrawnDevice();
  if (controller.id === GENERIC_ID && device) {
    const count = learnedPads(device).length;
    parts.push(`<button type="button" data-pads="learn" aria-pressed="${learningPads}">${learningPads ? 'done learning pads' : 'learn pads'}</button>`);
    if (count && !learningPads) parts.push(`<button type="button" data-pads="forget">forget ${count === 1 ? 'its pad' : `its ${count} pads`}</button>`);
    // Knobs and sliders by their place (CL-69): move knob 1, then 2...
    for (const word of ['knob', 'slider']) {
      const on = learningKnobs === word;
      parts.push(`<button type="button" data-knobs="${word}" aria-pressed="${on}">${on ? `done learning ${word}s` : `learn ${word}s`}</button>`);
    }
    const k = learnedKnobs(device);
    const n = k.knobs.length + k.sliders.length;
    if (n && !learningKnobs) parts.push(`<button type="button" data-knobs="forget">forget its ${n === 1 ? 'knob' : `${n} knobs and sliders`}</button>`);
  }
  return parts.join(' ');
}

function render() {
  if (!dialog) return;
  const controller = currentController();
  if (bank && !controller.banks?.some(b => b.id === bank)) bank = null;
  dialog.querySelector('.ctl-device').innerHTML = deviceLine(controller);
  dialog.querySelector('.ctl-inputs').innerHTML = inputsHTML(controller);
  const select = dialog.querySelector('.ctl-choose');
  select.value = controller.id === GENERIC_ID ? GENERIC_ID : controller.id;
  const banks = dialog.querySelector('.ctl-banks');
  banks.innerHTML = (controller.banks || []).map(b => `<button type="button" data-bank="${esc(b.id)}" aria-pressed="${(bank || controller.banks[0].id) === b.id}">${esc(b.label)}</button>`).join('');
  dialog.querySelector('.ctl-drawing').innerHTML = drawingSVG(controller);
  dialog.querySelector('.ctl-status').textContent = status;
}

// ---------------------------------------------------------------------------
// Play mode's drawing: the connected controller's (or the one chosen in the
// dialog), with what each part does; play mode plays it

/** The drawing play mode shows, or null: none is connected or chosen */
export function playController() {
  const connected = devicesOn().some(n => matchController(n));
  if (!connected && (!chosenId || chosenId === GENERIC_ID)) return null;
  const c = currentController();
  return c.id === GENERIC_ID ? null : c;
}

function renderPlay() {
  if (!playHost) return;
  const c = playController();
  if (c && bank && !c.banks?.some(b => b.id === bank)) bank = null;
  const banks = (c?.banks || []).map(b => `<button type="button" data-bank="${esc(b.id)}" aria-pressed="${(bank || c.banks[0].id) === b.id}">${esc(b.label)}</button>`).join('');
  playHost.innerHTML = c
    ? `<p class="play-drawing-name">${esc(`${c.maker} ${c.name}`)}${banks ? ` <span class="ctl-banks">${banks}</span>` : ''}</p>${drawingSVG(c)}`
    : '';
  playHost.hidden = !c;
  paintLit();
}

/** Show the drawing in `el` (null: stop); a bank button there switches the bank */
export function showDrawingIn(el) {
  if (playHost === el) return;
  playHost = el;
  if (!el) return;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-bank]');
    if (!b) return;
    bank = b.dataset.bank;
    renderPlay();
  });
  renderPlay();
}

/** A part of the drawing play mode shows, by id */
export function drawingControl(id) {
  return playController()?.controls.find(k => k.id === id) || null;
}

/** Re-draw after the document changed (called by the app after each parse) */
export function refreshController() {
  renderPlay();
  if (!dialog) return;
  render();
  if (picker) renderPicker();
}

export function closeController({ restore = true } = {}) {
  if (!dialog) return;
  dialog.remove();
  dialog = null;
  picker = null;
  learningPads = false;
  learningKnobs = null;
  status = '';
  document.removeEventListener('keydown', onKey, true);
  release?.({ restore });
  release = null;
}

function onKey(e) {
  if (e.key !== 'Escape' || !dialog) return;
  e.stopPropagation();
  if (picker) { closePicker(); return; }
  closeController();
}

export function toggleController() {
  if (dialog) { closeController(); return; }
  openController();
}

export function openController() {
  if (dialog || !deps) return;
  dialog = document.createElement('div');
  dialog.id = 'controller';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Controller');
  dialog.innerHTML = `
    <div class="cheat-header ctl-header">
      <span>controller</span>
      <select class="ctl-choose" aria-label="Which controller to draw">
        ${CONTROLLERS.map(c => `<option value="${esc(c.id)}">${esc(`${c.maker} ${c.name}`)}</option>`).join('')}
        <option value="${GENERIC_ID}">any controller (keys, and learn the rest)</option>
      </select>
      <button class="cheat-close" aria-label="Close controller">✕</button>
    </div>
    <div class="ctl-main">
      <p class="ctl-device"></p>
      <p class="ctl-inputs"></p>
      <div class="ctl-banks"></div>
      <div class="ctl-drawing"></div>
      <p class="ctl-status" role="status" aria-live="polite"></p>
      <p class="ctl-help">Click a part to choose what it plays or moves; the choice is written into the document.</p>
    </div>`;
  document.body.appendChild(dialog);

  dialog.querySelector('.cheat-close').addEventListener('click', () => closeController());
  dialog.querySelector('.ctl-choose').addEventListener('change', (e) => {
    chosenId = e.target.value;
    bank = null;
    closePicker();
    render();
  });
  dialog.querySelector('.ctl-inputs').addEventListener('click', (e) => {
    e.stopPropagation();
    const input = e.target.closest('[data-input]');
    if (input) {
      deps.setInputOn?.(input.dataset.input, devicesOff.has(input.dataset.input));
      return;
    }
    const knobs = e.target.closest('[data-knobs]');
    if (knobs) {
      const device = undrawnDevice();
      const word = knobs.dataset.knobs;
      if (word === 'forget') {
        saveLearnedKnobs(device, null);
        status = `${device}'s knobs and sliders are forgotten.`;
      } else {
        learningKnobs = learningKnobs === word ? null : word;
        learningPads = false;
        const next = learnedKnobs(device)[`${word}s`].length + 1;
        status = learningKnobs
          ? `Move ${word} ${next} on your controller, then ${word} ${next + 1}, in order.`
          : `${learnedKnobs(device)[`${word}s`].length} ${word}s learned for ${device}, in this browser.`;
      }
      closePicker();
      render();
      return;
    }
    const pads = e.target.closest('[data-pads]');
    if (!pads) return;
    const device = undrawnDevice();
    if (pads.dataset.pads === 'forget') {
      saveLearnedPads(device, []);
      status = `${device}'s pads are forgotten: its notes play as notes.`;
    } else {
      learningPads = !learningPads;
      learningKnobs = null;
      status = learningPads
        ? 'Hit each pad on your controller, in order: the first becomes pad 1. Notes aren\'t played while learning.'
        : `${learnedPads(device).length} pads learned for ${device}, in this browser.`;
    }
    closePicker();
    render();
  });
  dialog.querySelector('.ctl-banks').addEventListener('click', (e) => {
    e.stopPropagation();
    const b = e.target.closest('[data-bank]');
    if (!b) return;
    bank = b.dataset.bank;
    closePicker();
    render();
  });
  const drawing = dialog.querySelector('.ctl-drawing');
  // Clicks here redraw what was clicked, so they stop here: the dialog's
  // outside-click check would no longer find the target inside it
  drawing.addEventListener('click', (e) => {
    e.stopPropagation();
    const g = e.target.closest('.ctl');
    if (!g) return;
    openPicker(g.dataset.id, g.dataset.note !== undefined ? Number(g.dataset.note) : undefined);
  });
  drawing.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const g = e.target.closest('.ctl');
    if (!g) return;
    e.preventDefault();
    openPicker(g.dataset.id, g.dataset.note !== undefined ? Number(g.dataset.note) : undefined);
  });
  document.addEventListener('keydown', onKey, true);
  render();
  release = holdFocus(dialog, () => closeController({ restore: false }));
}

// ---------------------------------------------------------------------------
// The picker

function closePicker() {
  picker = null;
  dialog?.querySelector('.ctl-picker')?.remove();
  if (dialog) render();
}

function openPicker(controlId, note) {
  picker = { controlId, note };
  status = '';
  render();
  renderPicker();
  dialog.querySelector('.ctl-picker button, .ctl-picker a')?.focus();
}

function controlById(id) {
  return currentController().controls.find(k => k.id === id) || null;
}

function pickerTarget() {
  const k = controlById(picker.controlId);
  if (!k) return null;
  const message = k.kind === 'keys'
    ? { type: 'note', number: picker.note, channel: k.channel ?? 1 }
    : messageOf(k);
  const { target, create } = deviceTarget(k.kind === 'keys' ? targetOf(message) : partTarget(message, k));
  return { control: k, message, target, create };
}

const button = (action, label, { value = '', current = false, detail = '' } = {}) =>
  `<button type="button" data-action="${action}" data-value="${esc(value)}"${current ? ' aria-pressed="true"' : ''}>${esc(label)}${detail ? ` <span class="ctl-detail">${esc(detail)}</span>` : ''}</button>`;

function renderPicker() {
  const found = picker && pickerTarget();
  if (!found) { closePicker(); return; }
  const { control, target } = found;
  const store = deps.getStore();
  const binding = bindingOf(target, store);
  const rows = [];
  const what = control.kind === 'keys' ? 'key' : control.kind;
  const label = control.label || '';
  const named = control.kind === 'keys' ? target.title
    : (/^\d+$/.test(label) || !label ? `${what} ${label}`.trim() : `${label} ${what}`);
  rows.push(`<p class="ctl-pick-title">${esc(named)}${target.kind !== 'note' && named !== target.title ? ` <span class="ctl-detail">${esc(target.title)}</span>` : ''}${target.from ? ` <span class="ctl-detail">from ${esc(target.from)}</span>` : ''}</p>`);

  if (target.kind === 'cc') {
    if (target.number === 64) rows.push('<p class="ctl-pick-note">holds notes while pressed; it can move a variable too</p>');
    if (binding.bound) {
      rows.push(`<p class="ctl-pick-now">controls <b>${esc(binding.label)}</b>${binding.own === false ? ' <span class="ctl-detail">from any device</span>' : ''}</p>`);
    }
    if (control.cc !== undefined && currentController().id !== GENERIC_ID) {
      rows.push('<p class="ctl-pick-note">move it on your controller to check its number; a different one is learned</p>');
    }
    const { variables, settings } = ccChoices(store, deps.getSourceMap());
    if (variables.length) {
      rows.push('<p class="ctl-pick-head">variables</p><div class="ctl-pick-list">');
      for (const v of variables) {
        const range = v.min !== null && v.max !== null ? `${v.min}–${v.max}` : '';
        rows.push(button('variable', v.name, { value: v.name, current: binding.value === v.name, detail: range }));
      }
      rows.push('</div>');
    }
    if (settings.length) {
      rows.push('<p class="ctl-pick-head">settings</p><div class="ctl-pick-list">');
      settings.forEach((s, i) => rows.push(button('setting', `${s.component} ${s.attribute}`, { value: String(i), detail: String(s.value) })));
      rows.push('</div>');
    }
    rows.push('<div class="ctl-pick-foot">');
    rows.push(button('new-variable', 'new variable'));
    if (store.components?.triggers?.[target.scopeKey]) rows.push(button('edit', `edit ${target.header}`));
    if (store.components?.triggers?.[target.scopeKey]) rows.push(button('remove', 'remove'));
    rows.push('</div>');
  } else if (target.kind === 'bend') {
    rows.push(`<p class="ctl-pick-now">bends ± ${esc(binding.value)} semitones <span class="ctl-detail">master bend</span></p>`);
    rows.push('<div class="ctl-pick-grid">');
    for (const n of BEND_RANGES) rows.push(button('bend', `± ${n}`, { value: String(n), current: Number(binding.value) === n }));
    rows.push('</div><div class="ctl-pick-foot">');
    rows.push(button('edit', 'edit master'));
    rows.push('</div>');
  } else {
    const own = store.components?.triggers?.[target.scopeKey];
    if (binding.bound && !binding.own) rows.push(`<p class="ctl-pick-note">plays ${esc(binding.label || 'as')} from <b>${esc(binding.scopeKey.replace('_', ' '))}</b></p>`);
    rows.push('<p class="ctl-pick-head">chord</p><div class="ctl-pick-grid">');
    const chord = own ? store.getTriggerAttribute(target.scopeKey, 'chord') : null;
    for (const c of QUICK_CHORDS) rows.push(button('chord', CHORD_ABBR[c] || c, { value: c, current: (chord?.value ?? chord) === c }));
    rows.push('</div>');
    if (target.kind === 'pad') {
      const mode = own ? store.playModeOf(target.scopeKey) : null;
      rows.push('<p class="ctl-pick-head">play</p><div class="ctl-pick-grid">');
      for (const m of ['chord', 'strum', 'arp']) rows.push(button('mode', m, { value: m, current: mode === m }));
      rows.push('</div>');
    }
    if (own) rows.push(`<div class="ctl-pick-foot">${button('edit', `edit ${target.header}`)}${button('remove', 'remove')}</div>`);
  }

  let el = dialog.querySelector('.ctl-picker');
  const fresh = !el;
  if (fresh) {
    el = document.createElement('div');
    el.className = 'ctl-picker';
    el.setAttribute('role', 'menu');
    el.addEventListener('click', onPick);
    dialog.querySelector('.ctl-main').appendChild(el);
  }
  el.innerHTML = rows.join('');
  placePicker(el);
}

// Beside the part, inside the drawing area
function placePicker(el) {
  const main = dialog.querySelector('.ctl-main');
  const sel = picker.note !== undefined
    ? `.ctl[data-id="${CSS.escape(picker.controlId)}"][data-note="${picker.note}"]`
    : `.ctl[data-id="${CSS.escape(picker.controlId)}"]`;
  const part = dialog.querySelector(sel);
  if (!part) return;
  const box = main.getBoundingClientRect();
  const at = part.getBoundingClientRect();
  const width = el.offsetWidth;
  let left = at.right - box.left + 8;
  if (left + width > box.width - 4) left = Math.max(4, at.left - box.left - width - 8);
  let top = at.top - box.top + main.scrollTop;
  const maxTop = main.scrollHeight - el.offsetHeight - 4;
  top = Math.max(4, Math.min(top, maxTop));
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function applyText(next) {
  const view = deps.getView();
  if (!view) return;
  const current = view.state.doc.toString();
  if (next === current) return;
  const changes = mergeUpdate(current, current, next);
  if (changes.length) view.dispatch({ changes, userEvent: 'input.controller' });
}

function goToSection(header, from) {
  const view = deps.getView();
  if (!view) return;
  const lines = view.state.doc.toString().split('\n');
  const i = sectionBounds(lines, header, from)?.start ?? -1;
  closeController({ restore: false });
  if (i >= 0) {
    const line = view.state.doc.line(i + 1);
    view.dispatch({ selection: { anchor: line.to }, scrollIntoView: true });
  }
  view.focus();
}

function onPick(e) {
  const b = e.target.closest('button[data-action]');
  if (!b) return;
  e.stopPropagation();
  const found = pickerTarget();
  if (!found) return;
  const { control, target, create } = found;
  const view = deps.getView();
  if (!view) return;
  const from = target.from;
  // A device the document doesn't name yet gets its line with the first binding
  const text = create && b.dataset.action !== 'edit' && b.dataset.action !== 'remove' && b.dataset.action !== 'bend'
    ? addDevice(view.state.doc.toString(), create.name, create.match)
    : view.state.doc.toString();
  const { action, value } = b.dataset;
  const store = deps.getStore();
  const taken = new Set(store.nameRegistry ? store.nameRegistry.keys() : []);

  if (action === 'edit') { goToSection(target.header, from); return; }
  if (action === 'remove') applyText(removeSection(text, target.header, from));
  else if (action === 'variable') applyText(setAttribute(text, target.header, 'controls', value, from));
  else if (action === 'new-variable') {
    const name = freeName(control.kind === 'keys' ? 'key' : `${control.kind}_${control.label || control.id}`, taken);
    applyText(setAttribute(addVariable(text, name, 50, 0, 100), target.header, 'controls', name, from));
    status = `${name} is new: use it in a setting, like "frequency ${name}".`;
  } else if (action === 'setting') {
    const s = ccChoices(store, deps.getSourceMap()).settings[Number(value)];
    if (!s) return;
    const name = freeName(`${s.component}_${s.attribute}`, taken);
    applyText(wireSetting(text, { cc: target.number, header: target.header, ...s, name, from }));
  } else if (action === 'bend') applyText(setAttribute(text, 'master', 'bend', Number(value)));
  else if (action === 'chord') applyText(setAttribute(text, target.header, 'chord', value, from));
  else if (action === 'mode') {
    // A pad that only changes how notes are played still needs a chord to play
    let next = setPlayMode(text, target.header, value, from);
    if (!store.getTriggerAttribute(target.scopeKey, 'chord') && value !== 'chord') next = setAttribute(next, target.header, 'chord', 'major', from);
    applyText(next);
  }
  closePicker();
}

// ---------------------------------------------------------------------------
// MIDI in: light what moved, learn a knob's real cc

function light(id, held) {
  const prev = lit.get(id);
  if (prev && prev !== true) clearTimeout(prev);
  if (held === false) lit.delete(id);
  else lit.set(id, held ? true : setTimeout(() => { lit.delete(id); paintLit(); }, 350));
  paintLit();
}

// Only the classes change, so a knob sweep doesn't redraw everything
function paintLit() {
  const parts = [dialog, playHost].filter(Boolean).flatMap(root => [...root.querySelectorAll('.ctl')]);
  for (const g of parts) {
    const id = g.dataset.note !== undefined ? `keys:${g.dataset.note}` : g.dataset.id;
    g.classList.toggle('lit', lit.has(id));
  }
}

function learn(control, cc) {
  const controller = currentController();
  const all = loadLearned();
  all[controller.id] = { ...(all[controller.id] || {}), [control.id]: cc };
  saveLearned(all);
  status = `${control.kind} ${control.label || control.id} sends cc ${cc} here: learned, in this browser.`;
  render();
  renderPicker();
}

/**
 * Every MIDI message the app receives, as raw bytes, and the input it came
 * from. Returns true when the drawing keeps it (a note hit to learn a pad),
 * so the app doesn't play it.
 */
export function controllerMIDI(data, portName = '') {
  const m = readMessage(data);
  if (!m) return false;
  if (learningPads && dialog && (m.type === 'note' || m.type === 'noteoff')) {
    if (m.type === 'note') learnPadFrom(portName || undrawnDevice(), m);
    return true;
  }
  if (learningKnobs && dialog && m.type === 'cc') {
    learnKnobFrom(portName || undrawnDevice(), m);
    return false;
  }
  const isPad = m.type === 'note' && m.channel === 10;
  const isNew = (m.type === 'cc' && !seen.ccs.has(m.number)) || (isPad && !seen.pads.has(m.number));
  if (m.type === 'cc') seen.ccs.add(m.number);
  if (isPad) seen.pads.add(m.number);
  if (!dialog && !playHost) return false;
  // The generic drawing grows a knob or pad for each new one moved
  if (isNew && currentController().id === GENERIC_ID) render();
  const fresh = currentController();
  const hits = fresh.controls.filter(k => controlMatches(k, m));
  if (!hits.length && m.type === 'cc') {
    const open = picker && controlById(picker.controlId);
    if (open && open.cc !== undefined && open.kind !== 'keys') { learn(open, m.number); return; }
    if (m.number !== 120 && m.number !== 123) {
      status = `cc ${m.number} isn't on this drawing: click the part that sent it, then move it again.`;
      const el = dialog?.querySelector('.ctl-status');
      if (el) el.textContent = status;
    }
    return false;
  }
  for (const k of hits) {
    if (k.bank && k.bank !== (bank || fresh.banks?.[0]?.id)) {
      bank = k.bank;
      render();
      renderPlay();
    }
    if (k.kind === 'keys') light(`keys:${m.number}`, m.type === 'note');
    else if (m.type === 'note' || m.type === 'noteoff') light(k.id, m.type === 'note');
    else light(k.id);
  }
  return false;
}

function learnKnobFrom(device, m) {
  if (!device || !learningKnobs) return;
  const word = learningKnobs;
  const before = learnedKnobs(device);
  const after = learnPortable(before, word, m.number);
  const list = after[`${word}s`];
  const known = list.indexOf(m.number) + 1;
  if (after !== before) {
    saveLearnedKnobs(device, after);
    status = `${word} ${known} learned: cc ${m.number}. Move ${word} ${known + 1}, or choose done.`;
    render();
  } else if (known) {
    // (a knob sends many messages as it turns: only the first one says so)
    const said = `that's ${word} ${known}. Move ${word} ${list.length + 1}, or choose done.`;
    if (status !== said && !status.startsWith(`${word} ${known} learned`)) { status = said; render(); }
  }
}

function learnPadFrom(device, m) {
  if (!device) return;
  const before = learnedPads(device);
  const after = learnPad(before, { channel: m.channel, note: m.number });
  const known = after.findIndex(p => p.note === m.number && p.channel === m.channel) + 1;
  if (after !== before) saveLearnedPads(device, after);
  status = after !== before
    ? `pad ${known} learned: note ${noteName(m.number)}, channel ${m.channel}. Hit the next one, or choose done.`
    : (known ? `that's pad ${known} already.` : 'no more pads can be learned.');
  render();
}

/** The connected input ports changed, or one was turned on or off */
export function controllerDevices(names, off = new Set()) {
  devices = names.slice();
  devicesOff = new Set(off);
  if (!undrawnDevice()) { learningPads = false; learningKnobs = null; }
  const open = document.getElementById('controller-open');
  if (open) open.hidden = !devices.length;
  if (dialog) render();
  renderPlay();
}

/** Wire the drawing to the app: where the editor, store, source map and colours are */
export function setupController(app) {
  deps = app;
  document.getElementById('controller-open')?.addEventListener('click', () => toggleController());
}
