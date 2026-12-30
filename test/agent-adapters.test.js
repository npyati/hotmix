import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claude, codex, gemini, custom, pickAdapter, SYSTEM_NOTE } from '../agent-adapters.js';
import { agentStatus } from '../claude-live-plugin.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hotmix-agents-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const SESSION = '0199a213-81c0-7800-8aa1-bbab2a035a53';
const ws = path.join(tmp, 'chat');
const uploads = path.join(tmp, 'uploads');
const turn = { model: 'sonnet', workspace: ws, uploads, sessionId: null, docFile: path.join(ws, 'instrument.mix'), agentModel: null, message: 'warmer', resumed: false };

const run = (adapter, lines) => {
  const parse = adapter.parser();
  return lines.flatMap(l => parse(typeof l === 'string' ? l : JSON.stringify(l)));
};
const text = (events) => events
  .filter(e => e.type === 'stream_event' && e.event.type === 'content_block_delta')
  .map(e => e.event.delta.text).join('');

describe('choosing the agent', () => {
  it('is claude unless HOTMIX_AGENT says otherwise', () => {
    expect(pickAdapter({})).toBe(claude);
    expect(pickAdapter({ HOTMIX_AGENT: 'Codex' })).toBe(codex);
    expect(pickAdapter({ HOTMIX_AGENT: 'gemini' })).toBe(gemini);
    expect(pickAdapter({ HOTMIX_AGENT: 'custom' })).toBe(custom);
    expect(pickAdapter({ HOTMIX_AGENT: 'nope' })).toBe(null);
  });

  it('the ping names the agent and whether its command was found', () => {
    const oldPath = process.env.PATH;
    process.env.PATH = tmp; // nothing on it
    try {
      expect(agentStatus({ HOTMIX_AGENT: 'codex' })).toMatchObject({ ok: false, agent: 'codex', label: 'Codex', command: 'codex', found: false });
      expect(agentStatus({ HOTMIX_AGENT: 'nope' })).toMatchObject({ ok: false, found: false });
      fs.writeFileSync(path.join(tmp, 'gemini'), '#!/bin/sh\n', { mode: 0o755 });
      expect(agentStatus({ HOTMIX_AGENT: 'gemini' })).toMatchObject({ ok: true, agent: 'gemini', found: true, models: null });
    } finally {
      process.env.PATH = oldPath;
    }
  });
});

describe('Claude Code', () => {
  it('keeps its arguments: file tools in the folder, no connectors, resume', () => {
    const args = claude.args({ ...turn, sessionId: SESSION });
    expect(args.slice(0, 3)).toEqual(['-p', '--output-format', 'stream-json']);
    expect(args).toContain('--strict-mcp-config');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe(SYSTEM_NOTE);
    expect(args.slice(-2)).toEqual(['--resume', SESSION]);
    expect(claude.stdin('hi', false)).toBe('hi');
  });

  it('passes its stream-json through', () => {
    const ev = { type: 'system', subtype: 'init', session_id: SESSION };
    expect(run(claude, [ev, 'not json'])).toEqual([ev]);
  });
});

describe('Codex', () => {
  it('runs codex exec with JSON output in the sandbox, prompt on stdin', () => {
    const args = codex.args(turn);
    expect(args[0]).toBe('exec');
    expect(args).toContain('--json');
    expect(args).toContain('--skip-git-repo-check');
    expect(args[args.indexOf('--cd') + 1]).toBe(ws);
    expect(args[args.indexOf('--sandbox') + 1]).toBe('workspace-write');
    expect(args).not.toContain('resume');
    expect(args).not.toContain('--model');
    expect(args.at(-1)).toBe('-');
    expect(codex.stdin('warmer', false)).toContain(SYSTEM_NOTE);
    expect(codex.stdin('warmer', true)).toBe('warmer');
  });

  it('resumes with `exec … resume <id> -`, options before resume', () => {
    const args = codex.args({ ...turn, sessionId: SESSION, agentModel: 'gpt-6.2-sol' });
    expect(args.slice(-3)).toEqual(['resume', SESSION, '-']);
    expect(args.indexOf('--sandbox')).toBeLessThan(args.indexOf('resume'));
    expect(args[args.indexOf('--model') + 1]).toBe('gpt-6.2-sol');
  });

  it('turns its JSONL events into the panel’s', () => {
    const events = run(codex, [
      { type: 'thread.started', thread_id: SESSION },
      { type: 'turn.started' },
      { type: 'item.started', item: { id: 'item_1', type: 'command_execution', command: 'bash -lc ls', status: 'in_progress' } },
      { type: 'item.completed', item: { id: 'item_1', type: 'command_execution', command: 'bash -lc ls', status: 'completed' } },
      { type: 'item.completed', item: { id: 'item_2', type: 'file_change', changes: [{ path: `${ws}/instrument.mix`, kind: 'update' }] } },
      { type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: 'Warmer now.' } },
      { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
    ]);
    expect(events[0]).toEqual({ type: 'system', subtype: 'init', session_id: SESSION });
    const tools = events.filter(e => e.type === 'assistant').map(e => e.message.content[0]);
    expect(tools).toEqual([
      { type: 'tool_use', id: 'item_1', name: 'Shell', input: { command: 'bash -lc ls' } },
      { type: 'tool_use', id: 'item_2', name: 'Edit', input: { file_path: `${ws}/instrument.mix` } },
    ]);
    expect(text(events)).toBe('Warmer now.');
    expect(events.at(-1)).toEqual({ type: 'result', is_error: false, result: '', session_id: SESSION });
  });

  it('reports a failed turn as an error', () => {
    const events = run(codex, [{ type: 'turn.failed', error: { message: 'usage limit' } }]);
    expect(events).toEqual([{ type: 'result', is_error: true, result: 'usage limit' }]);
  });
});

describe('Gemini CLI', () => {
  it('runs headless with stream-json, edits only, resume by id', () => {
    const args = gemini.args({ ...turn, message: '-louder' });
    expect(args[0].startsWith('--prompt=')).toBe(true);
    expect(args[0]).toContain(SYSTEM_NOTE);
    expect(args[0].endsWith('-louder')).toBe(true);
    expect(args[args.indexOf('--output-format') + 1]).toBe('stream-json');
    expect(args[args.indexOf('--approval-mode') + 1]).toBe('auto_edit');
    expect(args).toContain('--skip-trust');
    expect(args).toContain(`--include-directories=${uploads}`);
    expect(args).not.toContain('--resume');
    expect(gemini.stdin('x')).toBe('');
    const resumed = gemini.args({ ...turn, message: 'again', resumed: true, sessionId: SESSION, agentModel: 'gemini-2.5-flash' });
    expect(resumed[0]).toBe('--prompt=again');
    expect(resumed.slice(-4)).toEqual(['--model', 'gemini-2.5-flash', '--resume', SESSION]);
  });

  it('turns its stream-json into the panel’s', () => {
    const events = run(gemini, [
      { type: 'init', timestamp: 't', session_id: SESSION, model: 'gemini-2.5-pro' },
      { type: 'message', timestamp: 't', role: 'user', content: 'warmer' },
      { type: 'tool_use', timestamp: 't', tool_name: 'replace', tool_id: 'r1', parameters: { file_path: `${ws}/instrument.mix` } },
      { type: 'tool_result', timestamp: 't', tool_id: 'r1', status: 'success' },
      { type: 'message', timestamp: 't', role: 'assistant', content: 'Warmer ', delta: true },
      { type: 'message', timestamp: 't', role: 'assistant', content: 'now.', delta: true },
      { type: 'error', timestamp: 't', severity: 'warning', message: 'slow' },
      { type: 'result', timestamp: 't', status: 'success' },
    ]);
    expect(events[0]).toEqual({ type: 'system', subtype: 'init', session_id: SESSION });
    expect(events.find(e => e.type === 'assistant').message.content[0]).toEqual(
      { type: 'tool_use', id: 'r1', name: 'Edit', input: { file_path: `${ws}/instrument.mix` } });
    // one text block for the streamed deltas, not one per chunk
    expect(events.filter(e => e.event?.type === 'content_block_start')).toHaveLength(1);
    expect(text(events)).toBe('Warmer now.');
    expect(events.some(e => e.type === 'server_error')).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'result', is_error: false, result: '', session_id: SESSION });
  });

  it('reports errors', () => {
    const events = run(gemini, [
      { type: 'error', severity: 'error', message: 'quota' },
      { type: 'result', status: 'error', error: { type: 'x', message: 'failed' } },
    ]);
    expect(events).toEqual([
      { type: 'server_error', error: 'quota' },
      { type: 'result', is_error: true, result: 'failed' },
    ]);
  });
});

describe('a custom command', () => {
  it('runs HOTMIX_AGENT_COMMAND through the shell, with the turn in its environment', () => {
    const old = process.env.HOTMIX_AGENT_COMMAND;
    try {
      delete process.env.HOTMIX_AGENT_COMMAND;
      expect(custom.findBin()).toBe(null);
      process.env.HOTMIX_AGENT_COMMAND = 'my-agent --headless';
      expect(custom.findBin()).toBe('/bin/sh');
      expect(custom.args(turn)).toEqual(['-c', 'my-agent --headless']);
    } finally {
      if (old === undefined) delete process.env.HOTMIX_AGENT_COMMAND;
      else process.env.HOTMIX_AGENT_COMMAND = old;
    }
    const env = custom.env({ ...turn, sessionId: SESSION });
    expect(env).toMatchObject({ HOTMIX_WORKSPACE: ws, HOTMIX_DOC: turn.docFile, HOTMIX_UPLOADS: uploads, HOTMIX_SESSION_ID: SESSION, HOTMIX_SYSTEM_NOTE: SYSTEM_NOTE });
    expect(custom.stdin('warmer', false)).toBe('warmer');
  });

  it('shows plain lines as the reply and passes panel events through', () => {
    const init = { type: 'system', subtype: 'init', session_id: SESSION };
    const events = run(custom, ['Made it', init, 'warmer.']);
    expect(events.filter(e => e.event?.type === 'content_block_start')).toHaveLength(1);
    expect(text(events)).toBe('Made it\nwarmer.\n');
    expect(events).toContainEqual(init);
  });
});
