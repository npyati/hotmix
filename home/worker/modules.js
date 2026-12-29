/**
 * Modules on hotmix.studio (CL-120): a published text that has `module`
 * blocks offers them to everyone. They are found by their author's handle
 * and their name (use nick/tape-echo), and pinned by the version id of the
 * text they're in (use nick/tape-echo 3f9a1c0b2e). Nothing is stored apart
 * from the text: the names are read from it, and how many instruments use
 * a module is counted from the `use` lines in what's published.
 */

const MODULE_LINE = /^module[ \t]+([A-Za-z_][A-Za-z0-9_-]*)[ \t]*(?:#.*)?$/;
const USE_LINE = /^use[ \t]+(\S+)(?:[ \t]+([0-9a-f]{10}))?[ \t]*(?:#.*)?$/i;
const ID_REF = /^(?:https?:\/\/)?(?:www\.)?hotmix\.studio\/i\/([0-9a-f]{10})\/?$/i;

/** The modules a text offers: ['tape-echo', ...] */
export function moduleNames(text) {
  const names = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = MODULE_LINE.exec(line);
    if (m && !names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/** What a text uses: [{ handle, name } | { id }] */
export function usesIn(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = USE_LINE.exec(line);
    if (!m) continue;
    const id = ID_REF.exec(m[1]);
    if (id) { out.push({ id: id[1].toLowerCase() }); continue; }
    const ref = /^([a-z0-9][a-z0-9_-]{0,30})\/([A-Za-z_][A-Za-z0-9_-]*)$/i.exec(m[1]);
    if (ref) out.push({ handle: ref[1].toLowerCase(), name: ref[2] });
  }
  return out;
}

/**
 * Every module published, newest version of each first:
 * [{ handle, name, version, description, created, uses }] from versions
 * rows ({ id, handle, description, text, created }, newest first).
 */
export function moduleIndex(rows) {
  const latest = new Map();
  const versionsOf = new Map(); // "handle/name" -> Set of ids
  for (const row of rows) {
    for (const name of moduleNames(row.text)) {
      const key = `${row.handle}/${name}`;
      if (!versionsOf.has(key)) versionsOf.set(key, new Set());
      versionsOf.get(key).add(row.id);
      if (!latest.has(key)) latest.set(key, { handle: row.handle, name, version: row.id, description: row.description || '', created: row.created, uses: 0 });
    }
  }
  for (const row of rows) {
    const counted = new Set();
    for (const use of usesIn(row.text)) {
      for (const [key, ids] of versionsOf) {
        if (counted.has(key) || ids.has(row.id)) continue;
        if ((use.id && ids.has(use.id)) || (use.handle && key === `${use.handle}/${use.name}`)) {
          latest.get(key).uses++;
          counted.add(key);
        }
      }
    }
  }
  return [...latest.values()];
}

/**
 * One search over what's published (CL-125), newest first: every instrument
 * and every module, as
 *   { kind: 'instrument', name, handle, version, description, created, made }
 *   { kind: 'module', name, handle, version, description, created, uses }
 * An instrument also has its `row`. `counts` says how many were made from
 * each version. Every word of the query has to be somewhere in the name,
 * handle, description, controllers or kind.
 */
export function searchPublished(rows, query = '', counts = new Map()) {
  const all = [
    ...rows.map((row) => ({ kind: 'instrument', name: row.name, handle: row.handle, version: row.id, description: row.description || '', created: row.created, made: counts.get(row.id) || 0, row })),
    ...moduleIndex(rows).map((m) => ({ kind: 'module', ...m })),
  ].sort((a, b) => b.created - a.created);
  return all.filter((entry) => matchesQuery(query, `${entry.handle}/${entry.name} ${entry.description} ${entry.kind} ${entry.row ? controllersOf(entry.row.text || '').join(' ') : ''}`));
}

/** Whether every word of a query is in the text */
export function matchesQuery(query, text) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const within = text.toLowerCase();
  return words.every((w) => within.includes(w));
}

/** What a text's `device <name> = <match>` lines name */
export const controllersOf = (text) => [...String(text).matchAll(/^device\s+[^\s=]+\s*=\s*(.+?)\s*$/gm)].map((m) => m[1]);
