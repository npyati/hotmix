/**
 * What the docs search looks through: every page's own HTML plus the parts
 * the app's definitions generate (the reference, the commands, the chord
 * table), cut into sections at each heading that has an address. Each
 * attribute and each command is a section of its own, so a search for one
 * lands on it.
 *
 * Strings only (no DOM), so test/docs-search.test.js runs the same code.
 */
import { PAGES } from './pages.js';
import { referenceHTML, chordsHTML } from './reference.js';
import { commandsHTML, controllersHTML, keyboardHTML } from './commands.js';

const GENERATED = {
  reference: referenceHTML, chords: chordsHTML, commands: commandsHTML,
  controllers: controllersHTML, keys: keyboardHTML,
};

const decode = (text) => text
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

/** HTML as reading text: examples keep their lines, everything else flows */
function plain(html) {
  const blocks = [];
  const flowed = html
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/g, (_, inner) => {
      blocks.push(decode(inner.replace(/<[^>]+>/g, '')).replace(/^\n+|\s+$/g, ''));
      return ` \u0000${blocks.length - 1}\u0000 `;
    })
    .replace(/<\/?(code|b|i|em|strong|a|span)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ');
  const prose = decode(flowed).replace(/\s+/g, ' ').trim();
  return {
    prose: prose.replace(/\u0000\d+\u0000/g, ' ').replace(/\s+/g, ' ').trim(),
    full: prose.replace(/ ?\u0000(\d+)\u0000 ?/g, (_, i) => `\n\n${blocks[i]}\n\n`).trim(),
    examples: blocks.join('\n'),
  };
}

const titleText = (html) => plain(html.replace(/<a class="ref-guide"[\s\S]*?<\/a>/g, '')).prose;

/** One page's sections: [{ file, page, id, title, prose, examples, full }] */
export function sectionsOf(file, page, html) {
  const main = (html.match(/<main[^>]*>([\s\S]*)<\/main>/)?.[1] ?? html)
    .replace(/<div data-generate="(\w+)">[\s\S]*?<\/div>/g, (_, what) => GENERATED[what]?.() ?? '');
  const out = [];
  // A new section starts at a heading, or at a table row with an address
  const starts = /<(h[1-4])\b([^>]*)>([\s\S]*?)<\/\1>|<tr id="([^"]+)"><td>([\s\S]*?)<\/td>/g;
  const found = [...main.matchAll(starts)];
  let entry = ''; // the reference entry an attribute belongs to
  found.forEach((m, i) => {
    const before = main.slice(i ? found[i - 1].index : 0, m.index);
    // The reference puts the address on the box around the heading
    const box = before.match(/<(section|div)\b[^>]*\bid="([^"]+)"[^>]*>\s*$/)?.[2];
    const id = m[4] ?? m[2].match(/\bid="([^"]+)"/)?.[1] ?? box ?? '';
    const name = titleText(m[4] ? m[5] : m[3]);
    if (m[1] === 'h3' && box) entry = name;
    const title = m[1] === 'h4' && entry ? `${entry} ${name}` : name;
    const body = main.slice(m.index + m[0].length, found[i + 1]?.index ?? main.length);
    out.push({ file, page, id: m[1] === 'h1' ? '' : id, title, ...plain(body) });
  });
  return out;
}

/** Every section of every page. `htmlOf(file)` gives a page's source */
export function buildIndex(htmlOf) {
  return PAGES.flatMap(({ file, title }) => sectionsOf(file, title, htmlOf(file)));
}

export const linkTo = (section) => `./${section.file}${section.id ? `#${section.id}` : ''}`;

/** The whole guide as one text, each section under its address, for the agent */
export function docsText(index) {
  return index.map((s) => `## ${s.page === s.title ? s.title : `${s.page}: ${s.title}`}\nlink: ${linkTo(s)}\n\n${s.full}`).join('\n\n');
}

// ---- Finding ------------------------------------------------------------

// What people call things that the docs call something else
const ALSO = {
  lpf: ['lowpass'], hpf: ['highpass'], bpf: ['bandpass'], bpm: ['tempo'], portamento: ['glide'], slide: ['glide'],
  adsr: ['envelope'], echo: ['delay'], overdrive: ['distortion'], bitcrush: ['crush'], lofi: ['crush', 'tape'],
  equalizer: ['eq'], supersaw: ['unison'], download: ['save'], export: ['save', 'recording'], bounce: ['recording'],
  polyphony: ['mono', 'voices'], poly: ['mono', 'voices'], velocity: ['vel'], q: ['resonance'], knob: ['cc'], macro: ['variable'], ai: ['agent'], shortcut: ['shortcuts', 'keys'],
};

const QUIET = new Set(('a an and are as at be by can cant could do does dont for from get give has have how i if in into is it its ' +
  'make me my of on or set should so some that the their them there this to use using want was what when where which why will with you your').split(' '));

const wordsOf = (text) => text.toLowerCase().match(/[a-z0-9#]+/g) ?? [];
// modulate, modulated and modulation are one word here
const stem = (word) => {
  const cut = word.replace(/(ations?|ating|ated|ates?|ators?|ings?|ed|es|s|e)$/, '');
  return cut.length >= 3 ? cut : word;
};

/** What to look for: each term is a list of words, any one of which will do */
export function termsOf(query) {
  const all = wordsOf(query);
  const wanted = all.filter((w) => !QUIET.has(w));
  const words = wanted.length ? wanted : all;
  const terms = [];
  for (let i = 0; i < words.length; i++) {
    const term = [words[i], ...(ALSO[words[i]] ?? [])];
    // "low pass" is lowpass, "cut off" is cutoff
    if (i > 0) term.joined = words[i - 1] + words[i];
    terms.push(term);
  }
  return terms;
}

/** Make a search over an index: search(query) → [{ section, terms }] best first */
export function createSearch(index) {
  const bag = (text) => {
    const words = new Map();
    for (const w of wordsOf(text)) words.set(w, (words.get(w) ?? 0) + 1);
    return { words, stems: new Set([...words.keys()].map(stem)) };
  };
  const rows = index.map((section) => ({
    section,
    fields: [[12, bag(section.title)], [3, bag(section.page)], [2, bag(section.prose)], [1, bag(section.examples)]],
  }));
  const known = new Set(rows.flatMap((r) => r.fields.flatMap(([, f]) => [...f.words.keys()])));

  // How well one word sits in one field: itself, another form of it, or its start
  const hit = (field, word) => {
    if (field.words.has(word)) return 1 + Math.min(field.words.get(word) - 1, 4) * 0.1;
    if (field.stems.has(stem(word))) return 0.8;
    if (word.length >= 2) for (const w of field.words.keys()) if (w.startsWith(word)) return 0.5;
    return 0;
  };

  return function search(query, limit = 20) {
    let terms = termsOf(query);
    if (!terms.length) return [];
    // Two words that the docs write as one count as that one
    terms = terms.flatMap((term, i) => {
      if (terms[i + 1]?.joined && known.has(terms[i + 1].joined)) return [];
      return [term.joined && known.has(term.joined) ? [term.joined] : [...term]];
    });

    const scored = rows.map(({ section, fields }) => ({
      section,
      hits: terms.map((term) => fields.reduce((sum, [weight, field]) =>
        sum + weight * Math.max(...term.map((w, i) => hit(field, w) * (i ? 0.7 : 1))), 0)),
      titleWords: fields[0][1].words.size,
    }));
    // A word that few sections have says more than one most have
    const rarity = terms.map((_, t) => Math.log(1 + rows.length / (1 + scored.filter((r) => r.hits[t]).length)));
    const ranked = scored.map((r) => {
      const matched = r.hits.filter(Boolean).length;
      const sum = r.hits.reduce((total, h, t) => total + h * rarity[t], 0);
      // A section with every word comes first; a short title that is the words beats a long one
      return { ...r, matched, score: sum * (matched / terms.length) ** 2 * (1 + 0.5 / Math.max(1, r.titleWords)) };
    }).filter((r) => r.matched >= Math.ceil(terms.length / 2));
    ranked.sort((a, b) => b.score - a.score);
    const words = [...new Set(terms.flat())];
    return ranked.slice(0, limit).map(({ section }) => ({ section, words }));
  };
}

/** A line from the section around the first word that matches: [[text, isMatch], …] */
export function snippet(section, words, length = 150) {
  const text = section.prose || section.examples.replace(/\s+/g, ' ');
  const is = (w) => {
    const low = w.toLowerCase();
    return words.some((q) => low.startsWith(q) || stem(low) === stem(q));
  };
  const tokens = text.split(/([A-Za-z0-9#]+)/); // odd ones are words
  const first = tokens.findIndex((t, i) => i % 2 && is(t));
  let start = 0;
  if (first > 0) {
    let back = 0;
    start = first;
    while (start > 0 && back < 50) { start--; back += tokens[start].length; }
  }
  const out = start > 0 ? [['… ', false]] : [];
  let used = 0;
  let i = start;
  for (; i < tokens.length && used < length; i++) {
    if (!tokens[i]) continue;
    used += tokens[i].length;
    out.push([tokens[i], i % 2 === 1 && is(tokens[i])]);
  }
  if (i < tokens.length) out.push([' …', false]);
  return out;
}
