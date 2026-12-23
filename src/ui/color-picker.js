/**
 * The any-colour picker under a colour row in the panel (after Swatch,
 * npyati.github.io/swatch). Three tracks in OKLCH: lightness, chroma and
 * hue, so equal steps look equal and turning the hue keeps the lightness.
 * Each track is painted with the colours it would give from here. Colours
 * a screen can't show are brought back in by lowering chroma, and the
 * chroma track shows where that edge is.
 *
 * Dragging previews; letting go commits (the panel writes one `color`
 * line, one undo step). Esc puts back what was there when it opened.
 */

// ---------------------------------------------------------------------------
// Colour maths: sRGB <-> OKLab <-> OKLCH (Björn Ottosson's matrices)
// ---------------------------------------------------------------------------

const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** [r, g, b] in 0..1 (may fall outside) from OKLCH (L 0..1, C, H degrees) */
export function oklchToRgb(L, C, H) {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ ** 3, m = m_ ** 3, s = s_ ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  ];
}

/** OKLCH { l, c, h } from [r, g, b] in 0..1 */
export function rgbToOklch([r, g, b]) {
  const R = toLinear(r), G = toLinear(g), B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  const C = Math.hypot(a, bb);
  let H = (Math.atan2(bb, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: H };
}

const EPS = 1e-4;
export const inGamut = rgb => rgb.every(v => v >= -EPS && v <= 1 + EPS);

/** The most chroma a screen can show at this lightness and hue */
export function maxChroma(L, H) {
  if (L <= 0 || L >= 1) return 0;
  let lo = 0, hi = 0.4;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(oklchToRgb(L, mid, H))) lo = mid; else hi = mid;
  }
  return lo;
}

/** Bring a colour into sRGB by lowering its chroma, keeping L and H */
export function toGamut(L, C, H) {
  if (inGamut(oklchToRgb(L, C, H))) return { l: L, c: C, h: H };
  return { l: L, c: Math.min(C, maxChroma(L, H)), h: H };
}

const clamp01 = v => Math.min(1, Math.max(0, v));
const hex2 = v => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');

export function rgbToHex(rgb) { return '#' + rgb.map(hex2).join(''); }

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, c => c + c) : m[1];
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
}

export function normalizeHex(hex) {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHex(rgb) : null;
}

/** The hex a screen shows for this OKLCH colour (out-of-gamut is mapped in) */
export function oklchHex(L, C, H) {
  const g = toGamut(L, C, H);
  return rgbToHex(oklchToRgb(g.l, g.c, g.h));
}

/** WCAG contrast ratio between two hex colours */
export function contrastRatio(a, b) {
  const lum = hex => {
    const rgb = hexToRgb(hex);
    if (!rgb) return 0;
    const [R, G, B] = rgb.map(toLinear);
    return 0.2126 * R + 0.7152 * G + 0.0722 * B;
  };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Below this a colour mark is hard to see on the paper (WCAG, non-text) */
export const FAINT_RATIO = 3;

/** Four lighter, the colour, four darker: lightness steps, hue held */
export function tintsAndShades({ l, c, h }) {
  const out = [];
  for (let i = 4; i >= 1; i--) out.push(l + (0.97 - l) * (i / 5));
  out.push(l);
  for (let i = 1; i <= 4; i++) out.push(l - (l - 0.12) * (i / 5));
  return out.map((L, i) => (i === 4 ? oklchHex(l, c, h) : oklchHex(L, c, h)));
}

/**
 * What a colour is written as: a palette name when it is one of the
 * palette's colours (as the page shows them now), otherwise its hex
 * @param {string} hex
 * @param {Record<string,string>} palette name -> hex
 */
export function colourWord(hex, palette = {}) {
  const h = normalizeHex(hex);
  if (!h) return hex;
  for (const [name, value] of Object.entries(palette)) {
    if (normalizeHex(value) === h) return name;
  }
  return h;
}

// ---------------------------------------------------------------------------
// The picker
// ---------------------------------------------------------------------------

const TRACKS = [
  { key: 'l', label: 'lightness', short: 'L', min: 0, max: 100, step: 1, big: 10, show: v => `${Math.round(v)}` },
  { key: 'c', label: 'chroma', short: 'C', min: 0, max: 37, step: 0.5, big: 5, show: v => (v / 100).toFixed(3) },
  { key: 'h', label: 'hue', short: 'H', min: 0, max: 360, step: 1, big: 30, show: v => `${Math.round(v)}°` },
];

const STOPS = 18;

/**
 * @param {object} opts
 * @param {string} opts.label           what it colours, for screen readers
 * @param {() => Record<string,string>} opts.palette   name -> hex, read when it opens
 * @param {() => string[]} opts.recent  other colours in this document (hex)
 * @param {() => {day:string, night:string}} opts.papers
 * @param {(hex:string) => void} opts.onPreview   while dragging
 * @param {(word:string) => void} opts.onCommit   on letting go, a tap, Enter
 * @param {(word:string|null) => void} opts.onCancel   Esc: the value at opening
 * @param {() => void} [opts.onClose]
 */
export function createColorPicker(opts) {
  const el = document.createElement('div');
  el.className = 'colour-picker';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', `${opts.label || 'colour'}: any colour`);
  el.hidden = true;

  let state = { l: 0.62, c: 0.14, h: 240 };
  let openedWith = null;
  let palette = {};

  // Head: the colour, its hex (editable), the eyedropper
  const head = document.createElement('div');
  head.className = 'colour-head';
  const chip = document.createElement('span');
  chip.className = 'colour-chip';
  const hexField = document.createElement('input');
  hexField.className = 'colour-hex';
  hexField.spellcheck = false;
  hexField.autocomplete = 'off';
  hexField.setAttribute('aria-label', 'hex');
  head.append(chip, hexField);
  if (typeof window !== 'undefined' && 'EyeDropper' in window) {
    const drop = document.createElement('button');
    drop.type = 'button';
    drop.className = 'colour-drop';
    drop.textContent = 'from screen';
    drop.addEventListener('click', async () => {
      try {
        const { sRGBHex } = await new window.EyeDropper().open();
        setHex(sRGBHex);
        commit();
      } catch { /* cancelled */ }
    });
    head.append(drop);
  }

  // The three tracks
  const rows = TRACKS.map(t => {
    const row = document.createElement('label');
    row.className = 'colour-track';
    const name = document.createElement('span');
    name.className = 'colour-track-name';
    name.textContent = t.short;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = t.min;
    input.max = t.max;
    input.step = t.step;
    input.setAttribute('aria-label', t.label);
    const value = document.createElement('span');
    value.className = 'colour-track-value';
    row.append(name, input, value);
    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      state = { ...state, [t.key]: t.key === 'h' ? v : v / 100 };
      paint({ fromTrack: t.key });
      opts.onPreview?.(currentHex());
    });
    input.addEventListener('change', () => commit());
    input.addEventListener('keydown', e => {
      if (!e.shiftKey || !/^Arrow/.test(e.key)) return;
      e.preventDefault();
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1;
      input.value = Math.min(t.max, Math.max(t.min, parseFloat(input.value) + dir * t.big));
      input.dispatchEvent(new Event('input'));
      commit();
    });
    return { t, row, input, value };
  });
  const tracks = document.createElement('div');
  tracks.className = 'colour-tracks';
  tracks.append(...rows.map(r => r.row));

  // Lighter and darker, then the document's other colours
  const scale = document.createElement('div');
  scale.className = 'colour-row colour-scale';
  scale.setAttribute('aria-label', 'lighter and darker');
  const recentRow = document.createElement('div');
  recentRow.className = 'colour-row colour-recent';
  const recentName = document.createElement('span');
  recentName.className = 'colour-row-name';
  recentName.textContent = 'in this document';
  const recentChips = document.createElement('div');
  recentChips.className = 'colour-chips';
  recentRow.append(recentName, recentChips);

  // On the paper: day and night, with a mark when it would be faint
  const papers = document.createElement('div');
  papers.className = 'colour-papers';
  const paperCells = ['day', 'night'].map(which => {
    const cell = document.createElement('span');
    cell.className = `colour-paper colour-paper-${which}`;
    const dot = document.createElement('span');
    dot.className = 'colour-paper-dot';
    const word = document.createElement('span');
    word.className = 'colour-paper-word';
    cell.append(dot, word);
    return { which, cell, dot, word };
  });
  papers.append(...paperCells.map(p => p.cell));

  el.append(head, tracks, scale, recentRow, papers);

  const chipButton = (hex, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'colour-mini';
    b.style.setProperty('--swatch', hex);
    b.dataset.hex = hex;
    b.title = hex;
    b.setAttribute('aria-label', `${label} ${hex}`);
    return b;
  };
  const pickFrom = (e) => {
    const b = e.target.closest('button[data-hex]');
    if (!b) return;
    setHex(b.dataset.hex);
    commit();
  };
  scale.addEventListener('click', pickFrom);
  recentChips.addEventListener('click', pickFrom);

  hexField.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (setHex(hexField.value)) commit();
    }
  });
  hexField.addEventListener('input', () => {
    if (normalizeHex(hexField.value)) { setHex(hexField.value, { keepField: true }); opts.onPreview?.(currentHex()); }
  });
  hexField.addEventListener('change', () => { if (setHex(hexField.value)) commit(); });

  el.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    opts.onCancel?.(openedWith);
    close();
  });

  function currentHex() { return oklchHex(state.l, state.c, state.h); }

  function setHex(hex, { keepField = false } = {}) {
    const rgb = hexToRgb(hex);
    if (!rgb) return false;
    const next = rgbToOklch(rgb);
    // A grey carries no hue: keep the one we had, so sliding through
    // grey, black or white and back doesn't lose it
    if (next.c < 0.002) next.h = state.h;
    state = next;
    paint({ keepField });
    return true;
  }

  function commit() {
    const word = colourWord(currentHex(), palette);
    opts.onCommit?.(word);
  }

  function gradient(fn) {
    const stops = [];
    for (let i = 0; i <= STOPS; i++) stops.push(fn(i / STOPS));
    return `linear-gradient(to right, ${stops.join(', ')})`;
  }

  function paint({ fromTrack = null, keepField = false } = {}) {
    const { l, c, h } = state;
    const hex = currentHex();
    el.style.setProperty('--picked', hex);
    chip.style.background = hex;
    if (!keepField) hexField.value = hex;
    const top = maxChroma(l, h);
    for (const r of rows) {
      const { key } = r.t;
      const v = key === 'h' ? h : (key === 'c' ? c : l) * 100;
      if (fromTrack !== key) r.input.value = v;
      r.value.textContent = r.t.show(v);
      if (key === 'l') r.input.style.background = gradient(t => oklchHex(t, c, h));
      if (key === 'h') r.input.style.background = gradient(t => oklchHex(l, c, t * 360));
      if (key === 'c') {
        // Past the edge a screen can show: hatched paper, not colour
        const edge = Math.min(100, (top / 0.37) * 100);
        const stops = [];
        for (let i = 0; i <= STOPS; i++) {
          const t = i / STOPS;
          stops.push(`${oklchHex(l, top * t, h)} ${(edge * t).toFixed(2)}%`);
        }
        stops.push(`transparent ${edge.toFixed(2)}%`);
        r.input.style.background = `linear-gradient(to right, ${stops.join(', ')}), `
          + 'repeating-linear-gradient(135deg, var(--paper, #fff) 0 4px, var(--text-off, #999) 4px 5px)';
        r.input.classList.toggle('is-past-edge', c > top + 1e-3);
      }
    }
    scale.replaceChildren(...tintsAndShades(state).map((x, i) => {
      const b = chipButton(x, i < 4 ? 'lighter' : i > 4 ? 'darker' : 'this colour');
      if (i === 4) b.classList.add('is-current');
      return b;
    }));
    const p = opts.papers?.() || {};
    for (const cell of paperCells) {
      const paper = p[cell.which] || (cell.which === 'day' ? '#f5f3ee' : '#161513');
      const ratio = contrastRatio(hex, paper);
      cell.cell.style.background = paper;
      cell.dot.style.background = hex;
      cell.cell.classList.toggle('is-faint', ratio < FAINT_RATIO);
      cell.word.textContent = `${cell.which} ${ratio.toFixed(1)}${ratio < FAINT_RATIO ? ' faint' : ''}`;
      cell.cell.style.color = cell.which === 'day' ? '#000' : '#ece9e2';
    }
  }

  function renderRecent() {
    const list = (opts.recent?.() || []).map(normalizeHex).filter(Boolean);
    const unique = [...new Set(list)];
    recentRow.hidden = unique.length === 0;
    recentChips.replaceChildren(...unique.map(x => chipButton(x, 'use')));
  }

  function open(value) {
    palette = opts.palette?.() || {};
    openedWith = value ?? null;
    const hex = palette[value] || normalizeHex(value) || cssToHex(value);
    if (hex) setHex(hex); else paint();
    renderRecent();
    el.hidden = false;
  }

  function close() {
    el.hidden = true;
    opts.onClose?.();
  }

  /** The text changed (or a commit came back): follow it unless it's ours */
  function sync(value) {
    if (el.hidden) return;
    const hex = palette[value] || normalizeHex(value);
    if (hex && hex !== currentHex()) setHex(hex);
  }

  return {
    el,
    open,
    close,
    sync,
    get isOpen() { return !el.hidden; },
    get hex() { return currentHex(); },
  };
}

/** Any CSS colour the browser knows (rebeccapurple, rgb(...)) as hex */
function cssToHex(value) {
  if (!value || typeof document === 'undefined') return null;
  const probe = document.createElement('span');
  probe.style.color = '';
  probe.style.color = String(value);
  if (!probe.style.color) return null;
  document.body.appendChild(probe);
  const rgb = getComputedStyle(probe).color;
  probe.remove();
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(rgb);
  return m ? rgbToHex([m[1], m[2], m[3]].map(v => Number(v) / 255)) : null;
}
