// CL-120: modules on hotmix.studio. A published text with module blocks
// offers them; they're found by handle and name, pinned by version, and
// counted by the use lines in what's published.
import { describe, it, expect } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../home/worker/index.js';
import { moduleNames, usesIn, moduleIndex, searchPublished } from '../home/worker/modules.js';
import { listPage } from '../home/worker/pages.js';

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

const ECHO = 'name echoes\n\nmodule tape-echo\n  setting time = 300 [20, 2000]\n  delay\n    time time\n';

describe('reading modules from text', () => {
  it('names and uses', () => {
    expect(moduleNames(ECHO + 'module dub\n  reverb')).toEqual(['tape-echo', 'dub']);
    expect(moduleNames('  module indented\noscillator')).toEqual([]);
    expect(usesIn('use nick/tape-echo 3f9a1c0b2e\nuse hotmix.studio/i/aaaaaaaaaa\nuse x.hot')).toEqual([
      { handle: 'nick', name: 'tape-echo' }, { id: 'aaaaaaaaaa' },
    ]);
  });

  it('counts the instruments that use each, newest version first', () => {
    const rows = [
      { id: 'c000000000', handle: 'ana', text: 'use nick/tape-echo\noscillator\n  tape-echo', created: 3 },
      { id: 'b000000000', handle: 'nick', text: ECHO + '# v2', created: 2 },
      { id: 'a000000000', handle: 'nick', text: ECHO, created: 1 },
      { id: 'd000000000', handle: 'bo', text: 'use hotmix.studio/i/a000000000\noscillator', created: 0 },
    ];
    expect(moduleIndex(rows)).toEqual([expect.objectContaining({ handle: 'nick', name: 'tape-echo', version: 'b000000000', uses: 2 })]);
  });
});

describe('the module API', () => {
  const env = { DB: fakeD1(), RP_ID: 'localhost', ORIGIN: 'http://localhost:8787', DEV_LOGIN: '1', ASSETS: { fetch: () => new Response('asset') } };
  const post = async (path, body, cookie) => {
    const headers = { 'content-type': 'application/json', origin: env.ORIGIN };
    if (cookie) headers.cookie = cookie;
    const res = await worker.fetch(new Request(`http://localhost:8787${path}`, { method: 'POST', headers, body: JSON.stringify(body) }), env);
    return { data: await res.json(), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };
  const get = async (path) => {
    const res = await worker.fetch(new Request(`http://localhost:8787${path}`, { headers: { origin: 'https://play.hotmix.studio' } }), env);
    return { status: res.status, cors: res.headers.get('access-control-allow-origin'), data: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };

  it('publishes a module, finds it by name and version, and lists it', async () => {
    const { cookie } = await post('/api/dev-login', { handle: 'nick' });
    const first = await post('/api/publish', { text: ECHO }, cookie);
    const second = await post('/api/publish', { text: ECHO + '  # louder\n' }, cookie);
    expect(first.data.id).toMatch(/^[0-9a-f]{10}$/);

    const newest = await get('/api/modules/nick/tape-echo');
    expect(newest).toMatchObject({ status: 200, cors: '*' });
    expect(newest.data.version).toBe(second.data.id);
    expect((await get(`/api/modules/nick/tape-echo?v=${first.data.id}`)).data.text).toBe(ECHO);
    expect((await get('/api/modules/nick/nope')).status).toBe(404);
    expect((await get(`/api/versions/${first.data.id}`)).data.text).toBe(ECHO);

    const { cookie: ana } = await post('/api/dev-login', { handle: 'ana' });
    await post('/api/publish', { text: `name with echo\nuse nick/tape-echo ${second.data.id}\noscillator\n  tape-echo\n` }, ana);
    const list = await get('/api/modules?q=echo');
    expect(list.data.modules).toEqual([expect.objectContaining({ handle: 'nick', name: 'tape-echo', uses: 1 })]);
    expect((await get('/api/modules?q=zzz')).data.modules).toEqual([]);

    const page = await get('/i/');
    expect(page.data).toContain('nick/tape-echo');
    expect(page.data).toContain('used in 1 instrument');
  });

  it('finds instruments and modules with one search (CL-125)', async () => {
    const both = await get('/api/search?q=echo');
    expect(both).toMatchObject({ status: 200, cors: '*' });
    expect(both.data.results.map((r) => `${r.kind} ${r.handle}/${r.name}`).sort()).toEqual([
      'instrument ana/with echo', 'instrument nick/echoes', 'instrument nick/echoes', 'module nick/tape-echo',
    ]);
    expect(both.data.results.every((r) => !('row' in r) && !('text' in r))).toBe(true);
    expect((await get('/api/search?q=tape module')).data.results).toEqual([expect.objectContaining({ kind: 'module', name: 'tape-echo', uses: 1 })]);
    expect((await get('/api/search?q=zzz')).data.results).toEqual([]);
    expect((await get('/api/search')).data.results).toHaveLength(4);

    const found = (await get('/i/?q=tape')).data;
    expect(found).toContain('nick/tape-echo');
    expect(found).not.toContain('with echo');
    expect(found).toContain('value="tape"');
    const none = (await get(`/i/?q=${encodeURIComponent('<b>zz')}`)).data;
    expect(none).toContain('Nothing published matches “&lt;b&gt;zz”.');
    expect(none).not.toContain('<b>zz');
  });

  it('puts both kinds in one list, newest first, each marked', () => {
    const rows = [
      { id: 'b000000000', name: 'keys', handle: 'ana', text: 'device pad = MiniLab\n', created: 2 },
      { id: 'a000000000', name: 'echoes', handle: 'nick', text: ECHO, created: 1 },
    ];
    expect(searchPublished(rows).map((r) => r.kind)).toEqual(['instrument', 'instrument', 'module']);
    expect(searchPublished(rows, 'minilab').map((r) => r.name)).toEqual(['keys']);
    const page = listPage({ starters: [], published: searchPublished(rows) });
    expect(page).toContain('<span class="device">instrument, MiniLab</span>');
    expect(page).toContain('<span class="device">module</span>');
    expect(listPage({ starters: [], published: [] })).toContain('Nothing published yet.');
  });
});
