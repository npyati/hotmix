/**
 * The Instruments pages: the list (what people published, then starters),
 * one instrument (its text, Play, where it came from, what changed, what was
 * made from it), publishing, and the reports page. Plain HTML in the
 * homepage's standards-manual look (site.css); no framework.
 */

import { escapeHtml as e, head, running, foot, LICENCE } from './html.js';
import { controllersOf, matchesQuery } from './modules.js';

const day = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The script that folds a foldableText pre: goes inside a page's <script> */
export const FOLD_SCRIPT = `      // Folding: a line with data-fold hides that many lines under it
      (() => {
        const lines = [...document.querySelectorAll('#text .ln')];
        const toggle = (ln) => {
          const shut = ln.classList.toggle('folded');
          ln.setAttribute('aria-expanded', String(!shut));
          const start = lines.indexOf(ln), count = Number(ln.dataset.fold);
          for (let i = start + 1; i <= start + count; i++) {
            const k = (lines[i].dataset.hiddenBy || '').split(' ').filter(Boolean);
            const next = shut ? [...k, String(start)] : k.filter((x) => x !== String(start));
            lines[i].dataset.hiddenBy = next.join(' ');
            lines[i].hidden = next.length > 0;
          }
        };
        for (const ln of lines) if (ln.dataset.fold) {
          ln.addEventListener('click', (ev) => { if (!getSelection().toString()) toggle(ln); });
          ln.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(ln); } });
        }
      })();`;

/**
 * An instrument's text as foldable lines: each line its own span, and a
 * line with indented lines under it carries data-fold (how many lines it
 * hides). The markers and the count are drawn in CSS, so the pre's
 * textContent stays exactly the text (Copy reads it).
 */
export function foldableText(text) {
  const lines = String(text).split('\n');
  const indent = (t) => t.match(/^ */)[0].length;
  const blank = (t) => t.trim() === '';
  return lines.map((line, n) => {
    let last = -1;
    if (!blank(line)) {
      for (let i = n + 1; i < lines.length; i++) {
        if (blank(lines[i])) continue;
        if (indent(lines[i]) <= indent(line)) break;
        last = i;
      }
    }
    const nl = n < lines.length - 1 ? '\n' : '';
    if (last < 0) return `<span class="ln"><span class="lt">${e(line)}</span>${nl}</span>`;
    const count = last - n;
    const label = `${count} line${count === 1 ? '' : 's'}`;
    return `<span class="ln" data-fold="${count}" role="button" tabindex="0" aria-expanded="true">`
      + `<span class="lt" data-hidden="${label}">${e(line)}</span>${nl}</span>`;
  }).join('');
}

export { controllersOf };

/**
 * How many published instruments come from each one, children and their
 * children: rows are { id, parent } of every published version; a starter's
 * slug counts too, as a parent. Map of id or slug -> count.
 */
export function descendantCounts(rows) {
  const parentOf = new Map(rows.map((r) => [r.id, r.parent]));
  const counts = new Map();
  for (const r of rows) {
    const seen = new Set([r.id]);
    for (let p = r.parent; p && !seen.has(p); p = parentOf.get(p)) {
      seen.add(p);
      counts.set(p, (counts.get(p) || 0) + 1);
    }
  }
  return counts;
}

/** "3 made from it", or nothing */
export const madeFrom = (n) => (n ? `${n} made from it` : '');

function entry({ href, no, name, desc, device }) {
  return `
      <li>
        <a class="entry" href="${e(href)}">
          <span class="no">${e(no)}</span>
          <span class="name">${e(name)}</span>
          <span class="desc">${e(desc)}</span>
          <span class="device">${e(device)}</span>
        </a>
      </li>`;
}

const starterEntry = (counts) => (s) => entry({
  href: `/i/${s.slug}/`,
  no: s.no,
  name: s.name,
  desc: [s.description, madeFrom(counts.get(s.slug))].filter(Boolean).join(' · '),
  device: s.controllers.join(', '),
});

// One of what's published (searchPublished in home/worker/modules.js): an
// instrument, or a module with its use line and how many use it
const publishedEntry = (p) => (p.kind === 'module' ? entry({
  href: `/i/${p.version}`,
  no: p.version,
  name: `${p.handle}/${p.name}`,
  desc: [p.description, `use ${p.handle}/${p.name} ${p.version}`, p.uses === 1 ? 'used in 1 instrument' : `used in ${p.uses} instruments`].filter(Boolean).join(' · '),
  device: 'module',
}) : entry({
  href: `/i/${p.version}`,
  no: p.version,
  name: p.name,
  desc: [p.description, `by ${p.handle}`, madeFrom(p.made)].filter(Boolean).join(' · '),
  device: ['instrument', ...controllersOf(p.row?.text || '')].join(', '),
}));

/**
 * /i/: a search, then what people published, instruments and modules in one
 * list, newest first, then the starters, smaller. `published` is what
 * searchPublished() found for `query`; counts: descendantCounts() of
 * everything published. Without published (the static fallback) it is the
 * starters alone.
 */
export function listPage({ starters, published = null, counts = new Map(), query = '' }) {
  const shown = starters.filter((s) => matchesQuery(query, `${s.name} ${s.description} ${s.controllers.join(' ')} starter instrument`));
  const starterList = `<ol class="catalogue rule">${shown.map(starterEntry(counts)).join('')}
    </ol>`;
  const top = head('HOT MIX: instruments', 'Instruments written in HOT MIX, to play, copy and change.', 'https://hotmix.studio/i/')
    + running('2.0');
  if (published === null) {
    return top + `

    <section class="cat-head">
      <h1 class="cat-title">Starters</h1>
      <p class="cat-note">The instruments HOT MIX opens with, to play and copy. Every published instrument grows from one of these.</p>
    </section>

    ${starterList}
` + foot;
  }
  return top + `

    <section class="cat-head">
      <h1 class="cat-title">Published</h1>
      <p class="cat-note">Instruments and modules people wrote, newest first. <a class="under" href="/publish">Publish yours</a> from the instrument: press publish beside save. A module is a block to use in any instrument: write its use line at the top, then its name under an oscillator or master.</p>
      <form class="cat-search" action="/i/" method="get" role="search">
        <input type="search" name="q" value="${e(query)}" maxlength="100" placeholder="Find an instrument or a module" aria-label="Find an instrument or a module">
        <button class="copy" type="submit">Search</button>${query ? `
        <a class="copy" href="/i/">Show all</a>` : ''}
      </form>
    </section>

    ${published.length
      ? `<ol class="catalogue rule">${published.map(publishedEntry).join('')}
    </ol>`
      : `<p class="empty rule">${query ? `Nothing published matches “${e(query)}”.` : 'Nothing published yet.'}</p>`}
${shown.length ? `
    <section class="cat-head minor">
      <h2 class="cat-title">Starters</h2>
      <p class="cat-note">The instruments HOT MIX opens with. Every published instrument grows from one of these.</p>
    </section>

    <div class="minor-list">${starterList}</div>
` : ''}` + foot;
}

function familyItem(node, current) {
  if (node.kind === 'starter') return `<li><a href="/i/${e(node.slug)}/"><span class="mono">${e(node.slug)}</span> ${e(node.name)}</a> <span class="muted">starter</span></li>`;
  if (node.kind === 'missing') return `<li><span class="mono">${e(node.id)}</span> <span class="muted">not published here</span></li>`;
  const label = `<span class="mono">${e(node.id)}</span> ${e(node.name)} <span class="muted">by ${e(node.handle)}</span>`;
  return node.id === current ? `<li aria-current="page">${label}</li>` : `<li><a href="/i/${e(node.id)}">${label}</a></li>`;
}

function diffTable(ops) {
  return ops.map((o) => {
    const cls = o.op === '+' ? 'add' : o.op === '-' ? 'del' : 'same';
    return `<span class="${cls}">${e(o.op)} ${e(o.text)}</span>`;
  }).join('\n');
}

/**
 * One published instrument. v: { id, name, description, handle, created,
 * text, version }; line: root first, ending with v; children; descendants,
 * how many published instruments come from it in all; changes:
 * { parentLabel, summary: [...], ops: [...] } or null; play and copy URLs.
 */
export function instrumentPage({ v, line, children, descendants = children.length, changes, play, copy, reported = false }) {
  const device = controllersOf(v.text);
  const deviceLine = device.length ? `\n        <p class="device">Controller: <span class="mono">${e(device.join(', '))}</span></p>` : '';
  const desc = v.description || `An instrument by ${v.handle}.`;
  return head(`${v.name}: a HOT MIX instrument`, desc, `https://hotmix.studio/i/${v.id}`)
    + running(v.id) + `

    <section class="starter">
      <div class="starter-head">
        <span class="no">${e(v.id)}</span>
        <h1 class="starter-title">${e(v.name)}</h1>
        ${v.description ? `<p class="starter-desc">${e(v.description)}</p>` : ''}
        <p class="device">By <span class="strong">${e(v.handle)}</span> · ${e(day(v.created))} · version ${e(v.version)}</p>${deviceLine}
        <p class="device">Shared under <a class="under" href="${LICENCE}">CC BY 4.0</a>.</p>
      </div>
      <div class="actions">
        <a class="play" href="${e(play)}">Play</a>
        <a class="copy" href="${e(copy)}">Copy to my instrument</a>
        <button class="copy" type="button" data-copy-text>Copy text</button>
        <a class="back mono" href="/i/">All instruments</a>
      </div>
    </section>

    <section class="family-wrap rule">
      <div class="family-col">
        <h2 class="made-title">Where it came from</h2>
        <ol class="family lineage">${line.map((n) => familyItem(n, v.id)).join('')}</ol>
      </div>
      <div class="family-col">
        <h2 class="made-title">Made from it</h2>
        ${descendants ? `<p class="made-count">${e(descendants === 1 ? '1 published instrument comes from it.' : `${descendants} published instruments come from it.`)}</p>` : ''}
        ${children.length
          ? `<ol class="family">${children.map((c) => familyItem({ kind: 'version', ...c }, v.id)).join('')}</ol>`
          : `<p class="muted">Nothing yet. Copy it to your instrument, change it, and publish.</p>`}
      </div>
    </section>
${changes ? `
    <section class="changes rule">
      <h2 class="made-title">What changed from ${e(changes.parentLabel)}</h2>
      ${changes.summary.length
        ? `<ul class="change-list">${changes.summary.map((s) => `<li>${e(s)}</li>`).join('')}</ul>`
        : `<p class="muted">Only comments changed.</p>`}
      <details class="line-diff">
        <summary>Every line</summary>
        <pre>${diffTable(changes.ops)}</pre>
      </details>
    </section>
` : ''}
    <section class="text rule">
      <pre id="text" class="foldable">${foldableText(v.text)}</pre>
    </section>

    <section class="report rule">
      ${reported
        ? `<p class="muted">Thank you. The report is with HOT MIX.</p>`
        : `<details>
        <summary>Report this instrument</summary>
        <form method="post" action="/i/${e(v.id)}/report" class="form">
          <label>What's wrong with it <textarea name="reason" rows="3" maxlength="1000" required></textarea></label>
          <button class="copy" type="submit">Send report</button>
        </form>
      </details>`}
    </section>
    <script>
      document.querySelector('[data-copy-text]').addEventListener('click', async (ev) => {
        try { await navigator.clipboard.writeText(document.getElementById('text').textContent); ev.target.textContent = 'Copied'; }
        catch { ev.target.textContent = 'Select the text to copy'; }
        setTimeout(() => { ev.target.textContent = 'Copy text'; }, 1600);
      });
${FOLD_SCRIPT}
    </script>
` + foot;
}

/** /publish: sign in or make an account, then publish the text the instrument sent */
export function publishPage({ handle }) {
  return head('Publish: HOT MIX', 'Publish an instrument to hotmix.studio/i.', 'https://hotmix.studio/publish')
    + running('2.9') + `

    <section class="cat-head">
      <h1 class="cat-title">Publish</h1>
      <p class="cat-note">Publishing puts the instrument's text at its own address, for anyone to play and copy. It can't be changed afterwards; publishing again adds the next version.</p>
    </section>

    <section class="publish rule" id="publish" data-handle="${e(handle || '')}">
      <div class="publish-col" id="account">
        <h2 class="made-title">You</h2>
        <div id="signed-in" ${handle ? '' : 'hidden'}>
          <p>Signed in as <span class="strong" id="me">${e(handle || '')}</span>. <button class="copy" type="button" id="sign-out">Sign out</button></p>
          <p class="muted">On another computer or phone, sign in by scanning the code with your phone, then add a passkey made there so it signs in by itself next time. <button class="copy" type="button" id="add-passkey">Add a passkey</button></p>
        </div>
        <div id="signed-out" ${handle ? 'hidden' : ''}>
          <p><button class="copy" type="button" id="sign-in">Sign in with a passkey</button></p>
          <form class="form" id="register">
            <p class="muted">New here? Choose a handle. Your device makes a passkey: no password, no email.</p>
            <label>Handle <input name="handle" autocomplete="username webauthn" autocapitalize="none" spellcheck="false" maxlength="24" pattern="[a-z0-9-]{2,24}" required></label>
            <button class="copy" type="submit">Make an account</button>
          </form>
        </div>
        <p class="form-note" id="account-note" role="status"></p>
      </div>

      <form class="publish-col form" id="details" hidden>
        <h2 class="made-title">The instrument</h2>
        <label>Name <input name="name" maxlength="60" required></label>
        <p class="muted" id="name-note" hidden>From the text's <span class="mono">name</span> line.</p>
        <label>What it is, in a line <input name="description" maxlength="280"></label>
        <p class="muted">Publishing shares the text under <a class="under" href="${LICENCE}">CC BY 4.0</a>: anyone may play, copy and change it, and credit comes back to you through its <span class="mono"># from</span> line.</p>
        <button class="play" type="submit">Publish</button>
        <p class="form-note" id="publish-note" role="status"></p>
      </form>
    </section>

    <section class="none rule" id="nothing" hidden>
      <p>Nothing to publish here yet. Open your instrument at <a class="under" href="https://play.hotmix.studio/">play.hotmix.studio</a> and press <span class="mono">publish</span> beside save.</p>
    </section>

    <section class="text rule" id="preview" hidden>
      <pre id="text"></pre>
    </section>
    <script src="/publish.js" defer></script>
` + foot;
}

/** /reports: what people reported, for the person who reviews them */
export function reportsPage({ reports }) {
  const rows = reports.map((r) => `
      <li class="report-row">
        <a href="/i/${e(r.version_id)}"><span class="mono">${e(r.version_id)}</span> ${e(r.name || '(gone)')}</a>
        <span class="muted">${e(day(r.created))}${r.hidden ? ' · hidden' : ''}</span>
        <p>${e(r.reason)}</p>
        <form method="post" action="/reports" class="inline-form">
          <input type="hidden" name="report" value="${e(r.id)}">
          <input type="hidden" name="version" value="${e(r.version_id)}">
          <button class="copy" name="action" value="hide">Hide the instrument</button>
          <button class="copy" name="action" value="dismiss">Dismiss</button>
        </form>
      </li>`).join('');
  return head('Reports: HOT MIX', 'Reports to review.', 'https://hotmix.studio/reports')
    + running('2.R') + `

    <section class="cat-head">
      <h1 class="cat-title">Reports</h1>
      <p class="cat-note">Hiding takes an instrument off the list and its page; its text stays in the database.</p>
    </section>
    ${reports.length ? `<ol class="reports rule">${rows}</ol>` : `<p class="empty rule">Nothing to review.</p>`}
` + foot;
}

/** A short page that says one thing */
export function messagePage(title, text) {
  return head(`${title}: HOT MIX`, text, 'https://hotmix.studio/i/')
    + running('2.0') + `

    <section class="cat-head">
      <h1 class="cat-title">${e(title)}</h1>
      <p class="cat-note">${e(text)} <a class="under" href="/i/">All instruments</a></p>
    </section>
` + foot;
}
