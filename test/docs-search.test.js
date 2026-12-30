/**
 * The docs search: what it finds, where results land, and the question it
 * can put to a local code agent.
 */
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { buildIndex, createSearch, docsText, linkTo, snippet } from '../docs/search-index.js';
import { PAGES } from '../docs/pages.js';
import { APP_COMMANDS, commandsHTML } from '../docs/commands.js';
import { COMPONENT_SCHEMAS } from '../src/dsl/schemas.js';
import { claude, codex, gemini, custom, DOCS_NOTE } from '../agent-adapters.js';
import { claudeLivePlugin, writeDocs, askMessage } from '../claude-live-plugin.js';

const DOCS = path.join(import.meta.dirname, '..', 'docs');
const index = buildIndex((file) => fs.readFileSync(path.join(DOCS, file), 'utf8'));
const search = createSearch(index);
const top = (query, n = 1) => search(query).slice(0, n).map((r) => linkTo(r.section));

describe('the docs search index', () => {
  it('has every page, and only the top of a page has no address of its own', () => {
    expect(new Set(index.map((s) => s.file))).toEqual(new Set(PAGES.map((p) => p.file)));
    for (const { file } of PAGES) expect(index.filter((s) => s.file === file && !s.id), file).toHaveLength(1);
  });

  it('gives every section a different address', () => {
    const links = index.map(linkTo);
    expect(links.filter((l, i) => links.indexOf(l) !== i)).toEqual([]);
  });

  it('has every attribute and every command', () => {
    const links = new Set(index.map(linkTo));
    for (const [type, schema] of Object.entries(COMPONENT_SCHEMAS)) {
      for (const name of Object.keys(schema.attributes || {})) expect(links).toContain(`./reference.html#${type}-${name}`);
    }
    const titles = new Set(index.filter((s) => s.file === 'commands.html').map((s) => s.title));
    for (const [, rows] of APP_COMMANDS) for (const [name] of rows) expect(titles).toContain(name);
    const ids = [...commandsHTML().matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    // The app's stylesheet is on the page too: an id it styles would restyle the row
    const styled = ['style.css', 'ruled.css'].flatMap((f) => [...fs.readFileSync(path.join(DOCS, '..', f), 'utf8').matchAll(/#([a-z][\w-]*)/g)].map((m) => m[1]));
    expect(index.map((s) => s.id).filter((id) => styled.includes(id))).toEqual([]);
    expect(commandsHTML()).not.toMatch(/&lt;a /);
  });
});

describe('searching the docs', () => {
  it('finds a thing by its own name', () => {
    expect(top('lowpass')).toEqual(['./reference.html#lowpass']);
    expect(top('chord keys')).toEqual(['./chords.html#chord-keys']);
    expect(top('save to file')).toEqual(['./commands.html#cmd-save-to-file']);
  });

  it('finds it by what else people call it, and split in two', () => {
    expect(top('low pass filter')).toEqual(['./reference.html#lowpass']);
    expect(top('lpf')).toEqual(['./reference.html#lowpass']);
    expect(top('portamento')).toEqual(['./voices.html#glide']);
    expect(top('bpm')).toEqual(['./tempo.html']);
  });

  it('finds it from a question, and from the start of a word', () => {
    expect(top('how do I get the pitch of an oscillator modulated by an lfo', 3)).toContain('./modulation.html#lfo');
    expect(top('unis')).toEqual(['./voices.html#unison']);
  });

  it('says nothing for nothing', () => {
    expect(search('')).toEqual([]);
    expect(search('  ?! ')).toEqual([]);
    expect(search('zzzz')).toEqual([]);
  });

  it('shows the line that matches, marked', () => {
    const [{ section, words }] = search('hotz');
    const pieces = snippet(section, words);
    expect(pieces.filter(([, match]) => match).map(([t]) => t)).toContain('hotz');
    expect(pieces.map(([t]) => t).join('').length).toBeLessThan(220);
  });
});

describe('asking the agent', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hotmix-ask-'));
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const turn = { ask: true, model: 'sonnet', workspace: tmp, message: 'Question: hi', resumed: false };

  it('gives no agent a way to write', () => {
    const args = claude.args(turn);
    expect(args[args.indexOf('--tools') + 1]).toBe('Read');
    expect(args[args.indexOf('--allowedTools') + 1]).toMatch(/^Read\([^,]*\)$/);
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe(DOCS_NOTE);
    const codexArgs = codex.args(turn);
    expect(codexArgs[codexArgs.indexOf('--sandbox') + 1]).toBe('read-only');
    expect(codex.stdin('hi', false, true)).toContain(DOCS_NOTE);
    const geminiArgs = gemini.args(turn);
    expect(geminiArgs[geminiArgs.indexOf('--approval-mode') + 1]).toBe('default');
    expect(geminiArgs[0]).toContain(DOCS_NOTE);
    expect(custom.env(turn)).toMatchObject({ HOTMIX_DOC: '', HOTMIX_SYSTEM_NOTE: DOCS_NOTE });
  });

  it('writes only plain page names into the folder', () => {
    const ws = path.join(tmp, 'ws');
    writeDocs(ws, { 'filters.md': 'text', '../out.md': 'no', 'a/b.md': 'no', 'x.js': 'no', 'n.md': 3 });
    expect(fs.readdirSync(ws)).toEqual(['filters.md']);
    expect(fs.existsSync(path.join(tmp, 'out.md'))).toBe(false);
  });

  it('puts the question after the sections, each under its address', () => {
    const message = askMessage('why?', docsText(search('glide', 2).map((r) => r.section)));
    expect(message).toContain('link: ./voices.html#glide');
    expect(message.endsWith('Question: why?')).toBe(true);
  });

  it('streams the answer back', async () => {
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'claude'), `#!/usr/bin/env node
let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => console.log(JSON.stringify({ type: 'result', is_error: false, result: input })));
`, { mode: 0o755 });
    const before = { PATH: process.env.PATH, HOTMIX_AGENT: process.env.HOTMIX_AGENT };
    process.env.PATH = `${bin}${path.delimiter}${before.PATH}`;
    delete process.env.HOTMIX_AGENT;
    try {
      const handlers = new Map();
      claudeLivePlugin().configureServer({ middlewares: { use: (route, fn) => handlers.set(route, fn) } });
      const post = (body) => {
        const req = Object.assign(new EventEmitter(), { method: 'POST', headers: {} });
        return new Promise((resolve) => {
          let out = '';
          const res = Object.assign(new EventEmitter(), {
            statusCode: 200, destroyed: false, writableEnded: false, setHeader() {}, writeHead() {},
            write: (chunk) => { out += chunk; },
            end: (chunk) => { out += chunk ?? ''; res.writableEnded = true; resolve({ status: res.statusCode, out }); },
          });
          handlers.get('/api/claude/ask')(req, res);
          req.emit('data', JSON.stringify(body));
          req.emit('end');
        });
      };
      expect((await post({ question: ' ' })).status).toBe(400);
      const { status, out } = await post({ question: 'what is glide', passages: 'Glide: …' });
      expect(status).toBe(200);
      expect(JSON.parse(out).result).toBe(askMessage('what is glide', 'Glide: …'));
    } finally {
      process.env.PATH = before.PATH;
      if (before.HOTMIX_AGENT !== undefined) process.env.HOTMIX_AGENT = before.HOTMIX_AGENT;
    }
  });
});
