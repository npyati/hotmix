/**
 * Editor appearance (font size / line spacing) behind a reconfigurable
 * compartment, kept in the preferences (src/prefs.js).
 */
import { Compartment } from '@codemirror/state';
import { getPref, setPref } from '../prefs.js';
import { EditorView } from '@codemirror/view';

const compartment = new Compartment();

const state = {
  fontSize: 14,
  lineHeight: 1.6,
};

function load() {
  const saved = getPref('editor');
  if (Number.isFinite(saved.fontSize)) state.fontSize = saved.fontSize;
  if (Number.isFinite(saved.lineHeight)) state.lineHeight = saved.lineHeight;
}

function save() {
  setPref('editor', { fontSize: state.fontSize, lineHeight: state.lineHeight });
}

function themeFor({ fontSize, lineHeight }) {
  return EditorView.theme({
    '&': { fontSize: `${fontSize}px` },
    '.cm-content': { lineHeight: String(lineHeight) },
  });
}

load();

export const appearanceExtension = compartment.of(themeFor(state));

function apply(view) {
  view.dispatch({ effects: compartment.reconfigure(themeFor(state)) });
  save();
}

export function changeFontSize(view, delta) {
  state.fontSize = Math.max(8, Math.min(32, state.fontSize + delta));
  apply(view);
}

export function changeLineHeight(view, delta) {
  state.lineHeight = Math.max(1.0, Math.min(3.0, +(state.lineHeight + delta).toFixed(1)));
  apply(view);
}
