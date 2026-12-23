/**
 * Releases: every document saved to a file or shared as a link records the
 * release of HOT MIX it was written with, as its first line:
 *
 *   # HOT MIX release 3
 *
 * A comment, so any release (and any text editor) reads the document as
 * before. Earlier releases stay live at their own address (`v/<n>/` beside
 * the app; see docs/RELEASES.md), and a document from outside (a link, a
 * file) written with an earlier release opens there. `#doc=...&upgrade`
 * opens it in this release instead.
 *
 * The numbers live in releases.json: `current` is the release this build
 * is, `archived` the earlier ones kept live.
 */
import MANIFEST from '../releases.json';

/** The release this build is */
export const RELEASE = MANIFEST.current;

/** Earlier releases kept live at v/<n>/, oldest first */
export const ARCHIVED = (MANIFEST.archived || []).map(r => r.release).filter(Number.isInteger);

const STAMP = /^#[ \t]*HOT MIX release[ \t]+(\d+)[ \t]*\r?\n?/i;

/** The document with its first line saying which release wrote it */
export function stampDocument(text, release = RELEASE) {
  return `# HOT MIX release ${release}\n${readStamp(text).text}`;
}

/** { release, text }: the release a document says it was written with (or null), and the document without that line */
export function readStamp(text) {
  const source = String(text ?? '');
  const match = STAMP.exec(source);
  if (!match) return { release: null, text: source };
  return { release: Number(match[1]), text: source.slice(match[0].length) };
}

/**
 * Where this page runs: { release, archived, root }. `root` is the address
 * of the current release (where `v/<n>/` hangs); an archived release runs at
 * `<root>v/<n>/`.
 */
export function runningRelease(pathname = globalThis.location?.pathname || '/', release = RELEASE) {
  const match = /^(.*\/)v\/(\d+)\/(?:[^/]*)$/.exec(pathname);
  if (match) return { release, archived: true, root: match[1] };
  return { release, archived: false, root: pathname.replace(/[^/]*$/, '') || '/' };
}

/** The address a release is served at, from the root */
export function releaseAddress(release, root = '/') {
  return `${root}v/${release}/`;
}

/**
 * What to do with a document stamped `stamp` opened on a page running
 * `running` (runningRelease()):
 *   { action: 'here' }                  it belongs here (or isn't stamped)
 *   { action: 'older', release, url }   written with an earlier release, live at url
 *   { action: 'newer', release, url }   written with a later release than this page (url: the current one)
 *   { action: 'missing', release }      an earlier release that isn't kept
 */
export function placeFor(stamp, running = runningRelease(), archived = ARCHIVED) {
  if (!Number.isInteger(stamp) || stamp === running.release) return { action: 'here' };
  if (stamp > running.release) {
    // Only an archived page can be behind; the current one opens it as is
    if (!running.archived) return { action: 'here' };
    return { action: 'newer', release: stamp, url: running.root };
  }
  if (!archived.includes(stamp)) return { action: 'missing', release: stamp };
  return { action: 'older', release: stamp, url: releaseAddress(stamp, running.root) };
}

/** Storage keys an archived release uses, so it never overwrites the current release's work in this browser */
export function storageKey(key, running = runningRelease()) {
  return running.archived ? `${key}@v${running.release}` : key;
}
