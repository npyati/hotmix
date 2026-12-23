/**
 * Writes the service worker (scripts/sw-template.js) into the build as
 * sw.js, with this build's id and the app shell it keeps for offline: the
 * page, every script and stylesheet, the Latin fonts and the icons. Only
 * in a build; the dev server has no service worker.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const here = import.meta.dirname;

// Files from public/ that belong to the app shell
export const PUBLIC_SHELL = [
  'manifest.webmanifest',
  'favicon.png',
  'apple-touch-icon.png',
  'hotmix-line-level-flat.svg',
  'brand/icon-192.png',
  'brand/icon-512.png',
];

/** Which built files the shell keeps, from their names in the bundle */
export function shellFiles(fileNames) {
  const keep = (name) => {
    if (!name.startsWith('assets/')) return false;
    if (/\.(js|css|wasm|svg|png)$/.test(name)) return true;
    // Only the Latin faces: the other scripts' subsets are fetched (and
    // then kept) if a page ever needs them
    return /\.woff2$/.test(name) && /-latin(-ext)?-/.test(name);
  };
  return ['./', ...fileNames.filter(keep).sort().map(n => `./${n}`), ...PUBLIC_SHELL.map(n => `./${n}`)];
}

/** The service worker's source for a build */
export function serviceWorkerSource(build, files) {
  return readFileSync(resolve(here, 'sw-template.js'), 'utf8')
    .replace("'__HOTMIX_BUILD__'", JSON.stringify(build))
    .replace('__HOTMIX_PRECACHE__', JSON.stringify(files, null, 2));
}

export function serviceWorkerPlugin(build) {
  return {
    name: 'hotmix-service-worker',
    apply: 'build',
    // After the files are written, from what is on disk: Vite drops a
    // few empty chunks (the docs pages' scripts, CSS-only imports) late
    writeBundle(options, bundle) {
      const dir = options.dir;
      const written = Object.keys(bundle).filter(name => existsSync(resolve(dir, name)));
      writeFileSync(resolve(dir, 'sw.js'), serviceWorkerSource(build, shellFiles(written)));
    },
  };
}
