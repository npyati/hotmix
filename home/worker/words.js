/**
 * What a handle may be, and the word filter for handles and instrument
 * names. Text is the only thing people publish, so names, descriptions and
 * comment lines are the only places for abuse: the filter catches the worst
 * words in names and handles, and the report link catches the rest.
 */

// Slurs and the crudest words, matched inside a word after undoing the usual
// disguises (0 for o, 1 for i, $ for s, repeated letters, dots between)
const BLOCKED_ANYWHERE = [
  'nigger', 'nigga', 'faggot', 'wetback', 'tranny', 'raghead', 'towelhead',
  'cunt', 'nazi', 'hitler', 'kkk', 'paedo', 'cocksucker', 'motherfucker',
  'fuck', 'shit', 'whore', 'slut', 'bitch', 'vagina', 'porn',
];
// Words that are fine inside others ("torpedo", "grape", "raccoon", "assemble")
const BLOCKED_WORDS = [
  'ass', 'cock', 'dick', 'fag', 'fags', 'tit', 'tits', 'piss', 'jizz', 'twat', 'wank', 'cum',
  'kike', 'kikes', 'spic', 'spics', 'chink', 'chinks', 'gook', 'gooks', 'coon', 'coons',
  'beaner', 'beaners', 'dyke', 'dykes', 'retard', 'retards', 'retarded', 'rape', 'rapist',
  'raping', 'pedo', 'pedos', 'pedophile', 'penis',
];
// Words that hold a blocked one by accident
const ALLOWED = ['scunthorpe', 'shiitake', 'shitake'];

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '+': 't' };

/** Lowercase letters only, disguises undone, runs of a letter made one */
export function fold(text) {
  return String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[0134578@$!|+]/g, (c) => LEET[c] ?? c);
}

/** True when text holds a word the community doesn't take in a name */
export function blocked(text) {
  const words = fold(text).split(/[^a-z]+/).filter(Boolean);
  const squashed = (w) => w.replace(/(.)\1+/g, '$1');
  for (const word of words) {
    if (ALLOWED.some((ok) => word.includes(ok))) continue;
    const w = squashed(word);
    if (BLOCKED_WORDS.includes(word) || BLOCKED_WORDS.includes(w)) return true;
    if (BLOCKED_ANYWHERE.some((b) => word.includes(b) || (squashed(b).length >= 4 && w.includes(squashed(b))))) return true;
  }
  // Letters spaced or dotted apart: "f.u.c.k", "n i g g e r"
  const runs = [];
  let run = '';
  for (const word of words) {
    if (word.length === 1) run += word;
    else { if (run.length > 2) runs.push(run); run = ''; }
  }
  if (run.length > 2) runs.push(run);
  return runs.some((r) => BLOCKED_ANYWHERE.some((b) => r.includes(b) || (squashed(b).length >= 4 && squashed(r).includes(squashed(b))))
    || BLOCKED_WORDS.includes(r));
}

const RESERVED = new Set([
  'admin', 'administrator', 'root', 'hotmix', 'hot-mix', 'moderator', 'mod', 'staff', 'support',
  'help', 'official', 'system', 'anthropic', 'claude', 'starters', 'starter', 'publish', 'reports',
  'api', 'signin', 'signout', 'account', 'instruments', 'community', 'null', 'undefined',
]);

/** Why a handle can't be used, or null when it can */
export function handleProblem(handle) {
  const h = String(handle ?? '');
  if (!/^[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/.test(h) || h.length < 2) {
    return 'A handle is 2 to 24 lowercase letters, digits or hyphens, starting and ending with a letter or digit.';
  }
  if (h.includes('--')) return 'A handle has no double hyphens.';
  if (RESERVED.has(h)) return 'That handle is kept for HOT MIX.';
  if (blocked(h.replace(/-/g, ' ')) || blocked(h)) return 'Choose another handle.';
  return null;
}

/** Why an instrument's name can't be used, or null */
export function nameProblem(name) {
  const n = String(name ?? '').trim();
  if (!n) return 'Give it a name.';
  if (n.length > 60) return 'Keep the name to 60 characters.';
  if (blocked(n)) return 'Choose another name.';
  return null;
}
