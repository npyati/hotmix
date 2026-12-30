#!/usr/bin/env node
/**
 * Render an oscillator's own effects through a real browser's nodes
 * (test/browser/own-effects.html in a headless Chrome of its own) and
 * write what test/synth-own-effects.test.js holds the Rust synth to:
 * each case's level and brightness, in test/fixtures/own-effects.json.
 *
 *   node scripts/own-effects-reference.mjs [folder] [--whole]
 *
 * With a folder, the sound itself goes there too (32-bit floats: all of
 * the left, then all of the right); --whole adds whole notes played by the
 * engine, on browser voices and on the synth. CHROME names another browser.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { measure } from '../test/browser/measure.js';

const root = join(import.meta.dirname, '..');
const args = process.argv.slice(2);
const whole = args.includes('--whole');
const folder = args.find(a => !a.startsWith('--'));
const chrome = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (folder) mkdirSync(folder, { recursive: true });

let finish;
const finished = new Promise((resolve, reject) => { finish = { resolve, reject }; });
const cases = {};
const server = await createServer({ root, logLevel: 'error', server: { port: 5397, strictPort: true } });
server.middlewares.stack.unshift({ route: '', handle: (req, res, next) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/own-effects-result') return next();
  const chunks = [];
  req.on('data', d => chunks.push(d));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const name = url.searchParams.get('name');
    if (name) {
      const all = new Float32Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.length));
      const n = all.length / 2;
      if (folder) writeFileSync(join(folder, `${name.replaceAll('/', '__')}.f32`), body);
      if (name.startsWith('nodes/')) cases[name.slice(6)] = measure(all.subarray(0, n), all.subarray(n));
    }
    res.end('ok');
    if (url.searchParams.has('error')) finish.reject(new Error(url.searchParams.get('error')));
    if (url.searchParams.has('done')) finish.resolve();
  });
} });
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'hotmix-chrome-'));
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu',
  `http://localhost:5397/test/browser/own-effects.html${whole ? '?whole' : ''}`], { stdio: 'ignore' });
const limit = setTimeout(() => finish.reject(new Error('the browser took too long')), 120000);
try {
  await finished;
  writeFileSync(join(root, 'test/fixtures/own-effects.json'), `${JSON.stringify(cases, null, 1)}\n`);
  console.log(`${Object.keys(cases).length} cases`);
} finally {
  clearTimeout(limit);
  const gone = new Promise(resolve => browser.once('exit', resolve));
  browser.kill();
  await gone;
  await server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
