/**
 * Play mode: the whole window for playing. The text is hidden; what shows
 * is the controller drawing (the connected one, or the one chosen in the
 * Controller dialog), each part captioned with what the document makes it
 * do, and under it the document's knobs, pads and keys as touch controls
 * (src/ui/touch-controls.js). Touching a part of the drawing plays it too.
 * Toggled from the top bar or the command palette; Esc leaves.
 */
import { attachTouch, touchBindings, ccOf } from './touch-controls.js';
import { showDrawingIn, drawingControl, playController } from './controller-view.js';
import { messageOf } from '../controllers/spec.js';
import { targetOf } from './controller-bind.js';
import { portableOf } from '../midi-knobs.js';

const DRAG_PX = 160;

let deps = null;    // { send, getName, getStore }
let el = null;
let detach = null;
let restoreFocus = null;

export const playModeOpen = () => !!el;

// A part of the drawing, played: pads, buttons and keys press; knobs and
// faders turn as they are dragged up and down
function wireDrawing(host) {
  const held = new Map(); // pointerId -> { message, el, startY, value }

  const toMessage = (g) => {
    const k = drawingControl(g.dataset.id);
    if (!k) return null;
    if (k.kind === 'keys') return { kind: 'note', number: Number(g.dataset.note) };
    const target = targetOf(messageOf(k));
    if (!target) return null;
    if (target.kind === 'pad') return { kind: 'pad', number: target.number };
    if (target.kind === 'note') return { kind: 'note', number: target.note };
    if (target.kind === 'cc') {
      const turns = k.kind === 'knob' || k.kind === 'fader' || k.kind === 'strip';
      // A knob by its place too (knob 1, CL-69), for a document written that way
      return { kind: 'cc', number: target.number, turns, portable: portableOf(k, playController()) };
    }
    return null; // pitch bend: the hardware's own
  };

  // A cc part plays its cc, and its place if it has one (knob 1, wheel)
  const sendCC = (m, value, down) => {
    deps.send({ kind: 'cc', number: m.number, value, ...(down === undefined ? {} : { down }) });
    if (m.portable) deps.send({ kind: m.portable.word, number: m.portable.number, value });
  };

  host.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.ctl');
    if (!g) return;
    const m = toMessage(g);
    if (!m) return;
    e.preventDefault();
    try { g.setPointerCapture(e.pointerId); } catch { /* a pointer the browser no longer tracks */ }
    g.classList.add('lit');
    // A knob starts from where its variable is
    const knob = m.kind === 'cc' && touchBindings(deps.getStore()).find(i => i.kind === 'knob'
      && (m.portable ? i.word === m.portable.word && (i.place ?? null) === (m.portable.number ?? null) : !i.word && i.number === m.number));
    const start = knob ? ccOf(knob.fraction) : 64;
    held.set(e.pointerId, { m, g, startY: e.clientY, start, value: start });
    if (m.kind === 'cc' && !m.turns) sendCC(m, 127, true);
    else if (m.kind !== 'cc') deps.send({ kind: m.kind, number: m.number, down: true });
  });
  host.addEventListener('pointermove', (e) => {
    const h = held.get(e.pointerId);
    if (!h || h.m.kind !== 'cc' || !h.m.turns) return;
    const value = Math.round(Math.min(127, Math.max(0, h.start + ((h.startY - e.clientY) / DRAG_PX) * 127)));
    if (value === h.value) return;
    h.value = value;
    sendCC(h.m, value);
  });
  const up = (e) => {
    const h = held.get(e.pointerId);
    if (!h) return;
    held.delete(e.pointerId);
    h.g.classList.remove('lit');
    if (h.m.kind === 'cc' && !h.m.turns) sendCC(h.m, 0, false);
    else if (h.m.kind !== 'cc') deps.send({ kind: h.m.kind, number: h.m.number, down: false });
  };
  host.addEventListener('pointerup', up);
  host.addEventListener('pointercancel', up);
}

function onKey(e) {
  if (e.key !== 'Escape' || !el) return;
  e.preventDefault();
  e.stopPropagation();
  closePlayMode();
}

export function openPlayMode() {
  if (el || !deps) return;
  restoreFocus = document.activeElement;
  el = document.createElement('div');
  el.id = 'play-mode';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Play mode');
  el.innerHTML = `
    <div class="play-head">
      <span class="play-title">play</span>
      <span class="play-name"></span>
      <button type="button" class="play-leave" aria-label="Leave play mode (Esc)">leave</button>
    </div>
    <div class="play-body">
      <div class="play-drawing" hidden></div>
      <div class="play-touch"></div>
      <p class="play-empty" hidden>Nothing in this document is bound to a knob, pad or key yet.</p>
    </div>`;
  document.body.appendChild(el);
  document.documentElement.dataset.play = 'on';
  el.querySelector('.play-name').textContent = deps.getName?.() || '';
  el.querySelector('.play-leave').addEventListener('click', () => closePlayMode());
  const drawing = el.querySelector('.play-drawing');
  showDrawingIn(drawing);
  wireDrawing(drawing);
  const touch = el.querySelector('.play-touch');
  detach = attachTouch(touch);
  refreshPlayMode();
  document.addEventListener('keydown', onKey, true);
  el.querySelector('.play-leave').focus();
}

export function closePlayMode() {
  if (!el) return;
  detach?.();
  detach = null;
  showDrawingIn(null);
  el.remove();
  el = null;
  delete document.documentElement.dataset.play;
  document.removeEventListener('keydown', onKey, true);
  restoreFocus?.focus?.();
  restoreFocus = null;
}

export function togglePlayMode() {
  if (el) closePlayMode();
  else openPlayMode();
}

/** After a parse: the name, and whether there is anything to play */
export function refreshPlayMode() {
  if (!el) return;
  el.querySelector('.play-name').textContent = deps.getName?.() || '';
  const touch = el.querySelector('.play-touch');
  const drawing = el.querySelector('.play-drawing');
  el.querySelector('.play-empty').hidden = !!touch.children.length || !drawing.hidden;
}

/** Wire play mode to the app: { send(message), getName(), getStore() } */
export function setupPlayMode(app) {
  deps = app;
}
