/**
 * The code agents the local AI panel can run, one small adapter each.
 *
 * HOTMIX_AGENT picks one: claude (the default), codex, gemini or custom.
 * HOTMIX_AGENT_COMMAND is the command line for custom. HOTMIX_AGENT_MODEL,
 * if set, is passed to codex or gemini as their model.
 *
 * An adapter knows how to find its binary, build one turn's arguments
 * (resuming a conversation where the CLI can), and turn each line of the
 * CLI's output into the events the panel reads: Claude Code's stream-json
 * shapes, which the panel was written for.
 *   {type:'system', subtype:'init', session_id}
 *   {type:'stream_event', event:{type:'content_block_start', content_block:{type:'text'}}}
 *   {type:'stream_event', event:{type:'content_block_delta', delta:{type:'text_delta', text}}}
 *   {type:'assistant', message:{content:[{type:'tool_use', id, name, input}]}}
 *   {type:'result', is_error, result, session_id}
 *
 * Every adapter runs in the chat's own folder. Claude and Gemini are kept
 * to their file tools there; Codex runs in its workspace-write sandbox,
 * which writes only there.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MODELS = ['haiku', 'sonnet', 'opus'];

export const SYSTEM_NOTE = `You are the assistant embedded in HOT MIX, a text-based synthesizer, replying inside a small chat panel in its web UI.
Your working directory holds exactly two files:
- instrument.mix — the user's live instrument document. This is the ONLY file you should change. The UI applies your edits to the running synth immediately after every Write/Edit, so prefer small targeted edits over full rewrites.
- SYNTAX.md — the complete language reference, generated from the app's schemas. Read it before your first edit; only syntax it documents will parse.
The user may attach screenshots as "[Attached image: <path>]" — Read that path to see it.
Ground rules: keep the document parseable at every step (2-space indent for attributes, 4-space for modulation lines); component names must be unique; be conservative with volumes (keep master volume <= 80). After editing, confirm what changed in one short sentence — long answers do not fit the panel.`;

// CLIs without a system-prompt flag get the note at the top of a new chat's first message
function withNote(message, resumed) {
  return resumed ? message : `[From HOT MIX, not the user:\n${SYSTEM_NOTE}]\n\n${message}`;
}

/** The first executable called `name` on PATH or in the extra places */
export function findBin(name, extra = []) {
  const candidates = [
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map(d => path.join(d, name)),
    ...extra,
  ];
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch (e) { /* keep looking */ }
  }
  return null;
}

// `//` starts an absolute path in a Claude Code permission rule
const ruleAbs = (p) => '/' + path.resolve(p).split(path.sep).join('/');
export function toolRules(workspace, uploads) {
  return [
    `Read(${ruleAbs(workspace)}/**)`,
    `Edit(${ruleAbs(workspace)}/**)`,
    `Write(${ruleAbs(workspace)}/**)`,
    `Read(${ruleAbs(uploads)}/**)`,
  ].join(',');
}

const textStart = () => ({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } });
const textDelta = (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
const toolUse = (id, name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const init = (sessionId) => ({ type: 'system', subtype: 'init', session_id: sessionId });
const result = (isError, text, sessionId) => ({ type: 'result', is_error: isError, result: text, ...(sessionId ? { session_id: sessionId } : {}) });

function parseJson(line) {
  try {
    const v = JSON.parse(line);
    return v && typeof v === 'object' ? v : null;
  } catch (e) { return null; }
}

// ---- Claude Code --------------------------------------------------------

export const claude = {
  id: 'claude',
  label: 'Claude Code',
  bin: 'claude',
  models: MODELS,
  findBin: () => findBin('claude', [
    path.join(os.homedir(), '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ]),
  /** The CLI's arguments for one turn; the message goes on stdin */
  args({ model, workspace, uploads, sessionId }) {
    const args = [
      '-p',
      '--output-format', 'stream-json', '--verbose',
      '--include-partial-messages',
      '--model', model,
      '--tools', 'Read,Write,Edit',
      // Only HOT MIX's three file tools: none of the person's own connectors
      // load (a new chat went from about 300 tools and 272k tokens to 3 and 7k)
      '--strict-mcp-config',
      // The rules confine the tools to the chat's folder (and Read to pasted
      // images); anything else is refused without asking
      '--permission-mode', 'dontAsk',
      '--allowedTools', toolRules(workspace, uploads),
      '--append-system-prompt', SYSTEM_NOTE,
      '--add-dir', uploads, // pasted screenshots are readable, nothing else
    ];
    if (sessionId) args.push('--resume', sessionId);
    return args;
  },
  stdin: (message) => message,
  // Its stream-json is what the panel reads already
  parser: () => (line) => {
    const ev = parseJson(line);
    return ev ? [ev] : [];
  },
};

// ---- OpenAI Codex CLI ---------------------------------------------------
// codex exec --json prints JSONL: thread.started {thread_id}, turn.started,
// item.started / item.updated / item.completed {item}, turn.completed,
// turn.failed {error}, error {message}. Resume is `codex exec resume <id>`,
// with exec's options before `resume`; `-` reads the prompt from stdin.

export const codex = {
  id: 'codex',
  label: 'Codex',
  bin: 'codex',
  models: null,
  findBin: () => findBin('codex', ['/opt/homebrew/bin/codex', '/usr/local/bin/codex']),
  args({ workspace, sessionId, agentModel }) {
    const args = [
      'exec',
      '--json',
      '--color', 'never',
      '--cd', workspace,
      '--skip-git-repo-check', // the chat's folder is not a git repository
      // Writes only inside the chat's folder, no network for its commands
      '--sandbox', 'workspace-write',
      // None of the person's own MCP servers load
      '-c', 'mcp_servers={}',
    ];
    if (agentModel) args.push('--model', agentModel);
    if (sessionId) args.push('resume', sessionId);
    args.push('-'); // the prompt comes on stdin
    return args;
  },
  stdin: (message, resumed) => withNote(message, resumed),
  parser() {
    let thread = null;
    const seen = new Set();
    return (line) => {
      const ev = parseJson(line);
      if (!ev) return [];
      const item = ev.item || {};
      switch (ev.type) {
        case 'thread.started':
          thread = ev.thread_id;
          return [init(ev.thread_id)];
        case 'item.started':
        case 'item.updated':
        case 'item.completed': {
          if (item.type === 'agent_message' && ev.type === 'item.completed') {
            return [textStart(), textDelta(String(item.text || ''))];
          }
          if (seen.has(item.id)) return [];
          if (item.type === 'command_execution') {
            seen.add(item.id);
            return [toolUse(item.id, 'Shell', { command: item.command })];
          }
          if (item.type === 'file_change') {
            seen.add(item.id);
            const file = Array.isArray(item.changes) && item.changes[0]?.path;
            return [toolUse(item.id, 'Edit', file ? { file_path: file } : {})];
          }
          if (item.type === 'mcp_tool_call') {
            seen.add(item.id);
            return [toolUse(item.id, String(item.tool || 'Tool'), {})];
          }
          if (item.type === 'error' && ev.type === 'item.completed') {
            return [textStart(), textDelta(`⚠ ${item.message || 'error'}`)];
          }
          return [];
        }
        case 'turn.completed':
          return [result(false, '', thread)];
        case 'turn.failed':
          return [result(true, ev.error?.message || 'Codex turn failed', thread)];
        case 'error':
          return [result(true, ev.message || 'Codex error', thread)];
        default:
          return [];
      }
    };
  },
};

// ---- Gemini CLI ---------------------------------------------------------
// gemini -p … -o stream-json prints JSONL: init {session_id, model},
// message {role, content, delta?}, tool_use {tool_name, tool_id,
// parameters}, tool_result, error {severity, message}, result {status,
// error?}. --resume takes a session UUID.

const GEMINI_TOOLS = { read_file: 'Read', write_file: 'Write', replace: 'Edit' };

export const gemini = {
  id: 'gemini',
  label: 'Gemini CLI',
  bin: 'gemini',
  models: null,
  findBin: () => findBin('gemini', ['/opt/homebrew/bin/gemini', '/usr/local/bin/gemini']),
  args({ uploads, sessionId, agentModel, message, resumed }) {
    const args = [
      // `=` keeps a message that starts with "-" from reading as a flag
      `--prompt=${withNote(message, resumed)}`,
      '--output-format', 'stream-json',
      // File edits run without asking; anything that would ask (shell
      // commands) is refused, since nobody is there to answer. Its file
      // tools stay inside the workspace: the chat's folder, plus uploads
      '--approval-mode', 'auto_edit',
      // Untrusted folders force the approval mode back to default, which
      // refuses every edit headless; this trusts the chat's folder for this run only
      '--skip-trust',
      `--include-directories=${uploads}`, // pasted screenshots
      // Only MCP servers with this name load: none of the person's own
      '--allowed-mcp-server-names=hotmix-none',
    ];
    if (agentModel) args.push('--model', agentModel);
    if (sessionId) args.push('--resume', sessionId);
    return args;
  },
  stdin: () => '', // the message is in --prompt
  parser() {
    let session = null;
    let inText = false;
    return (line) => {
      const ev = parseJson(line);
      if (!ev) return [];
      switch (ev.type) {
        case 'init':
          session = ev.session_id;
          return [init(ev.session_id)];
        case 'message': {
          if (ev.role !== 'assistant' || typeof ev.content !== 'string') return [];
          const out = [];
          if (!inText || !ev.delta) out.push(textStart());
          inText = !!ev.delta;
          out.push(textDelta(ev.content));
          return out;
        }
        case 'tool_use': {
          inText = false;
          const p = ev.parameters || {};
          const file = p.file_path || p.absolute_path || p.path;
          return [toolUse(ev.tool_id, GEMINI_TOOLS[ev.tool_name] || String(ev.tool_name), file ? { file_path: file } : {})];
        }
        case 'tool_result':
          inText = false;
          return [];
        case 'error':
          return ev.severity === 'error' ? [{ type: 'server_error', error: ev.message }] : [];
        case 'result':
          return [result(ev.status === 'error', ev.error?.message || '', session)];
        default:
          return [];
      }
    };
  },
};

// ---- Any other command --------------------------------------------------
// HOTMIX_AGENT_COMMAND runs through /bin/sh in the chat's folder. It gets
// the message on stdin and these in its environment: HOTMIX_WORKSPACE,
// HOTMIX_DOC (instrument.mix's path), HOTMIX_UPLOADS, HOTMIX_SESSION_ID
// (when resuming) and HOTMIX_SYSTEM_NOTE. It edits instrument.mix; plain
// lines it prints show as its reply. Lines of Claude stream-json pass
// through as they are, so it may send {"type":"system","subtype":"init",
// "session_id":"<uuid>"} to be resumed next turn.

const PANEL_TYPES = new Set(['system', 'stream_event', 'assistant', 'result', 'server_error']);

export const custom = {
  id: 'custom',
  label: 'Custom command',
  bin: null,
  models: null,
  findBin: () => (process.env.HOTMIX_AGENT_COMMAND || '').trim() ? '/bin/sh' : null,
  args: () => ['-c', process.env.HOTMIX_AGENT_COMMAND || ''],
  env: ({ workspace, uploads, sessionId, docFile }) => ({
    HOTMIX_WORKSPACE: workspace,
    HOTMIX_DOC: docFile,
    HOTMIX_UPLOADS: uploads,
    HOTMIX_SESSION_ID: sessionId || '',
    HOTMIX_SYSTEM_NOTE: SYSTEM_NOTE,
  }),
  stdin: (message) => message,
  parser() {
    let started = false;
    return (line) => {
      const ev = parseJson(line);
      if (ev && PANEL_TYPES.has(ev.type)) return [ev];
      const out = [];
      if (!started) { out.push(textStart()); started = true; }
      out.push(textDelta(line + '\n'));
      return out;
    };
  },
};

export const ADAPTERS = { claude, codex, gemini, custom };

/** The adapter HOTMIX_AGENT names (claude when unset); null for an unknown name */
export function pickAdapter(env = process.env) {
  const name = String(env.HOTMIX_AGENT || 'claude').trim().toLowerCase() || 'claude';
  return ADAPTERS[name] || null;
}
