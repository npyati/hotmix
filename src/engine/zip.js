/**
 * Reading a zip file, for sample packs (packs.js). The list of files is
 * read from the end of the zip; each file is unpacked only when asked for,
 * by the browser's own inflate, so a large pack never sits in memory whole.
 * What a zip claims about itself isn't trusted: sizes are counted as a file
 * unpacks and its checksum is compared.
 */

/** An error whose message can be shown as it is */
export class ZipError extends Error {}

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
const BIG = 0xffffffff;

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function bytesOf(blob, from, to) {
  return new Uint8Array(await blob.slice(from, to).arrayBuffer());
}

const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** File names are UTF-8, or one byte a letter in older zips */
function nameOf(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    return String.fromCharCode(...bytes);
  }
}

async function inflate(blob, limit) {
  const reader = blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new ZipError('too big');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/**
 * The files in a zip (a File or Blob): [{ path, encrypted, read(limit) }].
 * `read` gives the unpacked bytes, and throws if they are damaged or more
 * than `limit`.
 */
export async function readZip(blob) {
  const tail = await bytesOf(blob, Math.max(0, blob.size - 65557), blob.size);
  const view = viewOf(tail);
  let end = tail.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== END) end--;
  if (end < 0) throw new ZipError("isn't a zip file, or it was cut short");
  const count = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  const start = view.getUint32(end + 16, true);
  if (count === 0xffff || size === BIG || start === BIG) {
    throw new ZipError('is too big a zip to read: unzip it and load the folder');
  }
  if (start + size > blob.size) throw new ZipError('is damaged');

  const list = await bytesOf(blob, start, start + size);
  const at = viewOf(list);
  const files = [];
  for (let i = 0, p = 0; i < count; i++) {
    if (p + 46 > list.length || at.getUint32(p, true) !== ENTRY) throw new ZipError('is damaged');
    const flags = at.getUint16(p + 8, true);
    const method = at.getUint16(p + 10, true);
    const crc = at.getUint32(p + 16, true);
    const packed = at.getUint32(p + 20, true);
    const full = at.getUint32(p + 24, true);
    const nameLength = at.getUint16(p + 28, true);
    const offset = at.getUint32(p + 42, true);
    const path = nameOf(list.subarray(p + 46, p + 46 + nameLength)).replace(/\\/g, '/');
    p += 46 + nameLength + at.getUint16(p + 30, true) + at.getUint16(p + 32, true);
    if (path.endsWith('/')) continue; // a folder
    files.push({
      path,
      encrypted: (flags & 1) !== 0,
      async read(limit = Infinity) {
        const head = await bytesOf(blob, offset, offset + 30);
        if (head.length < 30 || viewOf(head).getUint32(0, true) !== LOCAL) throw new ZipError('damaged');
        const from = offset + 30 + viewOf(head).getUint16(26, true) + viewOf(head).getUint16(28, true);
        const body = blob.slice(from, from + packed);
        let bytes;
        if (method === 0) {
          if (packed > limit) throw new ZipError('too big');
          bytes = new Uint8Array(await body.arrayBuffer());
        } else if (method === 8) {
          bytes = await inflate(body, limit);
        } else throw new ZipError('packed in a way this page cannot read');
        if (bytes.length !== full || crc32(bytes) !== crc) throw new ZipError('damaged');
        return bytes;
      },
    });
  }
  return files;
}

/**
 * A zip of some files: [{ path, bytes }], as a Blob. Nothing is squeezed:
 * sound hardly shrinks, and any unzipper reads it.
 */
export function makeZip(files, date = new Date()) {
  const time = date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1;
  const day = Math.max(0, date.getFullYear() - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate();
  const parts = [], list = [];
  let at = 0, listed = 0;
  for (const { path, bytes } of files) {
    const name = new TextEncoder().encode(path);
    // What both headers say: version, flags (names are UTF-8), stored, when, checksum, sizes, name
    const about = new DataView(new ArrayBuffer(26));
    [20, 0x0800, 0, time, day].forEach((n, i) => about.setUint16(i * 2, n, true));
    [crc32(bytes), bytes.length, bytes.length].forEach((n, i) => about.setUint32(10 + i * 4, n, true));
    about.setUint16(22, name.length, true);
    const local = new DataView(new ArrayBuffer(4));
    local.setUint32(0, LOCAL, true);
    parts.push(local, about, name, bytes);
    const entry = new DataView(new ArrayBuffer(6));
    entry.setUint32(0, ENTRY, true);
    entry.setUint16(4, 20, true);
    const rest = new DataView(new ArrayBuffer(14)); // no comment, plain file, and where it starts
    rest.setUint32(10, at, true);
    list.push(entry, about, rest, name);
    at += 30 + name.length + bytes.length;
    listed += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, listed, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...list, end], { type: 'application/zip' });
}
