// CL-120: where a use line's module comes from, and the Modules dialog's
// helpers
import { describe, it, expect, vi } from 'vitest';
import { createModuleStore, pinnedUseLine } from '../src/module-store.js';
import { withFrom } from '../home/worker/ids.js';
import { copyOfPublished, localModules, localEntries, useInsertion, useLineFor } from '../src/ui/search-dialog.js';
import { readUse } from '../src/dsl/modules.js';

const ECHO = 'module tape-echo\n  delay\n';
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

describe('the module store', () => {
  it('fetches what it lacks, says so, and keeps it for offline', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ text: ECHO, version: '3f9a1c0b2e' }) }));
    const arrived = [];
    const storage = memory();
    const store = createModuleStore({ storage, fetch, onArrive: (use, info) => arrived.push(info) });
    const use = readUse('nick/tape-echo');
    expect(store.source(use)).toEqual({ pending: true });
    await vi.waitFor(() => expect(arrived).toEqual([{ version: '3f9a1c0b2e' }]));
    expect(fetch).toHaveBeenCalledWith('https://hotmix.studio/api/modules/nick/tape-echo', expect.anything());
    expect(store.source(use)).toEqual({ text: ECHO, version: '3f9a1c0b2e' });
    // A new visit, no network: the pinned version plays from what was kept
    const offline = createModuleStore({ storage, fetch: async () => { throw new TypeError('Failed to fetch'); } });
    expect(offline.source(readUse('nick/tape-echo 3f9a1c0b2e'))).toEqual({ text: ECHO, version: '3f9a1c0b2e' });
  });

  it('says when it can\'t reach hotmix.studio', async () => {
    const store = createModuleStore({ storage: memory(), fetch: async () => { throw new TypeError('Failed to fetch'); }, onArrive: () => {} });
    const use = readUse('hotmix.studio/i/aaaaaaaaaa');
    store.source(use);
    await new Promise((r) => setTimeout(r, 0));
    expect(store.source(use).error).toMatch(/Can't reach hotmix.studio/);
  });

  it('a file is an instrument saved in this browser', () => {
    const store = createModuleStore({ storage: memory(), library: { get: (n) => (n === 'echoes' ? ECHO : null) } });
    expect(store.source(readUse('echoes.hot'))).toBe(ECHO);
    expect(store.source(readUse('nope.hot')).error).toMatch(/no instrument called nope/);
  });

  it('pins a use line to the version it found', () => {
    expect(pinnedUseLine('use nick/tape-echo', 'nick/tape-echo', '3f9a1c0b2e')).toBe('use nick/tape-echo 3f9a1c0b2e');
    expect(pinnedUseLine('use nick/tape-echo 1111111111', 'nick/tape-echo', '3f9a1c0b2e')).toBe(null);
    expect(pinnedUseLine('use nick/other', 'nick/tape-echo', '3f9a1c0b2e')).toBe(null);
  });
});

describe('the Modules dialog', () => {
  it('finds modules in the saved instruments', () => {
    const library = { names: () => ['echoes', 'plain'], get: (n) => (n === 'echoes' ? ECHO + 'module dub\n  reverb' : 'oscillator') };
    expect(localModules(library).map((m) => [m.name, m.ref])).toEqual([['tape-echo', 'echoes.hot'], ['dub', 'echoes.hot']]);
    const found = localEntries(library).map((x) => `${x.kind} ${x.name}`);
    expect(found.slice(found.indexOf('instrument echoes'), found.indexOf('instrument echoes') + 3)).toEqual(['instrument echoes', 'module tape-echo', 'module dub']);
  });

  it('writes the use line under the name and other use lines, once', () => {
    expect(useLineFor({ handle: 'nick', name: 'tape-echo', version: '3f9a1c0b2e' })).toBe('use nick/tape-echo 3f9a1c0b2e');
    expect(useInsertion('name bells\nuse a.hot\n\noscillator', 'use b.hot')).toEqual({ line: 3, text: 'use b.hot' });
    expect(useInsertion('oscillator', 'use b.hot')).toEqual({ line: 1, text: 'use b.hot' });
    expect(useInsertion('use b.hot\noscillator', 'use b.hot')).toBe(null);
  });
});

describe('a copy of a published instrument', () => {
  it("says where it came from, as the site's own copy does", () => {
    const id = '3f9a1c0b2e';
    for (const text of [
      'name bells\noscillator a\n',
      '# HOT MIX release 2\nname bells\noscillator a\n',
      '# from hotmix.studio/i/dusk\n# mine\nname bells\noscillator a\n',
      '# from hotmix.studio/i/aaaaaaaaaa\n# from nick/tape-echo aaaaaaaaaa\nname bells\n',
    ]) expect(copyOfPublished(text, id)).toBe(withFrom(text, id));
  });
});
