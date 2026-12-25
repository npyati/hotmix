/** A hash of the Rust DSP's sources, to tell when the built kernel is stale */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function dspSourceHash(crate) {
  // Every .rs under src/, subfolders included (synth/, ffi/, native/)
  const rust = readdirSync(join(crate, 'src'), { recursive: true })
    .map(f => String(f).split('\\').join('/'))
    .filter(f => f.endsWith('.rs'))
    .sort();
  const files = ['Cargo.toml', ...rust.map(f => `src/${f}`)];
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(`${file}\n`);
    hash.update(readFileSync(join(crate, file), 'utf8').replace(/\r\n/g, '\n'));
  }
  return hash.digest('hex').slice(0, 16);
}
