/**
 * The look. Ruled is the only one (Nick, Dec 23, "retire the old looks"):
 * warm off-white paper, black hairlines, the process inks for voices. Its
 * night mode swaps paper and ink. A look saved before Dec 23 (a riso
 * print, Classic dark or light) is forgotten and Ruled is used.
 */

const STORAGE_KEY = 'hotmix.theme';
export const DEFAULT_THEME = 'ruled';

// Ruled (Nick, Dec 20, board H2): warm off-white paper (Dec 21), black ink; structure is
// black hairlines only. Cyan, magenta and yellow are the only colours,
// one per sounding voice. ruled.css styles :root[data-theme="ruled"].
export const RULED_THEME = { id: 'ruled', name: 'Ruled', ruled: true };
// Night (Nick, Dec 21): the ruled look with the paper and ink swapped:
// warm near-black paper, warm off-white ink. Only what differs from
// RULED_TOKENS is here; ruled.css has the same values for first paint.
// It follows the system until the topbar button picks day or night;
// ?night=1 or ?night=0 sets it for one visit.
const NIGHT_KEY = 'hotmix.night';
export const NIGHT_TOKENS = {
  '--paper': '#161513',
  '--ink': '#ece9e2',
  '--spot-blend': 'screen',
  '--bg-deep': '#161513',
  '--bg-surface': '#161513',
  '--bg-raised': '#161513',
  '--border': '#ece9e2',
  '--border-strong': '#ece9e2',
  '--edge': '#ece9e2',
  '--text': '#ece9e2',
  '--text-body': '#c4c0b8',
  '--text-muted': '#949088',
  '--text-faint': '#949088',
  '--text-off': '#6c6862',
  '--accent': '#ece9e2',
  '--accent-soft': 'rgba(236, 0, 140, 0.28)',
  '--accent-warm-soft': 'rgba(236, 0, 140, 0.22)',
  '--syntax-keyword': '#ece9e2',
  '--syntax-number': '#c4c0b8',
  '--syntax-string': '#c4c0b8',
  '--syntax-name': '#ece9e2',
  '--syntax-comment': '#949088',
  '--syntax-link': '#ff4fb0',
  '--syntax-attr': '#c4c0b8',
  '--module-source': '#ece9e2',
  '--module-modulator': '#ece9e2',
  '--module-processor': '#ece9e2',
  '--module-trigger': '#ece9e2',
  '--module-variable': '#949088',
};

const darkQuery = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null);

/** Is night on: the saved choice, else the system's. */
export function nightOn() {
  const param = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('night') : null;
  if (param !== null) return param !== '0';
  let saved = null;
  try { saved = localStorage.getItem(NIGHT_KEY); } catch (e) { /* best-effort */ }
  if (saved === 'on') return true;
  if (saved === 'off') return false;
  return !!darkQuery()?.matches;
}

/** Choose day or night and keep the choice. */
export function setNight(on) {
  try { localStorage.setItem(NIGHT_KEY, on ? 'on' : 'off'); } catch (e) { /* best-effort */ }
  applyTheme();
}

export const RULED_TOKENS = {
  '--paper': '#f5f3ee',
  '--ink': '#000000',
  '--spot': '#ec008c',
  '--spot-blend': 'multiply',
  '--cyan': '#00aeef',
  '--magenta': '#ec008c',
  '--yellow': '#ffde00',

  '--bg-deep': '#f5f3ee',
  '--bg-surface': '#f5f3ee',
  '--bg-raised': '#f5f3ee',
  '--border': '#000000',
  '--border-strong': '#000000',
  '--edge': '#000000',

  '--text': '#000000',
  '--text-body': '#444444',
  '--text-muted': '#777777',
  '--text-faint': '#777777',
  '--text-off': '#999999',

  '--accent': '#000000',
  '--accent-soft': 'rgba(236, 0, 140, 0.16)',
  '--accent-warm': '#ec008c',
  '--accent-warm-bright': '#ec008c',
  '--accent-warm-soft': 'rgba(236, 0, 140, 0.12)',

  '--syntax-keyword': '#000000',
  '--syntax-number': '#444444',
  '--syntax-string': '#444444',
  '--syntax-name': '#000000',
  '--syntax-comment': '#777777',
  '--syntax-link': '#ec008c',
  '--syntax-attr': '#444444',

  '--module-source': '#000000',
  '--module-modulator': '#000000',
  '--module-processor': '#000000',
  '--module-trigger': '#000000',
  '--module-variable': '#777777',

  '--font-mono': "'JetBrains Mono', ui-monospace, monospace",
  '--font-ui': "'Inter', ui-sans-serif, system-ui, sans-serif",
};

// ---------------------------------------------------------------------------
// Colour math (the scope and the canvases mix tokens)
// ---------------------------------------------------------------------------

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** Mix a toward b by t (0 = a, 1 = b). */
export function mix(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

let current = null;
const listeners = new Set();

/** Is the look dark (light text on a dark ground)? Only at night. */
export function themeIsDark(theme) {
  return !!theme && nightOn();
}

export function findTheme(id) {
  return id === RULED_THEME.id ? RULED_THEME : null;
}

export function currentTheme() {
  return current;
}

export function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = 'ruled';
  const night = nightOn();
  if (night) root.dataset.night = ''; else delete root.dataset.night;
  const tokens = night ? { ...RULED_TOKENS, ...NIGHT_TOKENS } : RULED_TOKENS;
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value);
  root.style.colorScheme = night ? 'dark' : 'light';

  current = RULED_THEME;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = tokens['--paper'];
  for (const fn of listeners) fn(RULED_THEME);
  return RULED_THEME;
}

/** Ruled, by day or night. A look saved before Dec 23 is forgotten. */
export function initTheme() {
  // With no choice saved, night follows the system as it changes
  darkQuery()?.addEventListener?.('change', () => {
    let saved = null;
    try { saved = localStorage.getItem(NIGHT_KEY); } catch (e) { /* ignore */ }
    if (!saved && current) applyTheme();
  });
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  return applyTheme();
}

export function onThemeApplied(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
