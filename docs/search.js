/**
 * Search, on every docs page: the box behind "search" in the top line,
 * `/` or Cmd/Ctrl + K. It follows DocSearch and Pagefind, the search most
 * documentation sites have: results as you type, each one a section, and
 * Enter goes to the first. Everything happens in the page; nothing typed
 * is sent anywhere.
 *
 * Run locally with a code agent wired up (claude-live-plugin.js), a line
 * above the results also asks that agent, which answers from the docs with
 * links to the sections it used. It runs only when chosen: a click, or
 * Cmd/Ctrl + Enter. The published site has no agent, so no such line.
 */
import { buildIndex, createSearch, docsText, linkTo, snippet } from './search-index.js';

const SOURCES = import.meta.glob('./*.html', { query: '?raw', import: 'default' });

let loading = null;
/** The index and the search over it, made once, on first use */
function load() {
  loading ??= (async () => {
    const files = Object.fromEntries(await Promise.all(
      Object.entries(SOURCES).map(async ([path, get]) => [path.slice(2), await get()])));
    const index = buildIndex((file) => files[file] ?? '');
    return { index, search: createSearch(index) };
  })();
  loading.catch(() => { loading = null; }); // offline, say: the next opening tries again
  return loading;
}

let agentAsked = null;
/** The code agent's name when the dev server has one ready, else null */
function agent() {
  if (import.meta.env.PROD) return Promise.resolve(null);
  agentAsked ??= fetch('/api/claude/ping')
    .then((r) => (r.ok ? r.json() : null))
    .then((status) => (status?.ok ? status.label : null))
    .catch(() => null);
  return agentAsked;
}

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * The agent's answer as nodes: paragraphs, lists, bold, code, examples, and
 * links, but only to sections that exist. All of it goes in as text, never
 * as HTML.
 */
export function answerNodes(text, links) {
  const inline = (parent, line) => {
    const parts = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
    let at = 0;
    for (const m of line.matchAll(parts)) {
      parent.append(line.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[1]) parent.append(el('code', '', m[1]));
      else if (m[2]) inline(parent.appendChild(el('strong')), m[2]);
      else if (links.has(m[4])) {
        const a = parent.appendChild(el('a'));
        inline(a, m[3]);
        a.setAttribute('href', m[4]);
      } else inline(parent, m[3]);
    }
    parent.append(line.slice(at));
  };
  const out = [];
  // Odd pieces are fenced blocks; one still arriving has no closing fence yet
  text.split('```').forEach((piece, i) => {
    if (i % 2) {
      const [, language, body] = piece.match(/^([\w-]*)[ \t]*\n?([\s\S]*)$/);
      out.push(el('pre', language === 'hotmix' ? 'hotmix' : '', body.replace(/\s+$/, '')));
      return;
    }
    for (const block of piece.split(/\n\s*\n/)) {
      let list = null;
      let p = null;
      for (const line of block.split('\n')) {
        const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)$/);
        if (item) {
          p = null;
          if (!list) { list = el('ul'); out.push(list); }
          inline(list.appendChild(el('li')), item[1]);
        } else if (line.trim()) {
          list = null;
          if (!p) { p = el('p'); out.push(p); } else p.append(' ');
          inline(p, line.trim());
        }
      }
    }
  });
  return out;
}

/** Ask the dev server's agent; calls onText with the answer so far */
async function ask(question, { index, search }, onText, signal) {
  // Each page as a file it can read, and the likeliest sections with the question
  const pages = {};
  for (const section of index) (pages[section.file.replace(/\.html$/, '.md')] ??= []).push(section);
  const response = await fetch('/api/claude/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      passages: docsText(search(question, 12).map((r) => r.section)),
      pages: Object.fromEntries(Object.entries(pages).map(([name, sections]) => [name, docsText(sections)])),
    }),
    signal,
  });
  if (!response.ok) throw new Error(await response.text());

  let text = '';
  let problem = null;
  const handle = (ev) => {
    if (ev.type === 'stream_event' && ev.event?.type === 'content_block_start' && ev.event.content_block?.type === 'text') {
      text = ''; // what it said before reading a page isn't the answer
    } else if (ev.type === 'stream_event' && ev.event?.delta?.type === 'text_delta') {
      text += ev.event.delta.text;
      onText(text);
    } else if (ev.type === 'result' && ev.is_error) problem = ev.result || 'The agent returned an error.';
    else if (ev.type === 'server_error') problem = ev.error;
  };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      let ev = null;
      try { ev = JSON.parse(line); } catch (e) { continue; }
      handle(ev);
    }
  }
  if (problem) throw new Error(problem);
  if (!text.trim()) throw new Error('No answer came back.');
}

/** Wire the top line's search button; `wireExamples(root)` makes an answer's example playable */
export function setupSearch(button, { wireExamples }) {
  let dialog = null;
  let input, askRow, results, answer, status;
  let ready = null; // { index, search }
  let agentName = null;
  let selected = -1; // which option Enter opens; the ask line is 0 when it shows
  let asking = null;

  const options = () => [...dialog.querySelectorAll('[role="option"]:not([hidden])')];
  const select = (i) => {
    const all = options();
    selected = all.length ? Math.max(0, Math.min(i, all.length - 1)) : -1;
    all.forEach((o, n) => o.setAttribute('aria-selected', String(n === selected)));
    const on = all[selected];
    if (on) {
      input.setAttribute('aria-activedescendant', on.id);
      on.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };

  const stopAsking = () => { asking?.abort(); asking = null; };

  function render() {
    const query = input.value.trim();
    stopAsking();
    answer.hidden = true;
    answer.replaceChildren();
    results.hidden = false;
    results.replaceChildren();
    results.scrollTop = 0;
    askRow.hidden = !(agentName && query);
    askRow.querySelector('.search-title').textContent = `Ask ${agentName}: “${query}”`;
    if (!query) { status.textContent = ''; select(-1); return; }
    if (!ready) { status.textContent = 'Loading…'; return; }

    const found = ready.search(query);
    found.forEach(({ section, words }, i) => {
      const a = el('a', 'search-result');
      a.id = `search-result-${i}`;
      a.href = linkTo(section);
      a.tabIndex = -1;
      a.setAttribute('role', 'option');
      const head = a.appendChild(el('span', 'search-head'));
      head.append(el('span', 'search-title', section.title));
      if (section.title !== section.page) head.append(el('span', 'search-page', section.page));
      const line = a.appendChild(el('span', 'search-snippet'));
      for (const [text, match] of snippet(section, words)) line.append(match ? el('mark', '', text) : text);
      results.append(a);
    });
    status.textContent = found.length ? '' : `Nothing in the docs for “${query}”.`;
    // Enter goes to the first result; with none, it asks
    select(found.length && !askRow.hidden ? 1 : 0);
  }

  async function askNow() {
    const question = input.value.trim();
    if (!agentName || !question || !ready) return;
    stopAsking();
    const mine = asking = new AbortController();
    const current = () => asking === mine;
    askRow.hidden = true;
    results.hidden = true;
    results.replaceChildren(); // nothing hidden stays selectable
    select(-1);
    answer.hidden = false;
    answer.replaceChildren();
    status.textContent = `${agentName} is reading the docs…`;
    const links = new Set(ready.index.map(linkTo));
    let latest = '';
    try {
      await ask(question, ready, (text) => {
        if (!current()) return;
        latest = text;
        answer.replaceChildren(...answerNodes(text, links));
      }, mine.signal);
      if (!current()) return;
      answer.replaceChildren(...answerNodes(latest, links));
      wireExamples(answer);
      status.textContent = `Answered by ${agentName} from these docs. It can be wrong: the links are the source.`;
    } catch (e) {
      if (!current()) return;
      status.textContent = `${agentName} couldn't answer: ${e.message}`;
    }
    if (!current()) return;
    asking = null;
    const back = el('button', 'search-back', 'show search results');
    back.type = 'button';
    back.addEventListener('click', () => { render(); input.focus(); });
    answer.append(back);
  }

  function build() {
    dialog = el('dialog', 'docs-search');
    dialog.setAttribute('aria-label', 'Search the docs');
    dialog.innerHTML = `
      <div class="search-line">
        <input type="search" placeholder="Search the docs" aria-label="Search the docs" role="combobox"
          aria-expanded="true" aria-controls="search-options" aria-autocomplete="list"
          autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
        <button type="button" class="search-close">close</button>
      </div>
      <div id="search-options" class="search-options" role="listbox" aria-label="Results">
        <div id="search-ask" class="search-ask" role="option" hidden><span class="search-title"></span><kbd>Cmd/Ctrl + Enter</kbd></div>
        <div class="search-results" role="presentation"></div>
      </div>
      <div class="search-answer" hidden></div>
      <p class="search-status" role="status"></p>`;
    input = dialog.querySelector('input');
    askRow = dialog.querySelector('.search-ask');
    results = dialog.querySelector('.search-results');
    answer = dialog.querySelector('.search-answer');
    status = dialog.querySelector('.search-status');
    document.body.append(dialog);

    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        select(selected + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if ((e.metaKey || e.ctrlKey) && agentName) askNow();
        else options()[selected]?.click();
      }
    });
    askRow.addEventListener('click', askNow);
    // A result on this same page only moves it, so the box has to close itself
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close(); // the page around the box
      const link = e.target.closest('a[href^="./"]');
      if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey) dialog.close();
    });
    dialog.querySelector('.search-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', stopAsking);
  }

  function open() {
    if (!dialog) build();
    if (dialog.open) return;
    dialog.showModal();
    input.focus();
    input.select();
    load().then((loaded) => {
      if (ready) return;
      ready = loaded;
      render();
    }, () => { status.textContent = "The search couldn't load. Close it and try again."; });
    agent().then((name) => {
      if (!name || agentName) return;
      agentName = name;
      input.placeholder = `Search the docs, or ask ${name}`;
      render();
    });
  }

  button.addEventListener('click', open);
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    const slash = e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
    if (slash || (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey)) {
      e.preventDefault();
      open();
    }
  });
}
