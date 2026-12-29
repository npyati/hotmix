// Instruments, the community at hotmix.studio (home/worker/): addresses
// from text, the `# from` line, readable diffs, the word filter, and passkey
// checks against keys made here with WebCrypto.
import { describe, it, expect } from 'vitest';
import { versionId, isVersionId, parentOf, withFrom } from '../home/worker/ids.js';
import { summarizeDiff, lineDiff } from '../home/worker/diff.js';
import { blocked, handleProblem, nameProblem } from '../home/worker/words.js';
import {
  decodeCbor, parseAuthData, coseToJwk, derToRaw, verifyRegistration, verifyAssertion,
  toBase64Url, fromBase64Url,
} from '../home/worker/webauthn.js';
import { listPage, instrumentPage, publishPage, descendantCounts } from '../home/worker/pages.js';
import worker from '../home/worker/index.js';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

describe('version ids', () => {
  it('are the first ten hex digits of the text hash, the same for the same text', async () => {
    const id = await versionId('oscillator a\n  wave saw\n');
    expect(id).toMatch(/^[0-9a-f]{10}$/);
    expect(await versionId('oscillator a\r\n  wave saw\r\n')).toBe(id);
    expect(await versionId('oscillator a\n  wave square\n')).not.toBe(id);
    expect(isVersionId(id)).toBe(true);
    expect(isVersionId('drift')).toBe(false);
  });
});

describe('the # from line', () => {
  it('names the parent, by id or starter', () => {
    expect(parentOf('# from hotmix.studio/i/3f9a0c12be\noscillator a')).toBe('3f9a0c12be');
    expect(parentOf('# HOT MIX release 2\n#from https://hotmix.studio/i/drift/\n')).toBe('drift');
    expect(parentOf('oscillator a\n# from example.com/i/abc')).toBeNull();
  });

  it('is written after the release line, replacing an older one', () => {
    expect(withFrom('# HOT MIX release 2\n# from hotmix.studio/i/drift\noscillator a', '3f9a0c12be'))
      .toBe('# HOT MIX release 2\n# from hotmix.studio/i/3f9a0c12be\noscillator a');
    expect(withFrom('oscillator a', 'drift')).toBe('# from hotmix.studio/i/drift\noscillator a');
  });
});

describe('what changed', () => {
  const before = `# from hotmix.studio/i/drift
lowpass haze
  frequency 800
    modulation breath
  resonance 6

key 1
  chord major
`;
  const after = `# from hotmix.studio/i/abcdef0123
# a comment
lowpass haze
  frequency 1200
    modulation breath
  type bandpass

key 1
  chord major
key 9
  strum on
`;

  it('says it the way a person would', () => {
    expect(summarizeDiff(before, after)).toEqual([
      'added key 9',
      'frequency 800 → 1200 in lowpass haze',
      'added type bandpass to lowpass haze',
      'removed resonance from lowpass haze',
    ]);
  });

  it('says blocks of one kind together', () => {
    expect(summarizeDiff('key 1\nkey 2\nkey 3\nlfo a', 'key 1')).toEqual(['removed key 2 and 3', 'removed lfo a']);
    expect(summarizeDiff('master', 'master\nkey 7\nkey 8\nkey 9')).toEqual(['added key 7, 8 and 9']);
  });

  it('ignores comments and stops at a limit', () => {
    expect(summarizeDiff('a\n  b 1 # one', 'a\n  b 1 # two\n# more')).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => `lfo l${i}\n  rate ${i}`).join('\n');
    const more = Array.from({ length: 20 }, (_, i) => `lfo l${i}\n  rate ${i + 1}`).join('\n');
    const out = summarizeDiff(many, more, 5);
    expect(out).toHaveLength(6);
    expect(out[5]).toBe('and 15 more changes');
  });

  it('lists every line kept, added and removed', () => {
    const ops = lineDiff('a\nb\nc', 'a\nx\nc');
    expect(ops).toEqual([{ op: ' ', text: 'a' }, { op: '-', text: 'b' }, { op: '+', text: 'x' }, { op: ' ', text: 'c' }]);
  });
});

describe('names and handles', () => {
  it('stops the worst words, disguised or spaced', () => {
    expect(blocked('fuck this')).toBe(true);
    expect(blocked('Sh1t pad')).toBe(true);
    expect(blocked('f u c k')).toBe(true);
    expect(blocked('n.i.g.g.e.r')).toBe(true);
  });

  it('leaves ordinary words that hold them', () => {
    for (const ok of ['Torpedo bass', 'Grape drone', 'Raccoon keys', 'Scunthorpe', 'Cocktail hour', 'Assemble', 'Accumulate', 'Glass hit', 'Shiitake', 'Spice rack', '808 kick', 'kick box']) {
      expect(blocked(ok), ok).toBe(false);
    }
  });

  it('takes 2 to 24 lowercase letters, digits and hyphens', () => {
    expect(handleProblem('nick')).toBeNull();
    expect(handleProblem('n-p-2')).toBeNull();
    expect(handleProblem('N')).toMatch(/2 to 24/);
    expect(handleProblem('-nick')).toMatch(/2 to 24/);
    expect(handleProblem('a--b')).toMatch(/double/);
    expect(handleProblem('admin')).toMatch(/kept/);
    expect(handleProblem('shitlord')).toMatch(/another/);
    expect(nameProblem('')).toMatch(/name/);
    expect(nameProblem('x'.repeat(61))).toMatch(/60/);
    expect(nameProblem('Drift, brighter')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Passkeys, with a pretend authenticator

function cbor(value) {
  const out = [];
  const head = (major, n) => {
    if (n < 24) out.push((major << 5) | n);
    else if (n < 256) out.push((major << 5) | 24, n);
    else if (n < 65536) out.push((major << 5) | 25, n >> 8, n & 255);
    else out.push((major << 5) | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255);
  };
  const item = (v) => {
    if (typeof v === 'number') { if (v >= 0) head(0, v); else head(1, -1 - v); }
    else if (typeof v === 'string') { const b = new TextEncoder().encode(v); head(3, b.length); out.push(...b); }
    else if (v instanceof Uint8Array) { head(2, v.length); out.push(...v); }
    else if (v instanceof Map) { head(5, v.size); for (const [k, x] of v) { item(k); item(x); } }
    else if (Array.isArray(v)) { head(4, v.length); v.forEach(item); }
  };
  item(value);
  return new Uint8Array(out);
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const sha = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const utf8 = (s) => new TextEncoder().encode(s);

/** Raw r||s as DER, the way authenticators send ECDSA signatures */
function rawToDer(raw) {
  const int = (b) => {
    let v = b;
    while (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) v = v.slice(1);
    if (v[0] & 0x80) v = concat(new Uint8Array([0]), v);
    return concat(new Uint8Array([2, v.length]), v);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(new Uint8Array([0x30, body.length]), body);
}

const site = { rpId: 'hotmix.studio', origin: 'https://hotmix.studio' };

async function authenticator(kind) {
  const keys = kind === 'ES256'
    ? await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    : await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const cose = kind === 'ES256'
    ? new Map([[1, 2], [3, -7], [-1, 1], [-2, fromBase64Url(jwk.x)], [-3, fromBase64Url(jwk.y)]])
    : new Map([[1, 3], [3, -257], [-1, fromBase64Url(jwk.n)], [-2, fromBase64Url(jwk.e)]]);
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  let count = 0;
  const authData = async ({ attested, rpId = site.rpId, flags = 0x01 }) => {
    count += 1;
    const counter = new Uint8Array([0, 0, 0, count]);
    const base = concat(await sha(utf8(rpId)), new Uint8Array([flags | (attested ? 0x40 : 0)]), counter);
    if (!attested) return base;
    return concat(base, new Uint8Array(16), new Uint8Array([0, credentialId.length]), credentialId, cbor(cose));
  };
  return {
    async create({ challenge, origin = site.origin, rpId }) {
      const clientDataJSON = utf8(JSON.stringify({ type: 'webauthn.create', challenge, origin }));
      const attestationObject = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', await authData({ attested: true, rpId })]]));
      return { clientDataJSON: toBase64Url(clientDataJSON), attestationObject: toBase64Url(attestationObject) };
    },
    async get({ challenge, origin = site.origin, flags }) {
      const clientDataJSON = utf8(JSON.stringify({ type: 'webauthn.get', challenge, origin }));
      const data = await authData({ attested: false, flags });
      const signed = concat(data, await sha(clientDataJSON));
      let signature = new Uint8Array(kind === 'ES256'
        ? await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, signed)
        : await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, keys.privateKey, signed));
      if (kind === 'ES256') signature = rawToDer(signature);
      return { clientDataJSON: toBase64Url(clientDataJSON), authenticatorData: toBase64Url(data), signature: toBase64Url(signature) };
    },
    credentialId: toBase64Url(credentialId),
  };
}

describe('passkeys', () => {
  it('reads CBOR maps, byte strings and negative keys', () => {
    const m = decodeCbor(cbor(new Map([[1, 2], [-1, new Uint8Array([9, 8])], ['k', [1, 'x']]]))).value;
    expect(m.get(1)).toBe(2);
    expect([...m.get(-1)]).toEqual([9, 8]);
    expect(m.get('k')).toEqual([1, 'x']);
    expect(() => decodeCbor(new Uint8Array([0x59, 0x01]))).toThrow();
  });

  it('turns a DER signature into raw r and s', () => {
    const raw = new Uint8Array(64).map((_, i) => (i === 0 || i === 32 ? 0x80 : i));
    expect([...derToRaw(rawToDer(raw))]).toEqual([...raw]);
  });

  it('rejects keys other than ES256 and RS256', () => {
    expect(() => coseToJwk(new Map([[1, 1], [3, -8]]))).toThrow(/ES256/);
  });

  for (const kind of ['ES256', 'RS256']) {
    it(`registers a ${kind} passkey and signs in with it`, async () => {
      const device = await authenticator(kind);
      const reg = await verifyRegistration(await device.create({ challenge: 'abc' }), { challenge: 'abc', ...site });
      expect(reg.credentialId).toBe(device.credentialId);
      expect(reg.alg).toBe(kind === 'ES256' ? -7 : -257);
      const stored = { jwk: reg.jwk, alg: reg.alg, signCount: reg.signCount };
      const { signCount } = await verifyAssertion(await device.get({ challenge: 'xyz' }), { challenge: 'xyz', ...site }, stored);
      expect(signCount).toBe(2);
    });
  }

  it('refuses the wrong challenge, origin, site, a forged signature and a counter going back', async () => {
    const device = await authenticator('ES256');
    await expect(verifyRegistration(await device.create({ challenge: 'abc' }), { challenge: 'abd', ...site })).rejects.toThrow(/challenge/);
    await expect(verifyRegistration(await device.create({ challenge: 'abc', origin: 'https://evil.example' }), { challenge: 'abc', ...site })).rejects.toThrow(/origin/);
    await expect(verifyRegistration(await device.create({ challenge: 'abc', rpId: 'evil.example' }), { challenge: 'abc', ...site })).rejects.toThrow(/site/);

    const reg = await verifyRegistration(await device.create({ challenge: 'abc' }), { challenge: 'abc', ...site });
    const stored = { jwk: reg.jwk, alg: reg.alg, signCount: 0 };
    const good = await device.get({ challenge: 'q' });
    const forged = { ...good, signature: toBase64Url(rawToDer(new Uint8Array(64).fill(7))) };
    await expect(verifyAssertion(forged, { challenge: 'q', ...site }, stored)).rejects.toThrow(/signature/);
    await expect(verifyAssertion(await device.get({ challenge: 'q', flags: 0 }), { challenge: 'q', ...site }, stored)).rejects.toThrow(/present/);
    await expect(verifyAssertion(await device.get({ challenge: 'q' }), { challenge: 'q', ...site }, { ...stored, signCount: 99 })).rejects.toThrow(/backwards/);
  });

  it('reads the authenticator data counter and flags', async () => {
    const data = concat(new Uint8Array(32), new Uint8Array([0x05, 0, 0, 1, 2]));
    expect(parseAuthData(data)).toMatchObject({ flags: 5, signCount: 258 });
  });
});

describe('pages', () => {
  const starter = { slug: 'drift', no: '2.10', name: 'Drift', description: 'Long swells.', controllers: [], doc: 'oscillator a' };

  it('lists what was published first, then the starters, smaller', () => {
    const page = listPage({ starters: [starter], published: [{ kind: 'instrument', version: 'abcdef0123', name: 'Drift <b>', description: '', handle: 'nick', text: '' }] });
    expect(page).toContain('href="/i/drift/"');
    expect(page).toContain('href="/i/abcdef0123"');
    expect(page).toContain('Drift &lt;b&gt;');
    expect(page).toContain('CC BY 4.0');
    expect(page.indexOf('href="/i/abcdef0123"')).toBeLessThan(page.indexOf('href="/i/drift/"'));
    expect(page).toContain('<h1 class="cat-title">Published</h1>');
    expect(page).toContain('class="cat-head minor"');
    expect(listPage({ starters: [starter] })).not.toContain('Published</h1>');
  });

  it('puts the wordmark at the top of every page, linking home', () => {
    const page = listPage({ starters: [starter] });
    expect(page).toMatch(/<header class="running[^"]*">\s*<a class="mark" href="\/"><img src="\/hotmix.svg" alt="HOT MIX"/);
  });

  it('counts every published instrument that comes from one, through its children', () => {
    const rows = [
      { id: 'a000000001', parent: 'drift' },
      { id: 'a000000002', parent: 'a000000001' },
      { id: 'a000000003', parent: 'a000000002' },
      { id: 'a000000004', parent: 'a000000001' },
      { id: 'a000000005', parent: null },
    ];
    const counts = descendantCounts(rows);
    expect(counts.get('drift')).toBe(4);
    expect(counts.get('a000000001')).toBe(3);
    expect(counts.get('a000000002')).toBe(1);
    expect(counts.get('a000000003')).toBeUndefined();
    const page = listPage({ starters: [starter], published: [{ kind: 'instrument', version: 'a000000001', name: 'One', description: '', handle: 'nick', made: counts.get('a000000001') }], counts });
    expect(page).toContain('by nick · 3 made from it');
    expect(page).toContain('Long swells. · 4 made from it');
  });

  it('says how many come from an instrument on its page', () => {
    const v = { id: 'abcdef0123', name: 'Drift, brighter', description: '', handle: 'nick', created: 0, text: 'oscillator a', version: 1 };
    const args = { v, line: [{ kind: 'version', ...v }], children: [{ id: 'b000000001', name: 'x', handle: 'n' }], changes: null, play: 'p', copy: 'c' };
    expect(instrumentPage({ ...args, descendants: 5 })).toContain('5 published instruments come from it.');
    expect(instrumentPage({ ...args, descendants: 1 })).toContain('1 published instrument comes from it.');
    expect(instrumentPage({ ...args, children: [], descendants: 0 })).not.toContain('made-count');
  });

  it('shows where an instrument came from and what changed', () => {
    const v = { id: 'abcdef0123', name: 'Drift, brighter', description: '', handle: 'nick', created: 0, text: 'oscillator a', version: 2 };
    const page = instrumentPage({
      v,
      line: [{ kind: 'starter', ...starter }, { kind: 'version', ...v }],
      children: [],
      changes: { parentLabel: 'Drift', summary: ['frequency 800 → 1200 in lowpass haze'], ops: [{ op: '+', text: 'x' }] },
      play: 'https://play.hotmix.studio/#doc=a',
      copy: 'https://play.hotmix.studio/#doc=b',
    });
    expect(page).toContain('Where it came from');
    expect(page).toContain('frequency 800 → 1200 in lowpass haze');
    expect(page).toContain('version 2');
    expect(page).toContain('action="/i/abcdef0123/report"');
  });
});

/** D1's calls over node:sqlite, with the real migration */
function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../home/migrations/0001_community.sql', import.meta.url), 'utf8'));
  return {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...a) { args = a; return stmt; },
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async run() { db.prepare(sql).run(...args); return { success: true }; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
      };
      return stmt;
    },
  };
}

describe('adding a passkey', () => {
  const env = { DB: fakeD1(), RP_ID: site.rpId, ORIGIN: site.origin, ASSETS: { fetch: () => new Response('asset') } };
  const call = async (path, body, cookie, origin = site.origin) => {
    const headers = { 'content-type': 'application/json' };
    if (origin) headers.origin = origin;
    if (cookie) headers.cookie = cookie;
    const res = await worker.fetch(new Request(`https://hotmix.studio${path}`, { method: 'POST', headers, body: JSON.stringify(body || {}) }), env);
    const cookieOut = (res.headers.get('set-cookie') || '').split(';')[0];
    return { status: res.status, data: await res.json(), cookie: cookieOut };
  };
  const register = async (handle, device) => {
    const { data } = await call('/api/register/options', { handle });
    const response = await device.create({ challenge: data.options.challenge });
    return call('/api/register/verify', { challengeId: data.challengeId, credential: { id: device.credentialId, response } });
  };

  it('needs a session and a post from this site', async () => {
    expect((await call('/api/passkeys/options')).status).toBe(401);
    const first = await authenticator('ES256');
    const { cookie } = await register('alba', first);
    expect((await call('/api/passkeys/options', {}, cookie, 'https://evil.example')).status).toBe(403);
  });

  it('adds a second device to the same account, which then signs in as it', async () => {
    const phone = await authenticator('ES256');
    const laptop = await authenticator('RS256');
    const signedUp = await register('nick', phone);
    expect(signedUp.status).toBe(200);
    const { data: opts } = await call('/api/passkeys/options', {}, signedUp.cookie);
    expect(opts.options.excludeCredentials).toEqual([{ type: 'public-key', id: phone.credentialId }]);
    expect(opts.options.user.name).toBe('nick');
    const response = await laptop.create({ challenge: opts.options.challenge });
    const added = await call('/api/passkeys/verify', { challengeId: opts.challengeId, credential: { id: laptop.credentialId, response } }, signedUp.cookie);
    expect(added).toMatchObject({ status: 200, data: { handle: 'nick', passkeys: 2 } });

    // The challenge is used up, and the same passkey can't be added twice
    expect((await call('/api/passkeys/verify', { challengeId: opts.challengeId, credential: { id: laptop.credentialId, response } }, signedUp.cookie)).status).toBe(400);
    const again = await call('/api/passkeys/options', {}, signedUp.cookie);
    expect(again.data.options.excludeCredentials).toHaveLength(2);
    const dup = await call('/api/passkeys/verify', { challengeId: again.data.challengeId, credential: { id: laptop.credentialId, response: await laptop.create({ challenge: again.data.options.challenge }) } }, signedUp.cookie);
    expect(dup.data.error).toMatch(/already/);

    const { data: login } = await call('/api/login/options');
    const signedIn = await call('/api/login/verify', { challengeId: login.challengeId, credential: { id: laptop.credentialId, response: await laptop.get({ challenge: login.options.challenge }) } });
    expect(signedIn).toMatchObject({ status: 200, data: { handle: 'nick' } });
  });

  it("won't finish a challenge another account started", async () => {
    const a = await register('ana', await authenticator('ES256'));
    const b = await register('bea', await authenticator('ES256'));
    const { data: opts } = await call('/api/passkeys/options', {}, a.cookie);
    const other = await authenticator('ES256');
    const res = await call('/api/passkeys/verify', { challengeId: opts.challengeId, credential: { id: other.credentialId, response: await other.create({ challenge: opts.options.challenge }) } }, b.cookie);
    expect(res.status).toBe(403);
  });

  it('offers the button when signed in', () => {
    expect(publishPage({ handle: 'nick' })).toContain('id="add-passkey"');
  });
});

describe('publishing takes the name from the text', () => {
  const env = { DB: fakeD1(), RP_ID: site.rpId, ORIGIN: site.origin, ASSETS: { fetch: () => new Response('asset') } };
  const call = async (path, body, cookie) => {
    const headers = { 'content-type': 'application/json', origin: site.origin };
    if (cookie) headers.cookie = cookie;
    const res = await worker.fetch(new Request(`https://hotmix.studio${path}`, { method: 'POST', headers, body: JSON.stringify(body || {}) }), env);
    return { status: res.status, data: await res.json(), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };
  const signUp = async (handle) => {
    const device = await authenticator('ES256');
    const { data } = await call('/api/register/options', { handle });
    const response = await device.create({ challenge: data.options.challenge });
    return (await call('/api/register/verify', { challengeId: data.challengeId, credential: { id: device.credentialId, response } })).cookie;
  };
  const stored = (id) => env.DB.prepare('SELECT name, text FROM versions WHERE id = ?').bind(id).first();

  it('uses the name line over a name typed in the form', async () => {
    const cookie = await signUp('lena');
    const text = 'name glass bells\noscillator a\n  wave sine';
    const { status, data } = await call('/api/publish', { text, name: 'something else' }, cookie);
    expect(status).toBe(200);
    expect(await stored(data.id)).toEqual({ name: 'glass bells', text });
  });

  it('writes a typed name into text that has no name line', async () => {
    const cookie = await signUp('omar');
    const { data } = await call('/api/publish', { text: 'oscillator a\n  wave saw', name: 'saw pad' }, cookie);
    expect(await stored(data.id)).toEqual({ name: 'saw pad', text: 'name saw pad\noscillator a\n  wave saw' });
  });
});
