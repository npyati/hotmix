/**
 * Rewind: earlier states of the document, kept in this browser across
 * sessions, so you can step back past what the editor's undo remembers.
 *
 * A state is kept when a document is opened, before another replaces it,
 * every few minutes while it is being edited, when the page is hidden or
 * closed, and before a rewind (so a rewind can be rewound). The newest
 * `cap` states are kept, and fewer if together they pass `maxBytes`.
 */
import { browserStorage } from './browser-storage.js';
export const REWIND_KEY = 'hotmix.rewind';
export const REWIND_CAP = 60;
export const REWIND_MAX_BYTES = 1_500_000;
/** While editing, a state at most this often */
export const REWIND_EVERY_MS = 5 * 60 * 1000;

function read(storage, key) {
  try {
    const parsed = JSON.parse(storage.getItem(key) || '[]');
    return Array.isArray(parsed)
      ? parsed.filter(e => e && typeof e.text === 'string' && Number.isFinite(e.at))
      : [];
  } catch (e) {
    return [];
  }
}

export function createRewind({
  storage = browserStorage(),
  key = REWIND_KEY,
  cap = REWIND_CAP,
  maxBytes = REWIND_MAX_BYTES,
  now = () => Date.now(),
} = {}) {
  let lastAt = -Infinity; // the first state is kept at once

  function write(entries) {
    // Newest last; drop the oldest until it fits the cap and the budget
    let list = entries.slice(-cap);
    let size = JSON.stringify(list).length;
    while (list.length > 1 && size > maxBytes) {
      list = list.slice(1);
      size = JSON.stringify(list).length;
    }
    for (;;) {
      try {
        storage.setItem(key, JSON.stringify(list));
        return true;
      } catch (e) {
        // Storage full: give up older states before giving up this one
        if (list.length <= 1) return false;
        list = list.slice(Math.ceil(list.length / 4));
      }
    }
  }

  return {
    /**
     * Keep a state of the document. Skipped (false) when it is empty or the
     * same as the newest kept. `meta`: { name, release, reason }.
     */
    record(text, meta = {}) {
      if (typeof text !== 'string' || !text.trim()) return false;
      const entries = read(storage, key);
      const last = entries.at(-1);
      if (last && last.text === text) return false;
      const at = Math.max(now(), (last?.at ?? 0) + 1); // ids stay unique
      entries.push({
        at,
        text,
        name: meta.name ?? null,
        release: meta.release ?? null,
        reason: meta.reason ?? null,
      });
      lastAt = now();
      return write(entries);
    },

    /** Keep a state while editing, at most every REWIND_EVERY_MS */
    recordWhileEditing(text, meta = {}, every = REWIND_EVERY_MS) {
      if (now() - lastAt < every) return false;
      return this.record(text, { ...meta, reason: meta.reason ?? 'editing' });
    },

    /** The kept states, newest first: { at, text, name, release, reason } */
    list() {
      return read(storage, key).reverse();
    },

    /** One kept state by its time, or null */
    get(at) {
      return read(storage, key).find(e => e.at === at) ?? null;
    },

    clear() {
      try { storage.removeItem(key); } catch (e) { /* fine */ }
    },
  };
}

/** How a kept state reads in the Rewind list: "Dec 23, 14:05" */
export function rewindLabel(entry, today = new Date()) {
  const d = new Date(entry.at);
  const time = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
  const sameDay = d.toDateString() === today.toDateString();
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return sameDay ? `today ${time}` : `${day}, ${time}`;
}

/** A one-line description: its name, size, and the release that wrote it */
export function rewindDescription(entry) {
  const lines = entry.text.split('\n').length;
  const parts = [entry.name || 'untitled', `${lines} line${lines === 1 ? '' : 's'}`];
  if (entry.release) parts.push(`release ${entry.release}`);
  return parts.join(' · ');
}
