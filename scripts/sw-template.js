/**
 * HOT MIX's service worker: the app opens offline, and a new release
 * always arrives. Written into dist/sw.js by scripts/sw-plugin.mjs, which
 * replaces the two placeholders below with the build's id and the files of
 * its app shell (the page, its scripts and styles, the worklet with the
 * Rust synth, the fonts and the icons).
 *
 * - Pages (the app and the docs) come from the network first, so a new
 *   release is what opens whenever there is a connection; the copy kept
 *   here is used only offline.
 * - The built files under assets/ carry a hash in their names and never
 *   change, so they come from the cache first.
 * - Everything else (icons, the manifest) is served from the cache and
 *   refreshed behind it.
 * - Each build has its own cache, named for the build: a new worker
 *   takes over at once (skipWaiting) and deletes the caches of older
 *   builds, so an old build is never served forever.
 */
const VERSION = '__HOTMIX_BUILD__';
const PRECACHE = __HOTMIX_PRECACHE__;
const PREFIX = 'hotmix-';
const CACHE = `${PREFIX}${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // (reload: past the browser's HTTP cache, so the copy is this build's)
    await cache.addAll(PRECACHE.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// The page asks which build this worker serves (to say "updated")
self.addEventListener('message', (event) => {
  if (event.data === 'version') event.source?.postMessage({ version: VERSION });
});

/** How a request is answered: 'page', 'asset', 'static' or null (left to the browser) */
function strategyFor(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  const scope = new URL(self.registration?.scope || './', self.location.href).pathname;
  if (!url.pathname.startsWith(scope)) return null;
  const path = url.pathname.slice(scope.length);
  if (path.startsWith('api/')) return null; // the dev server's Claude endpoint
  if (request.mode === 'navigate' || path === '' || path.endsWith('/') || path.endsWith('.html')) return 'page';
  if (path.startsWith('assets/')) return 'asset';
  return 'static';
}

async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (e) {
    const kept = await cache.match(request, { ignoreSearch: true });
    if (kept) return kept;
    // The app itself, for its own address with any query
    const app = await cache.match(new URL('./', self.registration?.scope || self.location.href).href);
    if (app) return app;
    throw e;
  }
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function fixed(request, event) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request, { ignoreSearch: true });
  const fresh = fetch(request).then(async (response) => {
    if (response.ok) await cache.put(request, response.clone());
    return response;
  });
  if (kept) {
    event.waitUntil?.(fresh.catch(() => {}));
    return kept;
  }
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const strategy = strategyFor(event.request);
  if (!strategy) return;
  if (strategy === 'page') event.respondWith(page(event.request));
  else if (strategy === 'asset') event.respondWith(asset(event.request));
  else event.respondWith(fixed(event.request, event));
});
