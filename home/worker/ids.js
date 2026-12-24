/**
 * Published instruments are addressed by their text: a version's id is the
 * first ten hex digits of the SHA-256 of its text (line endings made \n), so
 * the same text always has the same address and an address can't change.
 *
 * Where a text came from is its `# from hotmix.studio/i/<id>` line, written
 * by "Copy to my instrument". It sits after the release line, if there is one.
 */

const RELEASE_LINE = /^#[ \t]*HOT MIX release[ \t]+\d+[ \t]*$/i;
const FROM_LINE = /^#[ \t]*from[ \t]+(?:https?:\/\/)?(?:www\.)?hotmix\.studio\/i\/([a-z0-9-]{1,80})\/?[ \t]*$/i;

/** Line endings made \n */
export const normalizeText = (text) => String(text ?? '').replace(/\r\n?/g, '\n');

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "3f9a0c12be" */
export async function versionId(text) {
  return (await sha256Hex(normalizeText(text))).slice(0, 10);
}

/** A published version's id, as opposed to a starter's slug */
export const isVersionId = (s) => /^[0-9a-f]{10}$/.test(String(s));

/** The id or slug a text says it came from, or null */
export function parentOf(text) {
  for (const line of normalizeText(text).split('\n')) {
    const m = FROM_LINE.exec(line.trim());
    if (m) return m[1].toLowerCase();
  }
  return null;
}

/** The text saying it came from `id`: an old `# from` line is replaced */
export function withFrom(text, id) {
  const lines = normalizeText(text).split('\n').filter((l) => !FROM_LINE.test(l.trim()));
  const at = lines.length && RELEASE_LINE.test(lines[0].trim()) ? 1 : 0;
  lines.splice(at, 0, `# from hotmix.studio/i/${id}`);
  return lines.join('\n');
}
