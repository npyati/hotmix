import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WAVE_PATHS, COMMAND_PATHS, waveKind, waveIcon, commandKind } from '../src/ui/icons.js';
import { KIND_INK, componentGroup } from '../src/ui/kinds.js';
import { COMPONENT_SCHEMAS } from '../src/dsl/schemas.js';
import { paletteContext } from '../src/editor/palette-context.js';

describe('wave icons (CL-87)', () => {
  it('know every wave the schemas offer, and noise, harmonics and a drawn shape', () => {
    for (const type of ['oscillator', 'lfo']) {
      for (const v of COMPONENT_SCHEMAS[type].attributes.wave.values) expect(waveKind(v), v).toBe(v);
    }
    expect(waveKind('saw')).toBe('sawtooth');
    expect(waveKind('noise')).toBe('noise');
    expect(waveKind('harmonics 1 0.5 0.33')).toBe('harmonics');
    expect(waveKind('shape sin(x) + 0.3 * sin(3 * x)')).toBe('shape');
    expect(waveKind('wobble')).toBe(null);
    expect(waveIcon('wobble')).toBe('');
  });

  it('are line drawings in the text colour, hidden from screen readers, no emoji', () => {
    const icon = waveIcon('sine');
    expect(icon).toMatch(/^<svg class="icon" viewBox="0 0 16 16"[^>]*aria-hidden="true"/);
    expect(icon).toContain(`d="${WAVE_PATHS.sine}"`);
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
    const rule = /\.icon \{([^}]*)\}/.exec(css)[1];
    expect(rule).toMatch(/fill: none/);
    expect(rule).toMatch(/stroke: currentColor/);
    expect(rule).toMatch(/stroke-width: 1;/);
    for (const d of [...Object.values(WAVE_PATHS), ...Object.values(COMMAND_PATHS)]) expect(d).toMatch(/^[MLHVCSAZ0-9.\s-]+$/i);
  });

  it('the parts list knows when the cursor is on a wave', () => {
    const text = 'oscillator lead\n  wave ';
    const ctx = paletteContext(text, text.length);
    expect(ctx.kind).toBe('value');
    expect(ctx.setting).toBe('wave');
  });
});

describe('command marks (CL-87)', () => {
  it('a command that adds a section is marked by its kind', () => {
    expect(commandKind({ name: 'New Oscillator' })).toEqual({ group: 'sound' });
    expect(commandKind({ name: 'New Lfo' })).toEqual({ group: 'motion' });
    expect(commandKind({ name: 'New Lowpass' })).toEqual({ group: 'filters' });
    expect(commandKind({ name: 'New Reverb' })).toEqual({ group: 'effects' });
    expect(commandKind({ name: 'New Master' })).toEqual({ group: 'sections' });
    expect(commandKind({ name: 'New Variable' })).toEqual({ group: 'sections' });
    expect(commandKind({ name: 'New Loop' })).toEqual({ group: 'sections' });
  });

  it('every kind has one of the logo colours', () => {
    const groups = new Set(Object.keys(COMPONENT_SCHEMAS).map(componentGroup));
    for (const g of [...groups, 'sections']) expect(['yellow', 'blue', 'green', 'red', 'pink', 'orange']).toContain(KIND_INK[g]);
  });

  it('the rest get a line icon by what they do', () => {
    const cases = {
      'Open Starter: Dusk': 'open', 'Open File…': 'open', 'Save Instrument As…': 'save',
      'Delete Instrument: pad': 'delete', 'Copy Share Link': 'share', 'Play or Stop Loop': 'play',
      'Start Recording': 'record', 'Stop Recording & Download WAV': 'stop', Help: 'help',
      'Syntax Cheatsheet': 'help', 'Connect MIDI': 'keys', Night: 'night', 'Increase Text Size': 'text',
      'Format Document': 'format', 'Reset to Seed Document': 'reset', 'Toggle Top Bar': 'view',
    };
    for (const [name, icon] of Object.entries(cases)) {
      expect(commandKind({ name }), name).toEqual({ icon });
      expect(COMMAND_PATHS[icon]).toBeTruthy();
    }
    expect(commandKind({ name: 'Something Else' })).toBe(null);
    expect(commandKind({ name: 'Anything', kind: 'save' })).toEqual({ icon: 'save' });
  });
});
