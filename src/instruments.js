/**
 * Saved instruments: named documents in localStorage, for fast save and
 * switch. The working document still autosaves separately (hotmix.doc);
 * this is the user's library of named instruments.
 *
 * An instrument's name is its text's `name` line (src/doc-name.js): what
 * is saved under "pad" always says `name pad`, so the library holds
 * nothing the text doesn't. Which instrument is open is read from the
 * open text, not kept here.
 *
 * Work with no name is never thrown away: before a share link, a starter
 * or another instrument replaces it, it is kept here as "untitled, Dec 17"
 * (see keepUnnamed).
 */
import { browserStorage } from './browser-storage.js';
import { readName, writeName } from './doc-name.js';

const LIBRARY_KEY = 'hotmix.instruments';
// Which instrument was open, before the name moved into the text; read
// once to write the name into the open document (takeOldCurrent)
const CURRENT_KEY = 'hotmix.currentInstrument';
// The release each instrument was last saved with (src/release.js)
const RELEASES_KEY = 'hotmix.instruments.release';

function readReleases(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(RELEASES_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function noteRelease(storage, name, release) {
  const releases = readReleases(storage);
  if (release === null) delete releases[name];
  else releases[name] = release;
  try { storage.setItem(RELEASES_KEY, JSON.stringify(releases)); } catch (e) { /* best-effort */ }
}

// A null-prototype map, so a name like "__proto__" or "constructor" is
// just a name
function read(storage) {
  const library = Object.create(null);
  try {
    const raw = storage.getItem(LIBRARY_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const name of Object.keys(parsed)) {
        if (typeof parsed[name] === 'string') library[name] = parsed[name];
      }
    }
  } catch (e) {
    // Corrupt storage reads as an empty library
  }
  return library;
}

function write(storage, library) {
  try {
    storage.setItem(LIBRARY_KEY, JSON.stringify(library));
    return true;
  } catch (e) {
    return false;
  }
}

/** "untitled, Dec 17", or "untitled, Dec 17 (2)" if that's taken */
export function untitledName(date, names) {
  const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const base = `untitled, ${day}`;
  const taken = new Set(names);
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    if (!taken.has(`${base} (${i})`)) return `${base} (${i})`;
  }
}

/** `release`: the release saves are recorded with (null records none) */
export function createLibrary(storage = browserStorage(), { release = null } = {}) {
  return {
    names() {
      return Object.keys(read(storage)).sort((a, b) => a.localeCompare(b));
    },
    get(name) {
      const library = read(storage);
      return Object.hasOwn(library, name) ? library[name] : null;
    },
    has(name) {
      return Object.hasOwn(read(storage), name);
    },
    /** Saved under `name`, with its name line saying so */
    save(name, doc) {
      const library = read(storage);
      library[name] = writeName(doc, name);
      if (!write(storage, library)) return false;
      if (release !== null) noteRelease(storage, name, release);
      return true;
    },
    /** The release an instrument was last saved with, or null if it never said */
    releaseOf(name) {
      const value = readReleases(storage)[name];
      return Number.isInteger(value) ? value : null;
    },
    remove(name) {
      const library = read(storage);
      delete library[name];
      noteRelease(storage, name, null);
      return write(storage, library);
    },
    /** The name a document is saved under, if any (first by name); text without a name line matches the same text saved with one */
    findByText(doc) {
      const library = read(storage);
      return this.names().find(name => library[name] === doc || library[name] === writeName(doc, name)) ?? null;
    },
    /**
     * Keep work before something replaces it: under its own name line if
     * it has one that isn't taken, else as "untitled, <date>" (written into
     * its text). Returns
     * { name, created } — created is false when the same text is already
     * in the library — or null when there was nothing worth keeping
     * (blank, or text in `skip`, such as the seed and the starters).
     * Returns { name: null, failed: true } if storage refused it.
     */
    keepUnnamed(doc, { skip = [], date = new Date() } = {}) {
      if (typeof doc !== 'string' || doc.trim() === '' || skip.includes(doc)) return null;
      const existing = this.findByText(doc);
      if (existing !== null) return { name: existing, created: false };
      const own = readName(doc);
      const name = own && !this.has(own) ? own : untitledName(date, this.names());
      return this.save(name, doc) ? { name, created: true } : { name: null, failed: true };
    },
    /**
     * Instruments saved before names moved into the text get their name
     * line (the name they're saved under). Returns how many changed.
     */
    writeNamesIntoText() {
      const library = read(storage);
      let changed = 0;
      for (const name of Object.keys(library)) {
        if (readName(library[name]) === name) continue;
        library[name] = writeName(library[name], name);
        changed++;
      }
      if (changed) write(storage, library);
      return changed;
    },
    /** The open instrument's name as the browser kept it before Dec 24, once: it is forgotten as it's read */
    takeOldCurrent() {
      try {
        const name = storage.getItem(CURRENT_KEY) || null;
        if (name) storage.removeItem(CURRENT_KEY);
        return name;
      } catch (e) {
        return null;
      }
    },
  };
}
