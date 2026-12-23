import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { shellFiles, serviceWorkerSource, PUBLIC_SHELL } from '../scripts/sw-plugin.mjs';
import { updateMessage } from '../src/pwa.js';
import { perfLineText } from '../src/ui/perf-line.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('installable', () => {
  const manifest = JSON.parse(read('public/manifest.webmanifest'));

  it('has a manifest the browsers install from: a name, standalone, the icons', () => {
    expect(manifest.name).toBe('HOT MIX');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    const sizes = manifest.icons.map(i => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    for (const icon of manifest.icons) expect(() => read(`public/${icon.src}`)).not.toThrow();
  });

  it('is linked from the page, and the shell keeps what exists in public/', () => {
    expect(read('index.html')).toMatch(/<link rel="manifest" href="\.?\/manifest\.webmanifest">/);
    for (const file of PUBLIC_SHELL) expect(() => read(`public/${file}`)).not.toThrow();
  });

  it('never lets the service worker itself be cached by the browser', () => {
    expect(read('public/_headers')).toMatch(/\/sw\.js\n\s+Cache-Control: no-cache/);
  });
});

describe('the app shell', () => {
  it('keeps the page, scripts, styles and Latin fonts, not the other subsets', () => {
    const files = shellFiles([
      'index.html', 'docs/index.html', 'assets/main-abc.js', 'assets/main-abc.css', 'assets/worklet-x.js',
      'assets/inter-latin-400-normal-a.woff2', 'assets/inter-latin-ext-400-normal-b.woff2',
      'assets/inter-cyrillic-400-normal-c.woff2', 'assets/inter-latin-400-normal-d.woff', 'sw.js',
    ]);
    expect(files[0]).toBe('./');
    expect(files).toContain('./assets/main-abc.js');
    expect(files).toContain('./assets/worklet-x.js');
    expect(files).toContain('./assets/inter-latin-ext-400-normal-b.woff2');
    expect(files).not.toContain('./assets/inter-cyrillic-400-normal-c.woff2');
    expect(files).not.toContain('./assets/inter-latin-400-normal-d.woff');
    expect(files).not.toContain('./sw.js');
    expect(files).toContain('./manifest.webmanifest');
  });
});

// The built worker, run against a fake browser: caches, fetch and events
function runWorker(build, files, { online = true, scope = 'https://play.hotmix.studio/' } = {}) {
  const stores = new Map();
  const net = { online, served: [] };
  const keyOf = (r) => (typeof r === 'string' ? new URL(r, scope).href : r.url);
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async addAll(reqs) { for (const r of reqs) store.set(keyOf(r).split('#')[0], await fetchFn(r)); },
        async put(r, res) { store.set(keyOf(r), res); },
        async match(r, { ignoreSearch } = {}) {
          const k = keyOf(r);
          if (store.has(k)) return store.get(k);
          if (ignoreSearch) return store.get(k.split('?')[0]) ?? undefined;
          return undefined;
        },
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); },
  };
  const fetchFn = async (r) => {
    const url = keyOf(r);
    if (!net.online) throw new TypeError('offline');
    net.served.push(url);
    return { ok: true, url, body: `${build}:${url}`, clone() { return this; } };
  };
  const listeners = {};
  const self = {
    location: new URL(`${scope}sw.js`),
    registration: { scope },
    clients: { claim: async () => {} },
    skipWaiting: async () => { self.skipped = true; },
    addEventListener: (type, fn) => { listeners[type] = fn; },
  };
  class FakeRequest { constructor(url, init = {}) { this.url = new URL(url, scope).href; this.method = 'GET'; this.mode = init.mode || 'cors'; } }
  vm.runInNewContext(serviceWorkerSource(build, files), { self, caches, fetch: fetchFn, Request: FakeRequest, URL, console });
  const dispatch = async (type, extra = {}) => {
    let done = Promise.resolve();
    let response;
    const event = {
      ...extra,
      waitUntil: (p) => { done = p; },
      respondWith: (p) => { response = p; },
    };
    listeners[type](event);
    await done;
    return response ? await response : undefined;
  };
  const get = (path, mode = 'cors') => dispatch('fetch', { request: new FakeRequest(path, { mode }) });
  return { self, stores, net, dispatch, get, caches };
}

describe('the service worker', () => {
  const files = ['./', './assets/main-abc.js', './manifest.webmanifest'];

  it('keeps the shell on install, takes over at once and clears older builds', async () => {
    const w = runWorker('b2', files);
    w.stores.set('hotmix-b1', new Map());
    w.stores.set('someone-else', new Map());
    await w.dispatch('install');
    expect(w.self.skipped).toBe(true);
    expect([...w.stores.get('hotmix-b2').keys()]).toContain('https://play.hotmix.studio/assets/main-abc.js');
    await w.dispatch('activate');
    expect([...w.stores.keys()].sort()).toEqual(['hotmix-b2', 'someone-else']);
  });

  it('opens the page from the network when it can, and from the shell offline', async () => {
    const w = runWorker('b2', files);
    await w.dispatch('install');
    w.net.served.length = 0;
    const online = await w.get('https://play.hotmix.studio/', 'navigate');
    expect(w.net.served).toEqual(['https://play.hotmix.studio/']);
    expect(online.ok).toBe(true);
    w.net.online = false;
    const offline = await w.get('https://play.hotmix.studio/?engine=synth', 'navigate');
    expect(offline.body).toBe('b2:https://play.hotmix.studio/');
  });

  it('serves hashed assets from the cache without asking the network', async () => {
    const w = runWorker('b2', files);
    await w.dispatch('install');
    w.net.served.length = 0;
    const res = await w.get('https://play.hotmix.studio/assets/main-abc.js');
    expect(res.body).toBe('b2:https://play.hotmix.studio/assets/main-abc.js');
    expect(w.net.served).toEqual([]);
  });

  it('leaves other sites and the dev endpoint to the browser', async () => {
    const w = runWorker('b2', files);
    expect(await w.get('https://example.com/x.js')).toBeUndefined();
    expect(await w.get('https://play.hotmix.studio/api/claude/ping')).toBeUndefined();
  });
});

describe('saying a release has arrived', () => {
  it('says nothing when the worker serves the page\'s own build, "updated" when newer', () => {
    expect(updateMessage('b2', 'b2')).toBeNull();
    expect(updateMessage('b1', 'b2')).toBe('updated');
    expect(updateMessage('b1', undefined)).toBeNull();
  });
});

describe('the latency and voices line', () => {
  it('adds the browser\'s two latencies, counts voices of the most, and shows load where measured', () => {
    expect(perfLineText({ baseLatency: 0.005, outputLatency: 0.02, voices: 3, maxVoices: 64, load: 0.084 }))
      .toBe('25 ms · 3/64 voices · load 8%');
  });
  it('leaves out what the browser doesn\'t say', () => {
    expect(perfLineText({ baseLatency: 0.01, voices: 0, maxVoices: 64 })).toBe('10 ms · 0/64 voices');
    expect(perfLineText({ voices: 1, maxVoices: 64, load: null })).toBe('1/64 voices');
  });
});
