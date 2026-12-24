/**
 * CL-68: documents record the release that wrote them; earlier releases
 * stay live at v/<n>/; Rewind keeps earlier states across sessions.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  RELEASE, ARCHIVED, stampDocument, readStamp, runningRelease, releaseAddress, placeFor, storageKey,
} from '../src/release.js';
import { createRewind, rewindLabel, rewindDescription } from '../src/rewind.js';
import { encodeShare, decodeShare, sharePayload, shareFlags } from '../src/share.js';
import { createLibrary } from '../src/instruments.js';
import { SEED_DOCUMENT } from '../src/seed-document.js';
import { Parser } from '../src/dsl/parser.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';

initializeChordValues();

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    map,
  };
}

describe('the release a document was written with', () => {
  it('comes from releases.json', () => {
    const manifest = JSON.parse(readFileSync(new URL('../releases.json', import.meta.url), 'utf8'));
    expect(RELEASE).toBe(manifest.current);
    expect(Number.isInteger(RELEASE)).toBe(true);
    for (const n of ARCHIVED) expect(n).toBeLessThan(RELEASE);
  });

  it('is a comment on the first line, read back and taken off', () => {
    const stamped = stampDocument('oscillator tone\n  wave sine\n', 3);
    expect(stamped).toBe('# HOT MIX release 3\noscillator tone\n  wave sine\n');
    expect(readStamp(stamped)).toEqual({ release: 3, text: 'oscillator tone\n  wave sine\n' });
    // Stamping again replaces it; an unstamped document has none
    expect(stampDocument(stamped, 4)).toBe('# HOT MIX release 4\noscillator tone\n  wave sine\n');
    expect(readStamp('# my bells\noscillator tone')).toEqual({ release: null, text: '# my bells\noscillator tone' });
    expect(stampDocument('x')).toBe(`# HOT MIX release ${RELEASE}\nx`);
  });

  it('leaves the document meaning the same: it parses without a word of warning', () => {
    const parse = (text) => new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, new InstanceStore()).parse(text);
    const plain = parse(SEED_DOCUMENT);
    const stamped = parse(stampDocument(SEED_DOCUMENT));
    expect(stamped.errors).toEqual([]);
    expect(stamped.warnings.length).toBe(plain.warnings.length);
  });

  it('travels inside a share link, and flags ride after the payload', async () => {
    const payload = await encodeShare(stampDocument('oscillator tone', 2));
    expect(readStamp(await decodeShare(payload)).release).toBe(2);
    expect(sharePayload(`#doc=${payload}&upgrade`)).toBe(payload);
    expect(shareFlags(`#doc=${payload}&upgrade`).has('upgrade')).toBe(true);
    expect(shareFlags(`#doc=${payload}`).size).toBe(0);
  });
});

describe('where a release runs', () => {
  it('is the root, or v/<n>/ under it', () => {
    expect(runningRelease('/', 5)).toEqual({ release: 5, archived: false, root: '/' });
    expect(runningRelease('/index.html', 5)).toEqual({ release: 5, archived: false, root: '/' });
    expect(runningRelease('/clarity/', 5)).toEqual({ release: 5, archived: false, root: '/clarity/' });
    expect(runningRelease('/v/3/', 3)).toEqual({ release: 3, archived: true, root: '/' });
    expect(runningRelease('/clarity/v/3/index.html', 3)).toEqual({ release: 3, archived: true, root: '/clarity/' });
    expect(releaseAddress(3, '/')).toBe('/v/3/');
  });

  it('sends a document to the earlier release that wrote it, if kept', () => {
    const current = { release: 5, archived: false, root: '/' };
    expect(placeFor(null, current, [3])).toEqual({ action: 'here' });
    expect(placeFor(5, current, [3])).toEqual({ action: 'here' });
    expect(placeFor(3, current, [3])).toEqual({ action: 'older', release: 3, url: '/v/3/' });
    expect(placeFor(2, current, [3])).toEqual({ action: 'missing', release: 2 });
    // The current release opens a later one as is (a newer link on an older mirror)
    expect(placeFor(6, current, [3])).toEqual({ action: 'here' });
    // An archived release sends a later document back to the current one
    const old = { release: 3, archived: true, root: '/' };
    expect(placeFor(5, old, [1])).toEqual({ action: 'newer', release: 5, url: '/' });
    expect(placeFor(1, old, [1])).toEqual({ action: 'older', release: 1, url: '/v/1/' });
  });

  it('keeps an archived release\'s work apart from the current one\'s', () => {
    expect(storageKey('hotmix.doc', { release: 5, archived: false })).toBe('hotmix.doc');
    expect(storageKey('hotmix.doc', { release: 3, archived: true })).toBe('hotmix.doc@v3');
  });

  it('library instruments remember the release they were saved with', () => {
    const storage = memoryStorage();
    const library = createLibrary(storage, { release: 4 });
    library.save('bells', 'oscillator tone');
    expect(library.releaseOf('bells')).toBe(4);
    expect(library.get('bells')).toBe('name bells\noscillator tone');
    expect(createLibrary(storage).releaseOf('nothing')).toBe(null);
    library.remove('bells');
    expect(library.releaseOf('bells')).toBe(null);
  });
});

describe('Rewind', () => {
  it('keeps states across sessions, newest first, skipping repeats', () => {
    const storage = memoryStorage();
    let t = 1000;
    const rewind = createRewind({ storage, now: () => t });
    expect(rewind.record('one', { name: 'bells', release: 1, reason: 'opened' })).toBe(true);
    t += 10;
    expect(rewind.record('one')).toBe(false);
    expect(rewind.record('  ')).toBe(false);
    rewind.record('two', { release: 1 });
    // A later session reads the same states
    const later = createRewind({ storage, now: () => t });
    expect(later.list().map(e => e.text)).toEqual(['two', 'one']);
    expect(later.list()[1]).toMatchObject({ name: 'bells', release: 1, reason: 'opened' });
    expect(later.get(later.list()[1].at).text).toBe('one');
  });

  it('while editing, keeps a state at most every few minutes', () => {
    let t = 0;
    const rewind = createRewind({ storage: memoryStorage(), now: () => t });
    expect(rewind.recordWhileEditing('a', {}, 1000)).toBe(true);
    t = 500;
    expect(rewind.recordWhileEditing('ab', {}, 1000)).toBe(false);
    t = 1600;
    expect(rewind.recordWhileEditing('abc', {}, 1000)).toBe(true);
    expect(rewind.list().map(e => e.text)).toEqual(['abc', 'a']);
  });

  it('keeps the newest within its cap and its size', () => {
    let t = 0;
    const storage = memoryStorage();
    const rewind = createRewind({ storage, cap: 3, now: () => ++t });
    for (const text of ['a', 'b', 'c', 'd', 'e']) rewind.record(text);
    expect(rewind.list().map(e => e.text)).toEqual(['e', 'd', 'c']);
    const small = createRewind({ storage: memoryStorage(), maxBytes: 400, now: () => ++t });
    for (let i = 0; i < 10; i++) small.record(`${i}`.repeat(100));
    const kept = small.list();
    expect(kept[0].text).toBe('9'.repeat(100));
    expect(JSON.stringify(kept).length).toBeLessThanOrEqual(400);
  });

  it('gives up older states when the browser\'s storage is full', () => {
    const storage = memoryStorage();
    const setItem = storage.setItem;
    storage.setItem = (k, v) => { if (v.length > 300) throw new Error('full'); setItem(k, v); };
    let t = 0;
    const rewind = createRewind({ storage, now: () => ++t });
    for (let i = 0; i < 8; i++) rewind.record(`state ${i} `.repeat(4));
    expect(rewind.list()[0].text).toBe('state 7 '.repeat(4));
  });

  it('reads as a time and a line about it', () => {
    const at = new Date(2026, 11, 23, 14, 5).getTime();
    expect(rewindLabel({ at }, new Date(2026, 11, 23, 20))).toBe('today 14:05');
    expect(rewindLabel({ at }, new Date(2026, 11, 25))).toBe('Dec 23, 14:05');
    expect(rewindDescription({ text: 'a\nb', name: 'bells', release: 2 })).toBe('bells · 2 lines · release 2');
    expect(rewindDescription({ text: 'a', name: null, release: null })).toBe('untitled · 1 line');
  });
});
