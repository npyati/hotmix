/**
 * The any-colour picker under a colour row in the panel, adapted from
 * Swatch (github.com/npyati/swatch, index.html: the Picker section). It
 * keeps Swatch's sliders and how they move:
 *
 * - R, G, B and Lt. Lt is anchored on the colour as it is: sliding down
 *   heads to black, sliding up heads to white (setBrightness).
 * - Or H, S, L, behind the RGB / HSL switch. The hue is held while the
 *   colour passes through grey, black or white (syncHslFromRgb).
 * - Every track is painted with what it would give from here (update).
 *
 * Swatch's tints and shades (getScaleColors) and contrast check come too,
 * the contrast measured on Hot Mix's day and night paper. Its recent
 * colours become the document's other colours.
 *
 * Dragging previews; letting go commits (the panel writes one `color`
 * line, one undo step), as Swatch records a colour on `change`.
 */

import { getPref, setPref } from '../prefs.js';

// ---------------------------------------------------------------------------
// Colour utilities (Swatch's, as they are)
// ---------------------------------------------------------------------------

export function clamp255(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round(value))) : 0;
}

/** "#rrggbb" from 0..255 channels */
export function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp255(v).toString(16).padStart(2, '0')).join('');
}

const isValidHexCode = str => /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(str);

export function hexToRGB(hexColor) {
  let h = String(hexColor).replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A canonical lowercase "#rrggbb", or null if it isn't a hex colour */
export function normalizeHex(str) {
  if (typeof str !== 'string') return null;
  let h = str.trim();
  if (!h.startsWith('#')) h = '#' + h;
  if (!isValidHexCode(h)) return null;
  return rgbToHex(...hexToRGB(h));
}

/** Perceived brightness (0-255), weighted for the eye's sensitivity to green */
export function getBrightness(r, g, b) {
  return Math.round((r * 299 + g * 587 + b * 114) / 1000);
}

const hslString = (h, s, l) => `hsl(${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%)`;

/** WCAG 2.x relative luminance (0-1) */
function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(rgbA, rgbB) {
  const la = relativeLuminance(rgbA);
  const lb = relativeLuminance(rgbB);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Below this a colour mark is hard to see on the paper (WCAG, non-text) */
export const FAINT_RATIO = 3;

export function mixRgb(a, b, t) {
  return [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t));
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h, s;
  const l = (max + min) / 2;
  if (max === min) {
    h = s = 0;
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      default: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return [h * 360, s * 100, l * 100];
}

export function hslToRgb(h, s, l) {
  h /= 360; s /= 100; l /= 100;
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

/** Four tints toward white, the colour itself, four shades toward black */
export function getScaleColors(rgb) {
  const white = [255, 255, 255];
  const black = [0, 0, 0];
  const steps = [0.8, 0.6, 0.4, 0.2];
  return [
    ...steps.map(t => mixRgb(rgb, white, t)),
    rgb,
    ...steps.slice().reverse().map(t => mixRgb(rgb, black, t)),
  ].map(c => rgbToHex(...c));
}

/**
 * Where the Lt slider sits for a colour, and the colour it is anchored on
 * (Swatch: hold). Sliding it calls setBrightness(hold, value).
 */
export function brightnessHold(rgb) {
  return [...rgb, getBrightness(...rgb) / 2.55];
}

/** Moves the anchored colour toward white (above the anchor) or black (below it) */
export function setBrightness(hold, value) {
  const [hr, hg, hb, hv] = hold;
  if (value >= hv) {
    const t = hv >= 100 ? 0 : (value - hv) / (100 - hv);
    return [clamp255(hr + (255 - hr) * t), clamp255(hg + (255 - hg) * t), clamp255(hb + (255 - hb) * t)];
  }
  const t = hv <= 0 ? 0 : value / hv;
  return [clamp255(hr * t), clamp255(hg * t), clamp255(hb * t)];
}

/**
 * Only overwrite hue and saturation when the colour carries them, so
 * sliding lightness through black or white doesn't reset the hue
 */
export function syncHslFromRgb(hsl, rgb) {
  const [h, s, l] = rgbToHsl(...rgb);
  const out = [...hsl];
  out[2] = l;
  if (l > 0 && l < 100) out[1] = s;
  if (s > 0.5 && l > 0 && l < 100) out[0] = h;
  return out;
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

const SLIDERS = [
  { id: 'red', key: 'R', model: 'rgb', max: 255, show: v => `${v}` },
  { id: 'green', key: 'G', model: 'rgb', max: 255, show: v => `${v}` },
  { id: 'blue', key: 'B', model: 'rgb', max: 255, show: v => `${v}` },
  { id: 'brightness', key: 'Lt', model: 'rgb', max: 100, show: v => `${v}%`, label: 'brightness' },
  { id: 'hue', key: 'H', model: 'hsl', max: 360, show: v => `${v}°` },
  { id: 'saturation', key: 'S', model: 'hsl', max: 100, show: v => `${v}%` },
  { id: 'lightness', key: 'L', model: 'hsl', max: 100, show: v => `${v}%` },
];

/**
 * @param {object} opts
 * @param {string} opts.label           what it colours, for screen readers
 * @param {() => Record<string,string>} opts.palette   name -> hex, read when it opens
 * @param {() => string[]} opts.recent  other colours in this document (hex)
 * @param {() => {day:string, night:string}} opts.papers
 * @param {(hex:string) => void} opts.onPreview   while dragging
 * @param {(word:string) => void} opts.onCommit   on letting go, a tap, Enter
 * @param {() => void} opts.onCancel    Esc
 * @param {() => void} [opts.onClose]
 */
export function createColorPicker(opts) {
  const el = document.createElement('div');
  el.className = 'colour-picker';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', `${opts.label || 'colour'}: any colour`);
  el.hidden = true;

  // Swatch's state: the channels, the HSL it remembers, the Lt anchor
  let rgb = [0, 0, 0];
  let hsl = [0, 0, 0];
  let hold = brightnessHold(rgb);
  let palette = {};
  let model = readModel();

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
        loadHex(sRGBHex);
        commit();
      } catch { /* cancelled */ }
    });
    head.append(drop);
  }

  // RGB / HSL
  const switcher = document.createElement('div');
  switcher.className = 'colour-model';
  switcher.setAttribute('role', 'group');
  switcher.setAttribute('aria-label', 'sliders');
  const modelButtons = ['rgb', 'hsl'].map(m => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.model = m;
    b.textContent = m.toUpperCase();
    b.addEventListener('click', () => setModel(m));
    return b;
  });
  switcher.append(...modelButtons);

  // The sliders
  const rows = SLIDERS.map(def => {
    const row = document.createElement('label');
    row.className = `colour-track colour-${def.model}`;
    const name = document.createElement('span');
    name.className = 'colour-track-name';
    name.textContent = def.key;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = 0;
    input.max = def.max;
    input.step = 1;
    input.setAttribute('aria-label', def.label || def.id);
    const value = document.createElement('span');
    value.className = 'colour-track-value';
    row.append(name, input, value);
    input.addEventListener('input', () => {
      const v = parseInt(input.value, 10);
      switch (def.id) {
        case 'red': rgb[0] = v; break;
        case 'green': rgb[1] = v; break;
        case 'blue': rgb[2] = v; break;
        case 'brightness': rgb = setBrightness(hold, v); break;
        case 'hue': hsl[0] = v; break;
        case 'saturation': hsl[1] = v; break;
        case 'lightness': hsl[2] = v; break;
      }
      update(def.id);
      opts.onPreview?.(currentHex());
    });
    // `change` fires once on release, so a drag writes once
    input.addEventListener('change', () => commit());
    return { def, row, input, value };
  });
  const byId = Object.fromEntries(rows.map(r => [r.def.id, r]));
  const tracks = document.createElement('div');
  tracks.className = 'colour-tracks';
  tracks.append(...rows.map(r => r.row));

  // Tints and shades, then the document's other colours
  const scale = document.createElement('div');
  scale.className = 'colour-row colour-scale';
  scale.setAttribute('aria-label', 'tints and shades');
  const recentRow = document.createElement('div');
  recentRow.className = 'colour-row colour-recent';
  const recentName = document.createElement('span');
  recentName.className = 'colour-row-name';
  recentName.textContent = 'in this document';
  const recentChips = document.createElement('div');
  recentChips.className = 'colour-chips';
  recentRow.append(recentName, recentChips);

  // Contrast, on the day and night paper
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

  el.append(head, switcher, tracks, scale, recentRow, papers);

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
    loadHex(b.dataset.hex);
    commit();
  };
  scale.addEventListener('click', pickFrom);
  recentChips.addEventListener('click', pickFrom);

  hexField.addEventListener('input', () => {
    const h = normalizeHex(hexField.value);
    if (!h) return;
    rgb = hexToRGB(h);
    update('hex-input');
    opts.onPreview?.(currentHex());
  });
  hexField.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (normalizeHex(hexField.value)) commit();
  });
  hexField.addEventListener('change', () => {
    hexField.value = currentHex();
    commit();
  });

  el.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    opts.onCancel?.();
    close();
  });

  function currentHex() { return rgbToHex(...rgb); }

  function readModel() {
    try { return getPref('colourSliders') === 'hsl' ? 'hsl' : 'rgb'; } catch { return 'rgb'; }
  }

  function setModel(m) {
    model = m === 'hsl' ? 'hsl' : 'rgb';
    el.dataset.model = model;
    for (const b of modelButtons) b.setAttribute('aria-pressed', String(b.dataset.model === model));
    try { setPref('colourSliders', model); } catch { /* storage unavailable */ }
  }

  function loadHex(hex) {
    const h = normalizeHex(hex);
    if (!h) return false;
    rgb = hexToRGB(h);
    update('hex');
    return true;
  }

  function commit() {
    opts.onCommit?.(colourWord(currentHex(), palette));
  }

  // Swatch's update(source): the source slider is left where the hand is
  function update(source) {
    const isHslSource = source === 'hue' || source === 'saturation' || source === 'lightness';
    if (isHslSource) rgb = hslToRgb(hsl[0], hsl[1], hsl[2]);
    else hsl = syncHslFromRgb(hsl, rgb);
    const [red, green, blue] = rgb;
    const hex = currentHex();

    byId.hue.input.style.background = 'linear-gradient(to right, '
      + [0, 60, 120, 180, 240, 300, 360].map(h => hslString(h, 100, 50)).join(', ') + ')';
    byId.saturation.input.style.background = `linear-gradient(to right, ${hslString(hsl[0], 0, hsl[2])}, ${hslString(hsl[0], 100, hsl[2])})`;
    byId.lightness.input.style.background = `linear-gradient(to right, ${hslString(hsl[0], hsl[1], 0)}, ${hslString(hsl[0], hsl[1], 50)}, ${hslString(hsl[0], hsl[1], 100)})`;
    if (!isHslSource) {
      byId.hue.input.value = Math.round(hsl[0]);
      byId.saturation.input.value = Math.round(hsl[1]);
      byId.lightness.input.value = Math.round(hsl[2]);
    }

    byId.red.input.style.background = `linear-gradient(to right, rgb(0,${green},${blue}), rgb(255,${green},${blue}))`;
    byId.green.input.style.background = `linear-gradient(to right, rgb(${red},0,${blue}), rgb(${red},255,${blue}))`;
    byId.blue.input.style.background = `linear-gradient(to right, rgb(${red},${green},0), rgb(${red},${green},255))`;
    if (source !== 'red' && source !== 'green' && source !== 'blue') {
      byId.red.input.value = red;
      byId.green.input.value = green;
      byId.blue.input.value = blue;
    }

    if (source !== 'brightness') {
      // Anchor Lt on the current colour: down heads to black, up to white
      hold = brightnessHold(rgb);
      byId.brightness.input.style.background = `linear-gradient(to right, rgb(0,0,0), rgb(${red},${green},${blue}) ${hold[3]}%, rgb(255,255,255))`;
      byId.brightness.input.value = Math.round(hold[3]);
    }

    for (const r of rows) {
      const v = r.def.id === 'brightness' ? parseInt(r.input.value, 10)
        : r.def.model === 'hsl' ? Math.round(hsl[['hue', 'saturation', 'lightness'].indexOf(r.def.id)])
          : rgb[['red', 'green', 'blue'].indexOf(r.def.id)];
      r.value.textContent = r.def.show(v);
    }

    el.style.setProperty('--picked', hex);
    chip.style.background = hex;
    if (source !== 'hex-input') hexField.value = hex;

    scale.replaceChildren(...getScaleColors(rgb).map((x, i) => {
      const b = chipButton(x, i < 4 ? 'tint' : i > 4 ? 'shade' : 'this colour');
      if (i === 4) b.classList.add('is-current');
      return b;
    }));

    const p = opts.papers?.() || {};
    for (const cell of paperCells) {
      const paper = p[cell.which] || (cell.which === 'day' ? '#faf9f6' : '#161513');
      const ratio = contrastRatio(rgb, hexToRGB(paper));
      cell.cell.style.background = paper;
      cell.cell.style.color = cell.which === 'day' ? '#000' : '#ece9e2';
      cell.dot.style.background = hex;
      cell.cell.classList.toggle('is-faint', ratio < FAINT_RATIO);
      cell.word.textContent = `${cell.which} ${ratio.toFixed(1)}${ratio < FAINT_RATIO ? ' too faint' : ''}`;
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
    setModel(readModel());
    const hex = palette[value] || normalizeHex(value) || cssToHex(value) || currentHex();
    loadHex(hex);
    renderRecent();
    el.hidden = false;
  }

  function close() {
    el.hidden = true;
    opts.onClose?.();
  }

  /** The text changed: follow it unless it's what we already show */
  function sync(value) {
    if (el.hidden) return;
    const hex = normalizeHex(palette[value] || '') || normalizeHex(value);
    if (hex && hex !== currentHex()) loadHex(hex);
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
  probe.style.color = String(value);
  if (!probe.style.color) return null;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(color);
  return m ? rgbToHex(+m[1], +m[2], +m[3]) : null;
}
