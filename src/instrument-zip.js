/**
 * An instrument with its sounds, as one file: a zip (`my kit.hotz`) of the
 * `.hot` text and a `samples` folder of the sound files it names, each as
 * it was dropped. Unzipped, it is a plain `.hot` file and ordinary sounds.
 *
 * It is known by what is in it, not by its name: a zip or folder with one
 * `.hot` file at its top is an instrument, any other is a pack of sounds.
 */
import { makeZip } from './engine/zip.js';
import { fileOf, hidden, MAX_SOUND_BYTES, packBytes } from './engine/packs.js';
import { findSample, fingerprint, isAudioFile, keepSound, keptBytes, parseFileValue, sampleFiles } from './engine/samples.js';
import { FILE_EXTENSION, fileNameFor, readInstrumentFile } from './instrument-file.js';

export const ZIP_EXTENSION = '.hotz';

// (what a file system refuses in a name becomes "-")
const safe = (name) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '') || 'sound';

/**
 * `text` and the sounds it names, as a zip: { blob, file, sounds (how
 * many are in it), missing (`file` values whose sound isn't here) }.
 * `stamped` is the text as a file holds it.
 */
export async function zipInstrument(name, text, stamped = text, bytesOf = async (id) => await keptBytes(id) ?? packBytes(id)) {
  const plain = fileNameFor(name);
  const files = [{ path: plain, bytes: new TextEncoder().encode(stamped) }];
  const missing = [], taken = new Set(), held = new Set();
  for (const value of sampleFiles(text)) {
    const read = parseFileValue(value);
    const id = read.id ?? findSample(value)?.id;
    if (held.has(id)) continue;
    const bytes = id ? await bytesOf(id) : null;
    if (!bytes) { missing.push(value); continue; }
    held.add(id);
    // Two sounds can share a name: the second says which it is
    let path = safe(read.name);
    if (taken.has(path.toLowerCase())) path = path.replace(/(\.[^.]*)?$/, (end) => ` ${id}${end}`);
    taken.add(path.toLowerCase());
    files.push({ path: `samples/${path}`, bytes });
  }
  return { blob: makeZip(files), file: plain.slice(0, -FILE_EXTENSION.length) + ZIP_EXTENSION, sounds: held.size, missing };
}

/** The instrument among a zip's or folder's files: { hot, sounds }, or null when they are a pack */
export function instrumentAmong(files) {
  const seen = files.filter(f => !hidden(f.path));
  const top = seen[0]?.path.split('/')[0];
  const inside = top && seen.every(f => f.path.startsWith(`${top}/`)) ? top.length + 1 : 0;
  const hot = seen.filter(f => f.path.endsWith(FILE_EXTENSION) && !f.path.slice(inside).includes('/'));
  return hot.length === 1 ? { hot: hot[0], sounds: seen.filter(f => isAudioFile({ name: fileOf(f.path) })) } : null;
}

/**
 * Read an instrument found by instrumentAmong, keeping the sounds its text
 * names in this browser: { name, text } or { error }. A sound is matched by
 * its fingerprint, so one that was changed or damaged isn't taken for the
 * one named; the text's other sounds are left out. `keep` is where a sound
 * goes (the iPhone app keeps them itself).
 */
export async function openInstrument({ hot, sounds }, keep = keepSound) {
  const name = fileOf(hot.path);
  let read;
  try {
    read = await readInstrumentFile(new File([await hot.read(MAX_SOUND_BYTES)], name));
  } catch (e) {
    return { error: `${name} couldn't be read` };
  }
  if (read.error) return read;
  const wanted = sampleFiles(read.text).map(parseFileValue);
  for (const sound of sounds) {
    try {
      const bytes = await sound.read(MAX_SOUND_BYTES);
      const id = await fingerprint(bytes);
      const match = wanted.find(w => (w.id ? w.id === id : safe(w.name) === fileOf(sound.path)));
      if (match && !findSample(`${match.name} #${id}`)) await keep({ id, name: match.name, bytes });
    } catch (e) { /* it stays missing, and is said to be as the text opens */ }
  }
  return { name, text: read.text };
}
