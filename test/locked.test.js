// CL-120: `locked` makes any section read-only in the editor until the
// word is removed (Nick: "a flag that can work on any document element")
import { describe, it, expect } from 'vitest';
import { EditorState, Transaction } from '@codemirror/state';
import { lockedSections, lockedExtension } from '../src/editor/locked.js';
import { uiEditAnnotation } from '../src/editor/editor.js';

const DOC = ['oscillator lead', '  locked', '  wave square', '  volume 70', '', 'oscillator pad', '  wave sine'].join('\n');

function edit(doc, change, userEvent = 'input.type', annotations = []) {
  const state = EditorState.create({ doc, extensions: [lockedExtension] });
  return state.update({ changes: change, userEvent, annotations }).state.doc.toString();
}

describe('locked', () => {
  it('finds the section a locked line is under', () => {
    expect(lockedSections(DOC)).toEqual([{ from: 1, to: 4, word: 2 }]);
    expect(lockedSections('locked\noscillator')).toEqual([]);
  });

  it('holds back typing in the section', () => {
    const at = DOC.indexOf('square');
    expect(edit(DOC, { from: at, to: at + 6, insert: 'sine' })).toBe(DOC);
    expect(edit(DOC, { from: 0, to: 10, insert: '' }, 'delete.backward')).toBe(DOC);
  });

  it('and the panel writing into it', () => {
    const at = DOC.indexOf('70');
    expect(edit(DOC, { from: at, to: at + 2, insert: '20' }, undefined, [uiEditAnnotation.of(true)])).toBe(DOC);
  });

  it('lets everything else through, and removing the word unlocks', () => {
    const at = DOC.indexOf('sine');
    expect(edit(DOC, { from: at, to: at + 4, insert: 'square' })).toContain('oscillator pad\n  wave square');
    const word = DOC.indexOf('  locked');
    const open = edit(DOC, { from: word + 2, to: word + 8, insert: '' }, 'delete.backward');
    expect(open).not.toContain('locked');
    expect(lockedSections(open)).toEqual([]);
  });

  it('never holds back a new document', () => {
    const state = EditorState.create({ doc: DOC, extensions: [lockedExtension] });
    const next = state.update({ changes: { from: 0, to: DOC.length, insert: 'oscillator' } }).state.doc.toString();
    expect(next).toBe('oscillator');
  });
});
