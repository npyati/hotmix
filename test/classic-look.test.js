/**
 * The one-bit easter egg (src/ui/classic-look.js): the document's
 * "hot mix classic" line turns it on, and taking the line out turns it off.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { setClassicLook } from '../src/ui/classic-look.js';

describe('The one-bit look', () => {
  beforeEach(() => {
    globalThis.window = { dispatchEvent() {} };
    globalThis.Event = class { constructor(type) { this.type = type; } };
  });

  it('sets data-egg while on and removes it when off', () => {
    const root = { dataset: {} };
    expect(setClassicLook(true, root)).toBe(true);
    expect(root.dataset.egg).toBe('classic');
    expect(setClassicLook(true, root)).toBe(false); // already on: nothing happens
    expect(setClassicLook(false, root)).toBe(true);
    expect('egg' in root.dataset).toBe(false);
    expect(setClassicLook(false, root)).toBe(false);
  });
});
