/**
 * Sample packs: a zip or a folder of sounds, kept in this browser to pick
 * from. They live in a database of their own, `hotmix-packs`: a row for
 * each pack (its name, and each sound's path, size and fingerprint) and a
 * row for each sound, once however many packs hold it. Nothing here is
 * decoded as the page opens. A sound a document uses is copied into the
 * samples (samples.js), so removing a pack leaves documents playing.
 */
import { readZip, ZipError } from './zip.js';
import { decode, findSample, fingerprint, isAudioFile, keepSound, missingSamples, parseFileValue } from './samples.js';

/** An error whose message can be shown as it is */
export class PackError extends Error {}

const DB_NAME = 'hotmix-packs';
/** One sound's most bytes (about ten minutes of stereo) */
export const MAX_SOUND_BYTES = 128 * 1024 * 1024;
export const MAX_PACK_SOUNDS = 10000;

// --- What a zip or a folder holds -------------------------------------------

const lastOf = (path) => path.slice(path.lastIndexOf('/') + 1);
export const hidden = (path) => path.split('/').some(part => part.startsWith('.') || part === '__MACOSX');

export const isZipFile = (file) => /\.(zip|hotz)$/i.test(file?.name || '') || /^application\/(x-)?zip(-compressed)?$/.test(file?.type || '');

/** A sound's folder within its pack ('' at the top) and its file name */
export const folderOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const fileOf = lastOf;

/** The sounds among some files, less the folder they all sit in; and how many others there were */
export function soundsAmong(files) {
  const seen = files.filter(f => !hidden(f.path));
  const sounds = seen.filter(f => isAudioFile({ name: lastOf(f.path) }));
  const top = sounds[0]?.path.split('/')[0];
  const wrapped = sounds.length > 0 && sounds.every(f => f.path.startsWith(`${top}/`));
  return {
    sounds: sounds.map(f => ({ ...f, path: wrapped ? f.path.slice(top.length + 1) : f.path, read: (limit) => f.read(limit) })),
    skipped: seen.length - sounds.length,
  };
}

/** A zip's files, or a PackError saying why it can't be read */
export async function filesInZip(file) {
  let files;
  try {
    files = await readZip(file);
  } catch (e) {
    throw new PackError(`"${file.name}" ${e instanceof ZipError ? e.message : "couldn't be read"}`);
  }
  if (files.some(f => f.encrypted)) throw new PackError(`"${file.name}" has a password: unzip it and load the folder`);
  return files;
}

/** Files from a folder: [{ path, file }] */
export function filesInFolder(list) {
  return list.map(({ path, file }) => ({
    path,
    async read(limit = Infinity) {
      if (file.size > limit) throw new Error('too big');
      return new Uint8Array(await file.arrayBuffer());
    },
  }));
}

// --- Where they are kept ----------------------------------------------------

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** Rows in IndexedDB */
function browserStorage() {
  let opening = null;
  const open = () => (opening ??= new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('no IndexedDB')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('packs', { keyPath: 'id' });
      req.result.createObjectStore('sounds', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); opening = null; };
      req.result.onclose = () => { opening = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch(e => { opening = null; throw e; }));
  const read = async (store, run) => done(run((await open()).transaction(store).objectStore(store)));
  // (kept only once the whole transaction is: a full disk fails at its end)
  const write = async (store, run) => {
    const tx = (await open()).transaction(store, 'readwrite');
    const finished = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error('not kept'));
    });
    run(tx.objectStore(store));
    return finished;
  };
  return {
    packs: () => read('packs', s => s.getAll()),
    putPack: (pack) => write('packs', s => s.put(pack)),
    deletePack: (id) => write('packs', s => s.delete(id)),
    soundIds: () => read('sounds', s => s.getAllKeys()),
    sound: async (id) => (await read('sounds', s => s.get(id)))?.bytes ?? null,
    putSound: (id, bytes) => write('sounds', s => s.put({ id, bytes })),
    deleteSounds: (ids) => write('sounds', s => { for (const id of ids) s.delete(id); }),
  };
}

let storage = browserStorage();

/** Keep packs somewhere else (tests) */
export function setPackStorage(next) {
  storage = next;
}

// One change at a time, across tabs: tidying in one can't take the sounds
// another is part way through adding
let queue = Promise.resolve();
function alone(run) {
  if (globalThis.navigator?.locks) return navigator.locks.request(DB_NAME, run);
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

/** Drop sounds no pack holds */
async function tidy() {
  const held = new Set((await storage.packs()).flatMap(p => p.sounds.map(s => s.id)));
  const loose = (await storage.soundIds()).filter(id => !held.has(id));
  if (loose.length) await storage.deleteSounds(loose);
}

/** The packs in this browser, by name: [{ id, name, sounds: [{ path, id, size }] }] */
export async function listPacks() {
  const packs = await storage.packs();
  return packs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/**
 * Keep some files' sounds as a pack. All of it is kept or, when it doesn't
 * fit, none. Returns { pack, skipped (not sound), unreadable, already }.
 */
export function keepPack(name, files, { progress = () => {} } = {}) {
  const { sounds, skipped } = soundsAmong(files);
  if (!sounds.length) return Promise.reject(new PackError(`"${name}" has no sounds in it`));
  if (sounds.length > MAX_PACK_SOUNDS) {
    return Promise.reject(new PackError(`"${name}" has ${sounds.length} sounds: a pack holds up to ${MAX_PACK_SOUNDS}`));
  }
  return alone(async () => {
    let packs;
    try {
      await tidy();
      packs = await storage.packs();
    } catch (e) {
      throw new PackError("this browser isn't letting the page keep files, so a pack can't be loaded (a private window does this)");
    }
    const kept = new Set(packs.flatMap(p => p.sounds.map(s => s.id)));
    const rows = [];
    let unreadable = 0;
    const store = async (run) => {
      try {
        await run();
      } catch (e) {
        await tidy().catch(() => {});
        throw new PackError(e?.name === 'QuotaExceededError'
          ? `"${name}" doesn't fit in the space this browser allows, so none of it was kept`
          : `"${name}" couldn't be kept in this browser, so none of it was`);
      }
    };
    for (const [i, sound] of sounds.entries()) {
      progress(i, sounds.length);
      let bytes;
      try {
        bytes = await sound.read(MAX_SOUND_BYTES);
      } catch (e) { /* counted below */ }
      if (!bytes?.length) { unreadable++; continue; }
      const id = await fingerprint(bytes);
      if (!kept.has(id)) {
        await store(() => storage.putSound(id, bytes));
        kept.add(id);
      }
      rows.push({ path: sound.path, id, size: bytes.length });
    }
    if (!rows.length) throw new PackError(`none of the sounds in "${name}" could be read`);
    const says = (list) => JSON.stringify(list.map(s => [s.path, s.id]));
    const same = packs.find(p => says(p.sounds) === says(rows));
    if (same) return { pack: same, skipped, unreadable, already: true };
    const taken = new Set(packs.map(p => p.name));
    let title = name;
    for (let n = 2; taken.has(title); n++) title = `${name} ${n}`;
    const pack = { id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, name: title, added: Date.now(), sounds: rows };
    await store(() => storage.putPack(pack));
    return { pack, skipped, unreadable, already: false };
  });
}

export function renamePack(id, name) {
  return alone(async () => {
    const pack = (await storage.packs()).find(p => p.id === id);
    if (pack && name.trim()) await storage.putPack({ ...pack, name: name.trim() });
  });
}

/** Forget a pack. Sounds already in documents are kept apart, and stay */
export function removePack(id) {
  return alone(async () => {
    await storage.deletePack(id);
    await tidy();
  });
}

// --- Using a sound ----------------------------------------------------------

/** A pack sound, decoded to hear: { data, rate } */
export async function hearSound(sound) {
  const here = findSample(`${fileOf(sound.path)} #${sound.id}`);
  if (here) return here;
  const bytes = await storage.sound(sound.id);
  if (!bytes) throw new PackError('that sound is no longer in this browser');
  return decode(bytes);
}

/** A pack sound's file by its fingerprint, or null */
export async function packBytes(id) {
  try {
    return await storage.sound(id);
  } catch (e) {
    return null;
  }
}

/** Copy a pack sound in with the samples documents use: { id, name, seconds } */
export async function useSound(sound) {
  const name = fileOf(sound.path);
  const entry = findSample(`${name} #${sound.id}`);
  if (entry) return { id: entry.id, name, seconds: entry.data.length / entry.rate };
  const bytes = await storage.sound(sound.id);
  if (!bytes) throw new PackError('that sound is no longer in this browser');
  const added = await keepSound({ id: sound.id, name, bytes });
  return { id: added.id, name, seconds: added.data.length / added.rate };
}

/** Bring in, from the packs here, any sound a document names and hasn't got. How many */
export async function supplyFromPacks(text) {
  const missing = missingSamples(text);
  if (!missing.length) return 0;
  let packs;
  try {
    packs = await storage.packs();
  } catch (e) {
    return 0;
  }
  const all = packs.flatMap(p => p.sounds);
  let found = 0;
  for (const value of missing) {
    const { name, id } = parseFileValue(value);
    const sound = all.find(s => (id ? s.id === id : fileOf(s.path) === name));
    if (!sound) continue;
    try {
      await useSound(sound);
      found++;
    } catch (e) { /* it stays missing, and is said to be */ }
  }
  return found;
}
