/** An instrument saved with its sounds, and opened again */
import { describe, it, expect, beforeEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { instrumentAmong, openInstrument, zipInstrument } from '../src/instrument-zip.js';
import { filesInZip, isZipFile } from '../src/engine/packs.js';
import { makeZip, readZip } from '../src/engine/zip.js';
import { clearDecoded, fingerprint, findSample, missingSamples } from '../src/engine/samples.js';

const bytes = (text) => new TextEncoder().encode(text);
const KICK = bytes('kick '.repeat(99)), SNARE = bytes('snare '.repeat(99));
const [KICK_ID, SNARE_ID] = await Promise.all([fingerprint(KICK), fingerprint(SNARE)]);
const HERE = new Map([[KICK_ID, KICK], [SNARE_ID, SNARE]]);
const from = async (id) => HERE.get(id) ?? null;
const DOC = `name my kit\nnote c2\n  sample kick\n    file hit.wav #${KICK_ID}\nnote d2\n  sample snare\n    file hit.wav #${SNARE_ID}\nnote e2\n  sample again\n    file hit.wav #${KICK_ID}\n`;
const files = async (blob) => filesInZip(new File([blob], 'x.hotz'));

beforeEach(() => {
  clearDecoded();
  // (decoding needs a browser: here, a sound is one sample long)
  globalThis.OfflineAudioContext = class {
    decodeAudioData = async () => ({ length: 1, numberOfChannels: 1, getChannelData: () => new Float32Array(1) });
  };
});

describe('Save with sounds', () => {
  it('holds the text and each sound once, as it was dropped', async () => {
    const { blob, file, sounds, missing } = await zipInstrument('my kit', DOC, `# stamp\n${DOC}`, from);
    expect([file, sounds, missing]).toEqual(['my kit.hotz', 2, []]);
    const inside = await readZip(blob);
    expect(inside.map(f => f.path)).toEqual(['my kit.hot', 'samples/hit.wav', `samples/hit ${SNARE_ID}.wav`]);
    expect(new TextDecoder().decode(await inside[0].read())).toBe(`# stamp\n${DOC}`);
    expect(await inside[2].read()).toEqual(SNARE);
    expect(isZipFile({ name: file })).toBe(true);
  });
  it('says which sounds it hasn\'t got', async () => {
    const { sounds, missing } = await zipInstrument('k', `${DOC}sample gone\n  file gone.wav #0badf00d\n`, undefined, from);
    expect([sounds, missing]).toEqual([2, ['gone.wav #0badf00d']]);
  });
  it('is a zip other programs read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hotz-'));
    try {
      writeFileSync(join(dir, 'a.zip'), new Uint8Array(await makeZip([{ path: 'é kit.hot', bytes: KICK }, { path: 'samples/b.wav', bytes: SNARE }]).arrayBuffer()));
      const read = 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;sys.stdout.buffer.write("|".join(z.namelist()).encode()+b"|"+z.read("samples/b.wav"))';
      expect(execFileSync('python3', ['-I', '-c', read, join(dir, 'a.zip')]).toString()).toBe(`é kit.hot|samples/b.wav|${new TextDecoder().decode(SNARE)}`);
    } finally { rmSync(dir, { recursive: true }); }
  });
});

describe('Opening one', () => {
  it('brings its sounds in, so nothing is missing', async () => {
    const { blob } = await zipInstrument('my kit', DOC, DOC, from);
    expect(missingSamples(DOC)).toHaveLength(2);
    expect(await openInstrument(instrumentAmong(await files(blob)))).toEqual({ name: 'my kit.hot', text: DOC });
    expect(missingSamples(DOC)).toEqual([]);
    expect(findSample(`x #${KICK_ID}`).name).toBe('hit.wav');
  });
  it('takes only the sounds the text names, by their fingerprint', async () => {
    const blob = makeZip([{ path: 'a.hot', bytes: bytes(DOC) }, { path: 'samples/hit.wav', bytes: bytes('something else') }, { path: 'samples/renamed.wav', bytes: SNARE }]);
    await openInstrument(instrumentAmong(await files(blob)));
    expect(missingSamples(DOC)).toEqual([`hit.wav #${KICK_ID}`]);
  });
  it('knows one from a pack by what is in it', () => {
    const among = (...paths) => !!instrumentAmong(paths.map(path => ({ path })));
    expect(among('a.hot', 'samples/k.wav')).toBe(true);
    expect(among('My Kit/a.hot', 'My Kit/samples/k.wav', '__MACOSX/My Kit/._a.hot', 'My Kit/.DS_Store')).toBe(true);
    expect(among('Kicks/k.wav', 'Kicks/s.wav')).toBe(false);
    expect(among('Kicks/k.wav', 'Extras/a.hot')).toBe(false);
    expect(among('a.hot', 'b.hot', 'k.wav')).toBe(false);
    expect(among()).toBe(false);
  });
});
