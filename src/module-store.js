/**
 * Where a `use` line's module comes from (src/dsl/modules.js):
 *
 *   use tape-echo.hot              an instrument saved in this browser
 *   use hotmix.studio/i/3f9a1c0b2e a published text, by its address
 *   use nick/tape-echo 3f9a1c0b2e  a published module, that version
 *   use nick/tape-echo             the newest; the editor then writes in
 *                                  the version it found, so the sound
 *                                  can't change under you
 *
 * A published text never changes (its address is a hash of it), so once
 * fetched it is kept in this browser and the instrument plays offline.
 * The parser asks synchronously: what isn't here yet is fetched, and
 * `onArrive` is told so the document can be read again.
 */
import { browserStorage } from './browser-storage.js';

const CACHE_KEY = 'hotmix.modules';
export const COMMUNITY = 'https://hotmix.studio';

function readCache(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(CACHE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

/**
 * @param {object} opts
 * @param {object} opts.library - the saved instruments (src/instruments.js)
 * @param {function} opts.fetch - fetch, for hotmix.studio
 * @param {function} opts.onArrive - (use, { version }) when a fetch lands
 */
export function createModuleStore({ library = null, storage = browserStorage(), fetch: fetchFn = globalThis.fetch?.bind(globalThis), base = COMMUNITY, onArrive = () => {} } = {}) {
  const cache = readCache(storage);
  const inFlight = new Map(); // url -> promise
  const failed = new Map(); // url -> message (until the next try)
  // The newest version of each module, for this visit
  const newest = new Map();

  const keep = (key, entry) => {
    cache[key] = entry;
    try { storage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* best-effort */ }
  };

  const urlFor = (use) => {
    if (use.kind === 'id') return `${base}/api/versions/${use.id}`;
    const path = `${base}/api/modules/${encodeURIComponent(use.handle)}/${encodeURIComponent(use.name)}`;
    return use.version ? `${path}?v=${use.version}` : path;
  };

  function request(use) {
    const url = urlFor(use);
    if (inFlight.has(url) || !fetchFn) return;
    const job = fetchFn(url, { credentials: 'omit' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok || typeof body.text !== 'string') throw new Error(body.error || `hotmix.studio doesn't have ${use.ref}${use.version ? ` ${use.version}` : ''}.`);
        const version = body.version || use.id || use.version;
        if (use.kind === 'id') keep(`i/${use.id}`, { text: body.text, version });
        else {
          keep(`m/${use.handle}/${use.name}/${version}`, { text: body.text, version });
          if (!use.version) newest.set(use.ref, version);
        }
        failed.delete(url);
        onArrive(use, { version });
      })
      .catch((e) => {
        failed.set(url, e?.message && !/fetch|network/i.test(e.message) ? e.message : `Can't reach hotmix.studio for ${use.ref}; it plays once it has loaded here once.`);
        onArrive(use, { error: true });
      })
      .finally(() => inFlight.delete(url));
    inFlight.set(url, job);
  }

  /** The parser's question (see expandModules): text, { pending } or { error } */
  function source(use) {
    if (use.kind === 'file') {
      const text = library?.get(use.name);
      return typeof text === 'string' ? text : { error: `There's no instrument called ${use.name} saved in this browser.` };
    }
    if (use.kind === 'id') {
      const hit = cache[`i/${use.id}`];
      if (hit) return { text: hit.text, version: use.id };
    } else if (use.version) {
      const hit = cache[`m/${use.handle}/${use.name}/${use.version}`];
      if (hit) return { text: hit.text, version: use.version };
    } else {
      const version = newest.get(use.ref);
      const hit = version && cache[`m/${use.handle}/${use.name}/${version}`];
      if (hit) return { text: hit.text, version };
    }
    const url = urlFor(use);
    if (failed.has(url)) {
      const message = failed.get(url);
      // Ask again next time round, in case the network is back
      setTimeout(() => failed.delete(url), 10_000);
      return { error: message };
    }
    request(use);
    return { pending: true };
  }

  /**
   * What's published on hotmix.studio, newest first:
   * [{ kind: 'module', handle, name, version, uses, description }] and
   * [{ kind: 'instrument', handle, name, version, made, description }].
   * Throws when it can't be asked.
   */
  async function search(query = '') {
    if (!fetchFn) return [];
    const res = await fetchFn(`${base}/api/search?q=${encodeURIComponent(query)}`, { credentials: 'omit' });
    if (!res.ok) throw new Error(`hotmix.studio answered ${res.status}`);
    const body = await res.json();
    return Array.isArray(body.results) ? body.results : [];
  }

  /** A published text, to open or copy from */
  async function textOf(use) {
    const got = source(use);
    if (typeof got === 'string') return got;
    if (got.text) return got.text;
    const res = await fetchFn(urlFor(use), { credentials: 'omit' });
    const body = await res.json();
    return body.text;
  }

  return { source, search, textOf, newestVersion: (ref) => newest.get(ref) ?? null };
}

/**
 * The `use` line with the version written in: "use nick/tape-echo" ->
 * "use nick/tape-echo 3f9a1c0b2e". Null when the line already has one.
 */
export function pinnedUseLine(line, ref, version) {
  const m = /^(\s*use\s+)(\S+)(\s*)(#.*)?$/.exec(line);
  if (!m || m[2] !== ref || !version) return null;
  return `${m[1]}${m[2]} ${version}${m[4] ? ` ${m[4]}` : ''}`;
}
