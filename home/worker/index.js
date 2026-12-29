/**
 * hotmix.studio: the homepage's static pages (site/) plus Instruments, the
 * community. Static files are served by Cloudflare before this script runs;
 * the script sees /i/ (listed first in wrangler.jsonc's run_worker_first),
 * and any address with no file: /i/<id>, /publish, /reports and /api/*.
 *
 * Accounts are passkeys only (webauthn.js); a signed-in account can add
 * more, one per device. A published version is
 * immutable and addressed by the hash of its text (ids.js); its parent is
 * the `# from` line in that text. D1 holds it all (migrations/).
 */

import { versionId, isVersionId, parentOf, withFrom, normalizeText, sha256Hex } from './ids.js';
import { summarizeDiff, lineDiff } from './diff.js';
import { handleProblem, nameProblem, blocked } from './words.js';
import { verifyRegistration, verifyAssertion, randomBase64Url } from './webauthn.js';
import { listPage, instrumentPage, publishPage, reportsPage, messagePage, descendantCounts } from './pages.js';
import { STARTERS } from './starters.js';
import { encodeShare } from './share.js';
import { readName, writeName } from './doc-name.js';
import { moduleIndex, moduleNames, searchPublished } from './modules.js';

const SESSION_COOKIE = 'hm_session';
const SESSION_DAYS = 90;
const CHALLENGE_MS = 5 * 60 * 1000;
const MAX_TEXT = 200_000;
const MAX_DESCRIPTION = 280;

const starterBySlug = new Map(STARTERS.map((s) => [s.slug, s]));

const html = (body, status = 200, headers = {}) => new Response(body, {
  status,
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers },
});
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
});
const fail = (error, status = 400) => json({ error }, status);

/** Where passkeys belong: hotmix.studio, or localhost under wrangler dev */
function site(env) {
  return { rpId: env.RP_ID || 'hotmix.studio', origin: env.ORIGIN || 'https://hotmix.studio', play: env.PLAY || 'https://play.hotmix.studio/' };
}

const playUrl = async (env, text) => `${site(env).play}#doc=${await encodeShare(text)}`;

// ---------------------------------------------------------------------------
// Sessions

function cookieValue(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

async function currentAccount(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  const row = await env.DB.prepare(
    'SELECT accounts.id, accounts.handle FROM sessions JOIN accounts ON accounts.id = sessions.account_id WHERE token_hash = ? AND expires > ?'
  ).bind(await sha256Hex(token), Date.now()).first();
  return row || null;
}

function sessionCookie(env, token, maxAge) {
  // Secure holds on localhost too, so wrangler dev behaves the same
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

async function startSession(env, accountId) {
  const token = randomBase64Url(32);
  await env.DB.prepare('INSERT INTO sessions (token_hash, account_id, expires) VALUES (?, ?, ?)')
    .bind(await sha256Hex(token), accountId, Date.now() + SESSION_DAYS * 864e5).run();
  return sessionCookie(env, token, SESSION_DAYS * 86400);
}

/** Posts come only from our own pages */
function sameOrigin(request, env) {
  const origin = request.headers.get('origin');
  return origin === site(env).origin;
}

async function readJson(request) {
  if (!(request.headers.get('content-type') || '').startsWith('application/json')) throw new Error('Send JSON.');
  const length = Number(request.headers.get('content-length') || 0);
  if (length > MAX_TEXT * 2) throw new Error('That is too long to publish.');
  return request.json();
}

// ---------------------------------------------------------------------------
// Passkeys

async function takeChallenge(env, id, kind) {
  const row = await env.DB.prepare('SELECT * FROM challenges WHERE id = ? AND kind = ?').bind(String(id || ''), kind).first();
  await env.DB.prepare('DELETE FROM challenges WHERE id = ? OR expires < ?').bind(String(id || ''), Date.now()).run();
  if (!row || row.expires < Date.now()) throw new Error('That took too long. Try again.');
  return row;
}

async function registerOptions(request, env) {
  const { handle } = await readJson(request);
  const wanted = String(handle || '').trim().toLowerCase();
  const problem = handleProblem(wanted);
  if (problem) return fail(problem);
  if (await env.DB.prepare('SELECT 1 FROM accounts WHERE handle = ?').bind(wanted).first()) return fail('That handle is taken.');
  const id = randomBase64Url(16);
  const challenge = randomBase64Url(32);
  const userHandle = randomBase64Url(16);
  await env.DB.prepare('INSERT INTO challenges (id, challenge, kind, handle, user_handle, expires) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, challenge, 'register', wanted, userHandle, Date.now() + CHALLENGE_MS).run();
  return json({
    challengeId: id,
    options: {
      challenge,
      rp: { id: site(env).rpId, name: 'HOT MIX' },
      user: { id: userHandle, name: wanted, displayName: wanted },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      attestation: 'none',
      timeout: CHALLENGE_MS,
    },
  });
}

async function registerVerify(request, env) {
  const { challengeId, credential } = await readJson(request);
  const row = await takeChallenge(env, challengeId, 'register');
  let checked;
  try {
    checked = await verifyRegistration(credential?.response || {}, { challenge: row.challenge, ...site(env) });
  } catch (e) {
    return fail(`The passkey didn't check out: ${e.message}.`);
  }
  if (await env.DB.prepare('SELECT 1 FROM accounts WHERE handle = ?').bind(row.handle).first()) return fail('That handle is taken.');
  const now = Date.now();
  const account = await env.DB.prepare('INSERT INTO accounts (handle, user_handle, created) VALUES (?, ?, ?) RETURNING id')
    .bind(row.handle, row.user_handle, now).first();
  await env.DB.prepare('INSERT INTO credentials (id, account_id, jwk, alg, sign_count, created) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(checked.credentialId, account.id, JSON.stringify(checked.jwk), checked.alg, checked.signCount, now).run();
  return json({ handle: row.handle }, 200, { 'set-cookie': await startSession(env, account.id) });
}

/** Another passkey for the signed-in account: its own device, the same user */
async function addPasskeyOptions(env, account) {
  const row = await env.DB.prepare('SELECT user_handle FROM accounts WHERE id = ?').bind(account.id).first();
  const { results } = await env.DB.prepare('SELECT id FROM credentials WHERE account_id = ?').bind(account.id).all();
  const id = randomBase64Url(16);
  const challenge = randomBase64Url(32);
  await env.DB.prepare('INSERT INTO challenges (id, challenge, kind, handle, user_handle, expires) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, challenge, 'add', account.handle, row.user_handle, Date.now() + CHALLENGE_MS).run();
  return json({
    challengeId: id,
    options: {
      challenge,
      rp: { id: site(env).rpId, name: 'HOT MIX' },
      user: { id: row.user_handle, name: account.handle, displayName: account.handle },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      // The passkeys it has already, so a device that holds one says so
      excludeCredentials: results.map((c) => ({ type: 'public-key', id: c.id })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      attestation: 'none',
      timeout: CHALLENGE_MS,
    },
  });
}

async function addPasskeyVerify(request, env, account) {
  const { challengeId, credential } = await readJson(request);
  const row = await takeChallenge(env, challengeId, 'add');
  if (row.handle !== account.handle) return fail('That was started from another account. Try again.', 403);
  let checked;
  try {
    checked = await verifyRegistration(credential?.response || {}, { challenge: row.challenge, ...site(env) });
  } catch (e) {
    return fail(`The passkey didn't check out: ${e.message}.`);
  }
  if (await env.DB.prepare('SELECT 1 FROM credentials WHERE id = ?').bind(checked.credentialId).first()) return fail('That passkey is already on an account.');
  await env.DB.prepare('INSERT INTO credentials (id, account_id, jwk, alg, sign_count, created) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(checked.credentialId, account.id, JSON.stringify(checked.jwk), checked.alg, checked.signCount, Date.now()).run();
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM credentials WHERE account_id = ?').bind(account.id).first();
  return json({ handle: account.handle, passkeys: n });
}

async function loginOptions(env) {
  const id = randomBase64Url(16);
  const challenge = randomBase64Url(32);
  await env.DB.prepare('INSERT INTO challenges (id, challenge, kind, expires) VALUES (?, ?, ?, ?)')
    .bind(id, challenge, 'login', Date.now() + CHALLENGE_MS).run();
  return json({ challengeId: id, options: { challenge, rpId: site(env).rpId, userVerification: 'preferred', timeout: CHALLENGE_MS } });
}

async function loginVerify(request, env) {
  const { challengeId, credential } = await readJson(request);
  const row = await takeChallenge(env, challengeId, 'login');
  const stored = await env.DB.prepare(
    'SELECT credentials.*, accounts.handle FROM credentials JOIN accounts ON accounts.id = credentials.account_id WHERE credentials.id = ?'
  ).bind(String(credential?.id || '')).first();
  if (!stored) return fail('This passkey has no account here.', 401);
  let checked;
  try {
    checked = await verifyAssertion(credential.response || {}, { challenge: row.challenge, ...site(env) },
      { jwk: JSON.parse(stored.jwk), alg: stored.alg, signCount: stored.sign_count });
  } catch (e) {
    return fail(`Sign-in didn't check out: ${e.message}.`, 401);
  }
  await env.DB.prepare('UPDATE credentials SET sign_count = ? WHERE id = ?').bind(checked.signCount, stored.id).run();
  return json({ handle: stored.handle }, 200, { 'set-cookie': await startSession(env, stored.account_id) });
}

async function signOut(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie(env, '', 0) });
}

// ---------------------------------------------------------------------------
// Instruments

const VERSION_COLUMNS = 'versions.id, versions.parent, versions.name, versions.description, versions.text, versions.created, versions.account_id, versions.hidden, accounts.handle';

async function getVersion(env, id) {
  return env.DB.prepare(`SELECT ${VERSION_COLUMNS} FROM versions JOIN accounts ON accounts.id = versions.account_id WHERE versions.id = ?`)
    .bind(id).first();
}

/** Root first, ending with v: starters, published versions, or one not published here */
async function lineOf(env, v) {
  const line = [{ kind: 'version', ...v }];
  let parent = v.parent;
  for (let i = 0; parent && i < 30; i++) {
    if (starterBySlug.has(parent)) { line.unshift({ kind: 'starter', ...starterBySlug.get(parent) }); break; }
    const p = isVersionId(parent) ? await getVersion(env, parent) : null;
    if (!p) { line.unshift({ kind: 'missing', id: parent }); break; }
    line.unshift({ kind: 'version', ...p });
    parent = p.parent;
  }
  return line;
}

/** Version n: one more than the run of the same author's versions above it */
function versionNumber(line) {
  const self = line[line.length - 1];
  let n = 1;
  for (let i = line.length - 2; i >= 0 && line[i].kind === 'version' && line[i].account_id === self.account_id; i--) n++;
  return n;
}

async function childrenOf(env, id) {
  const { results } = await env.DB.prepare(
    'SELECT versions.id, versions.name, accounts.handle FROM versions JOIN accounts ON accounts.id = versions.account_id WHERE versions.parent = ? AND versions.hidden = 0 ORDER BY versions.created LIMIT 200'
  ).bind(id).all();
  return results;
}

/** How many published instruments come from each (descendantCounts) */
async function familyCounts(env) {
  const { results } = await env.DB.prepare('SELECT id, parent FROM versions WHERE hidden = 0').all();
  return descendantCounts(results);
}

// Anyone may read these: they're the published texts
const OPEN = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET', 'access-control-max-age': '86400' };

async function publishedRows(env) {
  const { results } = await env.DB.prepare(
    `SELECT ${VERSION_COLUMNS} FROM versions JOIN accounts ON accounts.id = versions.account_id WHERE versions.hidden = 0 ORDER BY versions.created DESC, versions.id`
  ).all();
  return results;
}

async function moduleApi(env, path, params) {
  const version = /^\/api\/versions\/([0-9a-f]{10})$/.exec(path);
  if (version) {
    const v = await getVersion(env, version[1]);
    if (!v || v.hidden) return json({ error: `Nothing is published at hotmix.studio/i/${version[1]}.` }, 404, OPEN);
    return json({ text: v.text, version: v.id, name: v.name, handle: v.handle }, 200, { ...OPEN, 'cache-control': 'public, max-age=31536000, immutable' });
  }
  if (path === '/api/search') {
    const rows = await publishedRows(env);
    const found = searchPublished(rows, params.get('q'), descendantCounts(rows));
    return json({ results: found.slice(0, 100).map(({ row, ...entry }) => entry) }, 200, { ...OPEN, 'cache-control': 'public, max-age=60' });
  }
  if (path === '/api/modules') {
    const q = String(params.get('q') || '').trim().toLowerCase();
    const all = moduleIndex(await publishedRows(env));
    const found = q ? all.filter((m) => `${m.handle}/${m.name} ${m.description}`.toLowerCase().includes(q)) : all;
    return json({ modules: found.slice(0, 100) }, 200, { ...OPEN, 'cache-control': 'public, max-age=60' });
  }
  const named = /^\/api\/modules\/([a-z0-9][a-z0-9_-]{0,30})\/([A-Za-z_][A-Za-z0-9_-]*)$/i.exec(path);
  if (!named) return json({ error: 'Not found.' }, 404, OPEN);
  const handle = named[1].toLowerCase();
  const name = named[2];
  const wanted = params.get('v');
  const rows = (await publishedRows(env)).filter((r) => r.handle === handle && moduleNames(r.text).includes(name));
  const row = wanted ? rows.find((r) => r.id === wanted) : rows[0];
  if (!row) return json({ error: wanted ? `${handle}/${name} has no version ${wanted}.` : `${handle} hasn't published a module called ${name}.` }, 404, OPEN);
  return json({ text: row.text, version: row.id, handle, name }, 200, { ...OPEN, 'cache-control': wanted ? 'public, max-age=31536000, immutable' : 'public, max-age=60' });
}

async function listInstruments(request, env) {
  try {
    const rows = await publishedRows(env);
    const counts = descendantCounts(rows);
    const query = String(new URL(request.url).searchParams.get('q') || '').trim().slice(0, 100);
    return html(listPage({ starters: STARTERS, published: searchPublished(rows, query, counts).slice(0, 200), counts, query }));
  } catch (e) {
    console.error('listing failed', e);
    return env.ASSETS.fetch(request); // the static list of starters
  }
}

async function showInstrument(request, env, id, reported) {
  const v = await getVersion(env, id);
  if (!v || v.hidden) return null;
  const line = await lineOf(env, v);
  v.version = versionNumber(line);
  const parentNode = line.length > 1 ? line[line.length - 2] : null;
  let changes = null;
  if (parentNode && parentNode.kind !== 'missing') {
    const before = parentNode.kind === 'starter' ? parentNode.doc : parentNode.text;
    changes = {
      parentLabel: parentNode.name,
      summary: summarizeDiff(before, v.text),
      ops: lineDiff(before, v.text),
    };
  }
  return html(instrumentPage({
    v,
    line,
    children: await childrenOf(env, v.id),
    descendants: (await familyCounts(env)).get(v.id) || 0,
    changes,
    play: await playUrl(env, v.text),
    copy: await playUrl(env, withFrom(v.text, v.id)),
    reported,
  }));
}

async function publish(request, env, account) {
  const body = await readJson(request);
  let text = normalizeText(body.text);
  if (!text.trim()) return fail('There is no text to publish.');
  if (text.length > MAX_TEXT) return fail('That is too long to publish.');
  // The name is the text's name line (src/doc-name.js); a name given for
  // text without one is written in as one, so the published text says it
  const given = readName(text) ?? String(body.name || '').trim();
  const nameIssue = nameProblem(given);
  if (nameIssue) return fail(nameIssue);
  if (!readName(text)) text = normalizeText(writeName(text, given));
  const name = readName(text);
  const description = String(body.description || '').trim().slice(0, MAX_DESCRIPTION);
  if (blocked(description)) return fail('Say what it is another way.');
  const id = await versionId(text);
  const keepWorking = await playUrl(env, withFrom(text, id));
  if (await env.DB.prepare('SELECT 1 FROM versions WHERE id = ?').bind(id).first()) return json({ id, existed: true, keepWorking });
  // The parent must be something published here, or a starter
  let parent = parentOf(text);
  if (parent && !starterBySlug.has(parent) && !(isVersionId(parent) && await env.DB.prepare('SELECT 1 FROM versions WHERE id = ?').bind(parent).first())) parent = null;
  await env.DB.prepare('INSERT INTO versions (id, account_id, parent, name, description, text, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, account.id, parent, name, description, text, Date.now()).run();
  return json({ id, existed: false, keepWorking });
}

async function report(request, env, id) {
  const form = await request.formData();
  const reason = String(form.get('reason') || '').trim().slice(0, 1000);
  if (!reason) return Response.redirect(`${site(env).origin}/i/${id}`, 303);
  await env.DB.prepare('INSERT INTO reports (version_id, reason, created) VALUES (?, ?, ?)').bind(id, reason, Date.now()).run();
  return Response.redirect(`${site(env).origin}/i/${id}?reported`, 303);
}

const isAdmin = (env, account) => !!(account && env.ADMIN_HANDLE && account.handle === env.ADMIN_HANDLE);

async function reports(request, env, account) {
  if (!isAdmin(env, account)) return html(messagePage('Reports', 'Only the person who reviews reports can see this page.'), 403);
  if (request.method === 'POST') {
    if (!sameOrigin(request, env)) return fail('Not from this site.', 403);
    const form = await request.formData();
    const action = form.get('action');
    const reportId = Number(form.get('report'));
    if (action === 'hide') await env.DB.prepare('UPDATE versions SET hidden = 1 WHERE id = ?').bind(String(form.get('version') || '')).run();
    if (action === 'hide' || action === 'dismiss') await env.DB.prepare('UPDATE reports SET resolved = 1 WHERE id = ?').bind(reportId).run();
    return Response.redirect(`${site(env).origin}/reports`, 303);
  }
  const { results } = await env.DB.prepare(
    'SELECT reports.*, versions.name, versions.hidden FROM reports LEFT JOIN versions ON versions.id = reports.version_id WHERE resolved = 0 ORDER BY reports.created'
  ).all();
  return html(reportsPage({ reports: results }));
}

// ---------------------------------------------------------------------------

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (path === '/i/' && method === 'GET') return listInstruments(request, env);

  const page = /^\/i\/([a-z0-9-]+)\/?$/.exec(path);
  if (page && method === 'GET' && isVersionId(page[1])) {
    return (await showInstrument(request, env, page[1], url.searchParams.has('reported')))
      || html(messagePage('Not here', 'Nothing is published at that address.'), 404);
  }
  const reportPath = /^\/i\/([0-9a-f]{10})\/report$/.exec(path);
  if (reportPath && method === 'POST') {
    if (!sameOrigin(request, env)) return fail('Not from this site.', 403);
    return report(request, env, reportPath[1]);
  }

  if (path === '/publish' && method === 'GET') {
    const account = await currentAccount(request, env).catch(() => null);
    return html(publishPage({ handle: account?.handle }));
  }
  if (path === '/reports') return reports(request, env, await currentAccount(request, env));

  if (path.startsWith('/api/')) {
    // Search, modules and published texts, read by the instrument at
    // play.hotmix.studio (src/module-store.js): public, from anywhere
    if (method === 'GET' && (path === '/api/search' || path === '/api/modules' || path.startsWith('/api/modules/') || path.startsWith('/api/versions/'))) {
      return moduleApi(env, path, url.searchParams);
    }
    if (method === 'OPTIONS' && (path === '/api/search' || path.startsWith('/api/modules') || path.startsWith('/api/versions/'))) {
      return new Response(null, { status: 204, headers: OPEN });
    }
    if (path === '/api/children' && method === 'GET') {
      const of = url.searchParams.get('of') || '';
      const ok = /^[a-z0-9-]{1,80}$/.test(of);
      return json({
        children: ok ? await childrenOf(env, of) : [],
        descendants: ok ? (await familyCounts(env)).get(of) || 0 : 0,
      }, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/me' && method === 'GET') {
      const account = await currentAccount(request, env);
      return json({ handle: account?.handle || null });
    }
    if (method !== 'POST') return fail('Not found.', 404);
    if (!sameOrigin(request, env)) return fail('Not from this site.', 403);
    try {
      if (path === '/api/register/options') return await registerOptions(request, env);
      if (path === '/api/register/verify') return await registerVerify(request, env);
      if (path === '/api/login/options') return await loginOptions(env);
      if (path === '/api/login/verify') return await loginVerify(request, env);
      if (path === '/api/signout') return await signOut(request, env);
      if (path === '/api/passkeys/options' || path === '/api/passkeys/verify') {
        const account = await currentAccount(request, env);
        if (!account) return fail('Sign in first.', 401);
        return path.endsWith('/options') ? await addPasskeyOptions(env, account) : await addPasskeyVerify(request, env, account);
      }
      if (path === '/api/publish') {
        const account = await currentAccount(request, env);
        if (!account) return fail('Sign in first.', 401);
        return await publish(request, env, account);
      }
      // Local development only: a session without a passkey, to try publishing
      if (path === '/api/dev-login' && env.DEV_LOGIN === '1' && site(env).rpId === 'localhost') {
        const { handle } = await readJson(request);
        const h = String(handle || 'tester');
        let acct = await env.DB.prepare('SELECT id FROM accounts WHERE handle = ?').bind(h).first();
        if (!acct) acct = await env.DB.prepare('INSERT INTO accounts (handle, user_handle, created) VALUES (?, ?, ?) RETURNING id').bind(h, randomBase64Url(16), Date.now()).first();
        return json({ handle: h }, 200, { 'set-cookie': await startSession(env, acct.id) });
      }
    } catch (e) {
      return fail(e.message || 'Something went wrong.');
    }
    return fail('Not found.', 404);
  }

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (e) {
      console.error(e);
      return html(messagePage('Something broke', 'That page failed to load. Try again in a moment.'), 500);
    }
  },
};
