import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { foldable, foldEffect, foldedRanges } from '@codemirror/language';
import { nestedRange, hiddenLabel, foldExtension } from '../src/editor/fold.js';
import { foldableText, FOLD_SCRIPT } from '../home/worker/pages.js';

const DOC = [
  'variable brightness = 3200 [300, 9000]',
  '',
  'oscillator lead',
  '  wave sawtooth',
  '  lowpass brightness',
  '    resonance 4',
  '',
  '  pitch 0',
  '',
  'master',
  '  reverb 2s',
].join('\n');

const lines = DOC.split('\n');
const at = (n) => lines[n - 1];

describe('nestedRange', () => {
  it('takes the indented lines under a line, blank lines inside included', () => {
    expect(nestedRange(at, lines.length, 3)).toEqual({ first: 4, last: 8 });
    expect(nestedRange(at, lines.length, 5)).toEqual({ first: 6, last: 6 });
    expect(nestedRange(at, lines.length, 10)).toEqual({ first: 11, last: 11 });
  });
  it('has nothing for a line without indented lines, or a blank one', () => {
    expect(nestedRange(at, lines.length, 1)).toBeNull();
    expect(nestedRange(at, lines.length, 2)).toBeNull();
    expect(nestedRange(at, lines.length, 4)).toBeNull();
    expect(nestedRange(at, lines.length, 11)).toBeNull();
  });
  it('counts hidden lines in words', () => {
    expect(hiddenLabel(1)).toBe('1 line');
    expect(hiddenLabel(5)).toBe('5 lines');
  });
});

const textOf = (html) => html.replace(/<[^>]*>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

describe('folding in the editor', () => {
  it('folds a section in the view and leaves the text as it was', () => {
    let state = EditorState.create({ doc: DOC, extensions: [foldExtension] });
    const head = state.doc.line(3);
    const range = foldable(state, head.from, head.to);
    expect(range).toEqual({ from: head.to, to: state.doc.line(8).to });
    state = state.update({ effects: foldEffect.of(range) }).state;
    expect(foldedRanges(state).size).toBe(1);
    expect(state.doc.toString()).toBe(DOC);
  });
  it('offers no fold on a line without indented lines', () => {
    const state = EditorState.create({ doc: DOC, extensions: [foldExtension] });
    const line = state.doc.line(4);
    expect(foldable(state, line.from, line.to)).toBeNull();
  });
});

describe('folding on community pages', () => {
  it('keeps the text exact for Copy', () => {
    expect(textOf(foldableText(DOC))).toBe(DOC);
    const odd = 'a <b> & "c"\n  d\n\n';
    expect(textOf(foldableText(odd))).toBe(odd);
  });
  it('marks lines with indented lines under them, with a count', () => {
    const html = foldableText(DOC);
    const heads = [...html.matchAll(/data-fold="(\d+)"[^>]*><span class="lt" data-hidden="([^"]+)">([^<]*)</g)];
    expect(heads.map((h) => h[3])).toEqual(['oscillator lead', '  lowpass brightness', 'master']);
    expect(heads.map((h) => h[1])).toEqual(['5', '1', '1']);
    expect(heads.map((h) => h[2])).toEqual(['5 lines', '1 line', '1 line']);
  });
  it('escapes the text', () => {
    expect(foldableText('<script>x</script>')).not.toContain('<script>');
  });
  it('carries a script that folds by data-fold', () => {
    expect(FOLD_SCRIPT).toContain("querySelectorAll('#text .ln')");
    expect(() => new Function(FOLD_SCRIPT)).not.toThrow();
  });
});

describe('short-form names under a fold', () => {
  it('a name at the end of a hidden line is inside the fold; the header line\'s is not', async () => {
    const { insideFold } = await import('../src/editor/auto-names.js');
    let state = EditorState.create({ doc: DOC, extensions: [foldExtension] });
    const head = state.doc.line(3);
    state = state.update({ effects: foldEffect.of(foldable(state, head.from, head.to)) }).state;
    const folded = foldedRanges(state);
    expect(insideFold(folded, head.to)).toBe(false);
    expect(insideFold(folded, state.doc.line(5).to)).toBe(true);
    expect(insideFold(folded, state.doc.line(8).to)).toBe(true);
    expect(insideFold(folded, state.doc.line(10).to)).toBe(false);
  });
});
