/**
 * Vite dev-server middleware: the local AI panel's backend.
 *
 * It runs the code agent HOTMIX_AGENT names (claude, the default; codex;
 * gemini; or custom, the command in HOTMIX_AGENT_COMMAND). Each one is a
 * small adapter in agent-adapters.js; the README's "Wire your code agent"
 * says how to set each up.
 *
 * POST /api/claude/chat writes the current document into a sandboxed
 * per-chat workspace (.claude-live/<chat id>/instrument.mix +
 * SYNTAX.md — one folder per panel tab, so parallel chats never share
 * files, and the CLI's resumed sessions stay keyed to that folder), spawns the
 * agent's CLI headless in that folder, and streams its output back as
 * NDJSON, turned by the adapter into Claude Code's stream-json shapes. While the turn
 * runs, the workspace is watched: every change to instrument.mix is
 * pushed into the stream as a {type:'doc_update', text} event so the
 * editor updates live mid-turn.
 *
 * POST /api/claude/ask is the docs search's question: the docs' pages go
 * into .claude-live/docs-search/ and the agent answers from them in the
 * same stream, able to read that folder and to write nothing.
 *
 * POST /api/claude/upload stores a pasted image in the OS temp dir (never
 * the repo) and GET /api/claude/uploads/<name> serves it back; the CLI is
 * granted read access to that folder.
 *
 * Dev-only by construction — the production build has no server. The
 * panel probes GET /api/claude/ping, which names the agent and says
 * whether its command was found, and explains itself when it wasn't.
 *
 * Every /api/claude/* request passes guardRequest first: the page itself
 * (same origin, on a local host name or address) may call it, no other
 * site may. POSTs must carry JSON (or, for uploads, an image type), which
 * a cross-site form or no-cors fetch cannot send without a CORS preflight,
 * and the preflight is never answered.
 */
import { spawn } from 'node:child_process';
import { pickAdapter, claude, toolRules } from './agent-adapters.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const WORKSPACE_ROOT = path.resolve('.claude-live');
const UPLOADS = path.join(os.tmpdir(), 'hotmix-claude-uploads');
const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const MAX_UPLOAD = 10 * 1024 * 1024;

export { toolRules };

// Session ids the CLIs hand out are UUIDs; anything else never reaches a resume flag
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isSessionId(value) {
  return typeof value === 'string' && SESSION_ID.test(value);
}

const LOCAL_HOST = /^(localhost|[\w-]+\.localhost|127(\.\d{1,3}){3}|\[[0-9a-f:.]+\]|\d{1,3}(\.\d{1,3}){3})$/i;

function isLoopback(address) {
  const a = String(address).toLowerCase().replace(/^::ffff:/, '');
  return a === '::1' || /^127(\.\d{1,3}){3}$/.test(a);
}

function hostname(hostHeader) {
  const h = String(hostHeader || '').trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.replace(/:\d+$/, '');
}

/**
 * Is this request from HOT MIX's own page? Pure, for tests.
 * @param {{method?: string, headers: object, socket?: {remoteAddress?: string}}} req
 *   Node-style request (lowercase headers)
 * @returns {{ok: true} | {ok: false, status: number, reason: string}}
 */
export function guardRequest(req) {
  const headers = req.headers || {};

  // From this machine only, even when the dev server is open to the
  // network (`vite --host`): the CLI runs as you
  const remote = req.socket?.remoteAddress;
  if (remote !== undefined && !isLoopback(remote)) {
    return { ok: false, status: 403, reason: 'this machine only' };
  }

  const method = (req.method || 'GET').toUpperCase();
  const host = String(headers.host || '').toLowerCase();

  // Reached by a host name that isn't this machine (DNS rebinding): no
  if (!host || !LOCAL_HOST.test(hostname(host))) {
    return { ok: false, status: 403, reason: 'local requests only' };
  }

  // Browsers say where a request comes from; only the page itself may call
  const origin = headers.origin;
  if (origin !== undefined) {
    let originHost;
    try { originHost = new URL(origin).host.toLowerCase(); } catch (e) { originHost = null; }
    if (originHost !== host) return { ok: false, status: 403, reason: 'cross-origin request refused' };
  }
  const site = headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    return { ok: false, status: 403, reason: 'cross-origin request refused' };
  }

  if (method === 'OPTIONS') return { ok: false, status: 403, reason: 'no cross-origin access' };
  if (method === 'POST') {
    const type = String(headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json' && !IMAGE_TYPES[type]) {
      return { ok: false, status: 415, reason: 'send application/json' };
    }
  }
  return { ok: true };
}

// Chats begun before the document file was renamed (instrument.clarity ->
// instrument.mix) resume sessions that remember the old name. Every turn
// moves a leftover old file aside (never deleted: it may hold the only copy
// of edits that didn't reach the editor), and a resumed turn opens with
// this note, so Claude edits the file the page watches
export const LEGACY_DOC = 'instrument.clarity';
export const RESUME_NOTE = `[From HOT MIX, not the user: the live document is instrument.mix in your working directory, rewritten with the user's current text just before this message. Read it before editing, and edit only that file. Any instrument.clarity or instrument.clarity.old file is a leftover from before a rename; never edit it.]`;

/** Write this turn's files into the chat's folder; returns the document's path. Pure but for the disk, for tests. */
export function prepareWorkspace(workspace, doc, syntax) {
  fs.mkdirSync(workspace, { recursive: true });
  const legacy = path.join(workspace, LEGACY_DOC);
  const aside = `${legacy}.old`;
  if (fs.existsSync(legacy) && !fs.existsSync(aside)) fs.renameSync(legacy, aside);
  const docFile = path.join(workspace, 'instrument.mix');
  fs.writeFileSync(docFile, typeof doc === 'string' ? doc : '');
  if (typeof syntax === 'string' && syntax) fs.writeFileSync(path.join(workspace, 'SYNTAX.md'), syntax);
  return docFile;
}

/** The message as the CLI gets it: a resumed turn opens with the note */
export function turnMessage(message, resumed) {
  return resumed ? `${RESUME_NOTE}\n\n${message}` : message;
}

/** Claude Code's arguments for one turn */
export function chatArgs(opts) {
  return claude.args(opts);
}

/** What the ping reports: the agent wired up and whether its command was found */
export function agentStatus(env = process.env) {
  const adapter = pickAdapter(env);
  if (!adapter) {
    return { ok: false, agent: String(env.HOTMIX_AGENT), label: String(env.HOTMIX_AGENT), found: false, error: 'HOTMIX_AGENT must be claude, codex, gemini or custom' };
  }
  const found = !!adapter.findBin();
  return {
    ok: found,
    agent: adapter.id,
    label: adapter.label,
    command: adapter.id === 'custom' ? 'HOTMIX_AGENT_COMMAND' : adapter.bin,
    found,
    models: adapter.models,
  };
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

/** A POST's JSON object; answers the request itself and returns null when it isn't one */
async function readPayload(req, res) {
  const refuse = (status, reason) => {
    res.statusCode = status;
    res.end(reason);
    return null;
  };
  if (req.method !== 'POST') return refuse(405, 'POST only');
  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (e) {
    return refuse(400, 'invalid JSON');
  }
  return payload && typeof payload === 'object' ? payload : refuse(400, 'send a JSON object');
}

/** The agent wired up and its command; answers the request itself when there is none */
function readyAgent(res) {
  const adapter = pickAdapter();
  const bin = adapter?.findBin();
  if (adapter && bin) return { adapter, bin };
  res.statusCode = 500;
  if (!adapter) res.end('HOTMIX_AGENT must be claude, codex, gemini or custom');
  else {
    res.end(adapter.id === 'custom'
      ? 'HOTMIX_AGENT_COMMAND is not set — see "Wire your code agent" in the README'
      : `${adapter.bin} command not found — install ${adapter.label} first (see "Wire your code agent" in the README)`);
  }
  return null;
}

/** Start one turn of the agent and open the stream the page reads */
function start(res, adapter, bin, turn) {
  let proc;
  try {
    proc = spawn(bin, adapter.args(turn), {
      cwd: turn.workspace,
      env: { ...process.env, ...(adapter.env ? adapter.env(turn) : {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true, // own process group -> clean kill
    });
  } catch (e) {
    res.statusCode = 500;
    res.end(`could not start ${adapter.label}: ${e.message}`);
    return null;
  }
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  return proc;
}

/** Pass the agent's output to the page until it finishes, or the page goes away */
function relay(res, adapter, bin, proc, { onLine, onClose, onEnd } = {}) {
  const parse = adapter.parser();
  const kill = () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return; // done
    try { process.kill(-proc.pid, 'SIGTERM'); } catch (e) { /* already gone */ }
  };
  // Stop, or the tab closing, aborts the fetch: the response closes
  // (the request's own 'close' already fired once its body was read)
  res.on('close', kill);

  let stderrBuf = '';
  proc.stderr.on('data', d => { stderrBuf += d; });

  const rl = readline.createInterface({ input: proc.stdout });
  rl.on('line', line => {
    if (res.destroyed || res.writableEnded) return;
    for (const ev of parse(line)) res.write(JSON.stringify(ev) + '\n');
    onLine?.();
  });

  proc.on('close', (code) => {
    onClose?.();
    if (res.writableEnded || res.destroyed) return;
    onEnd?.();
    if (code !== 0) {
      res.write(JSON.stringify({
        type: 'server_error',
        error: stderrBuf.trim() || `${adapter.bin || 'the command'} exited with code ${code}`,
      }) + '\n');
    }
    res.end();
  });

  proc.stdin.on('error', () => { /* a CLI that never reads stdin */ });
}

/** The docs' pages as files for the agent: { 'filters.md': text }. Only plain page names are written */
export function writeDocs(workspace, pages) {
  fs.mkdirSync(workspace, { recursive: true });
  for (const [name, text] of Object.entries(pages && typeof pages === 'object' ? pages : {})) {
    if (/^[a-z0-9-]+\.md$/.test(name) && typeof text === 'string') fs.writeFileSync(path.join(workspace, name), text);
  }
}

/** The question as the agent gets it, after the sections the search found */
export function askMessage(question, passages) {
  const found = typeof passages === 'string' ? passages.trim().slice(0, 40000) : '';
  return `${found ? `Sections of the documentation that may answer:\n\n${found}\n\n----\n\n` : ''}Question: ${question}`;
}

export function claudeLivePlugin() {
  return {
    name: 'hotmix-claude-live',
    configureServer(server) {
      server.middlewares.use('/api/claude', (req, res, next) => {
        const verdict = guardRequest(req);
        if (verdict.ok) { next(); return; }
        res.statusCode = verdict.status;
        res.end(verdict.reason);
      });

      server.middlewares.use('/api/claude/ping', (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(agentStatus()));
      });

      server.middlewares.use('/api/claude/upload', async (req, res) => {
        const ext = IMAGE_TYPES[(req.headers['content-type'] || '').split(';')[0]];
        if (req.method !== 'POST' || !ext) {
          res.statusCode = 400;
          res.end('POST an image (png, jpeg, gif, webp)');
          return;
        }
        let data;
        try {
          data = await readRaw(req, MAX_UPLOAD);
        } catch (e) {
          res.statusCode = 413;
          res.end('image too large (10 MB max)');
          return;
        }
        fs.mkdirSync(UPLOADS, { recursive: true });
        const name = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
        const file = path.join(UPLOADS, name);
        fs.writeFileSync(file, data);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ url: `/api/claude/uploads/${name}`, path: file }));
      });

      server.middlewares.use('/api/claude/uploads', (req, res) => {
        const name = path.basename(decodeURIComponent((req.url || '').split('?')[0]));
        const type = Object.keys(IMAGE_TYPES).find(t => name.endsWith('.' + IMAGE_TYPES[t]));
        const file = path.join(UPLOADS, name);
        if (!type || !fs.existsSync(file)) {
          res.statusCode = 404;
          res.end('not found');
          return;
        }
        res.setHeader('Content-Type', type);
        fs.createReadStream(file).pipe(res);
      });

      server.middlewares.use('/api/claude/chat', async (req, res) => {
        const payload = await readPayload(req, res);
        if (!payload) return;
        if (payload.session_id != null && !isSessionId(payload.session_id)) {
          res.statusCode = 400;
          res.end('session_id must be a session UUID');
          return;
        }

        const message = (typeof payload.message === 'string' ? payload.message : '').trim();
        if (!message) {
          res.statusCode = 400;
          res.end('message is required');
          return;
        }
        const found = readyAgent(res);
        if (!found) return;
        const { adapter, bin } = found;
        // The panel's model menu is Claude's; the others use HOTMIX_AGENT_MODEL
        const model = payload.model || 'sonnet';
        if (adapter.models && !adapter.models.includes(model)) {
          res.statusCode = 400;
          res.end(`model must be one of: ${adapter.models.join(', ')}`);
          return;
        }
        // One folder per chat tab; fresh document state for this turn
        const chatId = String(payload.chat_id || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'default';
        const WORKSPACE = path.join(WORKSPACE_ROOT, chatId);
        fs.mkdirSync(UPLOADS, { recursive: true });
        const DOC_FILE = prepareWorkspace(WORKSPACE, payload.doc, payload.syntax);
        const sessionId = payload.session_id || null;
        const resumed = !!sessionId;
        const text = turnMessage(message, resumed);
        const turn = {
          model, workspace: WORKSPACE, uploads: UPLOADS, sessionId, docFile: DOC_FILE,
          agentModel: (process.env.HOTMIX_AGENT_MODEL || '').trim() || null,
          message: text, resumed,
        };
        const proc = start(res, adapter, bin, turn);
        if (!proc) return;

        // Live document mirror: any change to instrument.mix flows
        // into the stream immediately
        let lastSent = payload.doc || '';
        const pushDoc = (final = false) => {
          if (res.destroyed || res.writableEnded) return; // client gone
          try {
            const text = fs.readFileSync(DOC_FILE, 'utf8');
            // A save empties the file before filling it: an empty read
            // mid-turn waits, so the editor never flashes blank
            if (!text && !final) return;
            if (text !== lastSent) {
              lastSent = text;
              res.write(JSON.stringify({ type: 'doc_update', text }) + '\n');
            }
          } catch (e) { /* mid-write race — the next event catches up */ }
        };
        let watcher = null;
        try {
          watcher = fs.watch(WORKSPACE, () => pushDoc()); // dir watch survives atomic renames
        } catch (e) { /* fall back to per-event checks */ }

        relay(res, adapter, bin, proc, {
          onLine: () => pushDoc(), // belt-and-braces alongside the watcher
          onClose: () => { if (watcher) watcher.close(); },
          onEnd: () => pushDoc(true),
        });
        proc.stdin.end(adapter.stdin(text, resumed));
      });

      server.middlewares.use('/api/claude/ask', async (req, res) => {
        const payload = await readPayload(req, res);
        if (!payload) return;
        const question = (typeof payload.question === 'string' ? payload.question : '').trim().slice(0, 2000);
        if (!question) {
          res.statusCode = 400;
          res.end('question is required');
          return;
        }
        const found = readyAgent(res);
        if (!found) return;
        const { adapter, bin } = found;
        const workspace = path.join(WORKSPACE_ROOT, 'docs-search');
        writeDocs(workspace, payload.pages);
        const turn = {
          ask: true,
          model: 'sonnet', workspace, sessionId: null, resumed: false,
          agentModel: (process.env.HOTMIX_AGENT_MODEL || '').trim() || null,
          message: askMessage(question, payload.passages),
        };
        const proc = start(res, adapter, bin, turn);
        if (!proc) return;
        relay(res, adapter, bin, proc);
        proc.stdin.end(adapter.stdin(turn.message, false, true));
      });
    },
  };
}
