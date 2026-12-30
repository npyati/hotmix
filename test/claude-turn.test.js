import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { claudeLivePlugin, prepareWorkspace, turnMessage, chatArgs, RESUME_NOTE } from '../claude-live-plugin.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hotmix-turn-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const SESSION = '0f0e0d0c-0b0a-4908-8706-050403020100';

describe('a Claude panel turn', () => {
  it('moves a leftover instrument.clarity aside, never deletes it, and writes instrument.mix', () => {
    const ws = path.join(tmp, 'old-chat');
    fs.mkdirSync(ws);
    fs.writeFileSync(path.join(ws, 'instrument.clarity'), 'pad 1\n  chord minor\n');
    const doc = prepareWorkspace(ws, 'name bells\n', '# syntax');
    expect(fs.readFileSync(doc, 'utf8')).toBe('name bells\n');
    expect(fs.existsSync(path.join(ws, 'instrument.clarity'))).toBe(false);
    expect(fs.readFileSync(path.join(ws, 'instrument.clarity.old'), 'utf8')).toBe('pad 1\n  chord minor\n');
    // a second leftover doesn't overwrite the first one moved aside
    fs.writeFileSync(path.join(ws, 'instrument.clarity'), 'newer');
    prepareWorkspace(ws, 'name bells\n');
    expect(fs.readFileSync(path.join(ws, 'instrument.clarity.old'), 'utf8')).toBe('pad 1\n  chord minor\n');
    expect(fs.readFileSync(path.join(ws, 'instrument.clarity'), 'utf8')).toBe('newer');
  });

  it('a resumed turn opens with the note; a new one does not', () => {
    expect(turnMessage('hi', false)).toBe('hi');
    expect(turnMessage('hi', true)).toBe(`${RESUME_NOTE}\n\nhi`);
    expect(RESUME_NOTE).toContain('instrument.mix');
  });

  it("loads none of the person's own connectors", () => {
    const args = chatArgs({ model: 'haiku', workspace: tmp, uploads: tmp, sessionId: SESSION });
    expect(args).toContain('--strict-mcp-config');
    expect(args.slice(-2)).toEqual(['--resume', SESSION]);
    expect(chatArgs({ model: 'haiku', workspace: tmp, uploads: tmp })).not.toContain('--resume');
  });

  it('a resumed turn in an old chat edits instrument.mix and the page hears it', async () => {
    // A stand-in for the claude CLI: records what it was sent, edits the document
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin);
    const sent = path.join(tmp, 'sent.txt');
    fs.writeFileSync(path.join(bin, 'claude'), `#!/usr/bin/env node
const fs = require('fs');
let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(sent)}, JSON.stringify({ input, args: process.argv.slice(2) }));
  // a save caught halfway: the file is empty for a moment
  fs.writeFileSync('instrument.mix', '');
  console.log(JSON.stringify({ type: 'system', subtype: 'saving' }));
  setTimeout(() => {
    fs.writeFileSync('instrument.mix', 'name bells\\npad 1\\n  chord minor\\n');
    console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'done' }));
  }, 150);
});
`, { mode: 0o755 });
    const oldPath = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${oldPath}`;
    const chatId = `test${Date.now()}`;
    const ws = path.resolve('.claude-live', chatId);
    fs.mkdirSync(ws, { recursive: true });
    fs.writeFileSync(path.join(ws, 'instrument.clarity'), 'stranded');
    try {
      const handlers = new Map();
      claudeLivePlugin().configureServer({ middlewares: { use: (route, fn) => handlers.set(route, fn) } });
      const req = new EventEmitter();
      Object.assign(req, { method: 'POST', headers: {} });
      const lines = [];
      const done = new Promise(resolve => {
        const res = new EventEmitter();
        Object.assign(res, {
          statusCode: 200, destroyed: false, writableEnded: false,
          setHeader() {}, writeHead() {},
          write: (chunk) => { lines.push(...String(chunk).split('\n').filter(Boolean)); },
          end: (chunk) => { if (chunk) lines.push(String(chunk)); res.writableEnded = true; resolve(); },
        });
        handlers.get('/api/claude/chat')(req, res);
      });
      req.emit('data', JSON.stringify({ message: 'bind the pads', doc: 'name bells\n', chat_id: chatId, model: 'haiku', session_id: SESSION }));
      req.emit('end');
      await done;
      const events = lines.map(l => JSON.parse(l));
      // the page hears the finished document, never the empty moment before it
      expect(events.filter(e => e.type === 'doc_update').map(e => e.text)).toEqual(['name bells\npad 1\n  chord minor\n']);
      expect(events.some(e => e.type === 'server_error')).toBe(false);
      const { input, args } = JSON.parse(fs.readFileSync(sent, 'utf8'));
      expect(input.startsWith(RESUME_NOTE)).toBe(true);
      expect(args).toContain('--strict-mcp-config');
      expect(fs.readFileSync(path.join(ws, 'instrument.clarity.old'), 'utf8')).toBe('stranded');
    } finally {
      process.env.PATH = oldPath;
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('with HOTMIX_AGENT=codex, runs codex exec and the page hears it in the panel’s shapes', async () => {
    const bin = path.join(tmp, 'codex-bin');
    fs.mkdirSync(bin);
    const sent = path.join(tmp, 'codex-sent.txt');
    fs.writeFileSync(path.join(bin, 'codex'), `#!/usr/bin/env node
const fs = require('fs');
let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(sent)}, JSON.stringify({ input, args: process.argv.slice(2) }));
  console.log(JSON.stringify({ type: 'thread.started', thread_id: '${SESSION}' }));
  fs.writeFileSync('instrument.mix', 'name bells\\npad 1\\n');
  console.log(JSON.stringify({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: 'Added a pad.' } }));
  console.log(JSON.stringify({ type: 'turn.completed', usage: {} }));
});
`, { mode: 0o755 });
    const oldPath = process.env.PATH;
    const oldAgent = process.env.HOTMIX_AGENT;
    process.env.PATH = `${bin}${path.delimiter}${oldPath}`;
    process.env.HOTMIX_AGENT = 'codex';
    const chatId = `codex${Date.now()}`;
    const ws = path.resolve('.claude-live', chatId);
    try {
      const handlers = new Map();
      claudeLivePlugin().configureServer({ middlewares: { use: (route, fn) => handlers.set(route, fn) } });
      const req = new EventEmitter();
      Object.assign(req, { method: 'POST', headers: {} });
      const lines = [];
      const done = new Promise(resolve => {
        const res = new EventEmitter();
        Object.assign(res, {
          statusCode: 200, destroyed: false, writableEnded: false,
          setHeader() {}, writeHead() {},
          write: (chunk) => { lines.push(...String(chunk).split('\n').filter(Boolean)); },
          end: (chunk) => { if (chunk) lines.push(String(chunk)); res.writableEnded = true; resolve(); },
        });
        handlers.get('/api/claude/chat')(req, res);
      });
      // the panel's Claude model rides along and is ignored
      req.emit('data', JSON.stringify({ message: 'add a pad', doc: 'name bells\n', chat_id: chatId, model: 'sonnet' }));
      req.emit('end');
      await done;
      const events = lines.map(l => JSON.parse(l));
      expect(events[0]).toEqual({ type: 'system', subtype: 'init', session_id: SESSION });
      expect(events.find(e => e.type === 'doc_update')?.text).toBe('name bells\npad 1\n');
      expect(events.find(e => e.event?.type === 'content_block_delta')?.event.delta.text).toBe('Added a pad.');
      expect(events.some(e => e.type === 'server_error')).toBe(false);
      const { input, args } = JSON.parse(fs.readFileSync(sent, 'utf8'));
      expect(args.slice(0, 2)).toEqual(['exec', '--json']);
      expect(input.endsWith('add a pad')).toBe(true);
    } finally {
      process.env.PATH = oldPath;
      if (oldAgent === undefined) delete process.env.HOTMIX_AGENT;
      else process.env.HOTMIX_AGENT = oldAgent;
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});
