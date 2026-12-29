/**
 * Sample packs: the zip reader, what a pack keeps, and a kit's text.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
} from '../src/dsl/schemas.js';
import { InstanceStore } from '../src/dsl/instance-store.js';
import { Parser } from '../src/dsl/parser.js';
import { AudioEngine } from '../src/engine/engine.js';
import { LoopPlayer } from '../src/engine/loop-player.js';
import { readZip, crc32 } from '../src/engine/zip.js';
import {
  filesInZip, filesInFolder, keepPack, listPacks, removePack, renamePack, setPackStorage, soundsAmong, supplyFromPacks,
} from '../src/engine/packs.js';
import { addDecoded, clearDecoded, fileValue, findSample, missingSamples, usesSamples } from '../src/engine/samples.js';
import { kitLines, kitNotes } from '../src/kit.js';
import { byFolder, matching } from '../src/ui/samples-dialog.js';
import { fakeContext } from './helpers/fake-audio.js';

initializeChordValues();
const bytes = (text) => new TextEncoder().encode(text);

/** A zip of [path, bytes, { store, flags, crc }] */
function zip(files, name = 'Kit.zip') {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [path, data, { store = false, flags = 0, crc = crc32(data) } = {}] of files) {
    const body = store ? data : new Uint8Array(deflateRawSync(data));
    const file = bytes(path);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(26, file.length, true);
    parts.push(new Uint8Array(local.buffer), file, body);
    const row = new DataView(new ArrayBuffer(46));
    row.setUint32(0, 0x02014b50, true);
    row.setUint16(8, flags, true);
    row.setUint16(10, store ? 0 : 8, true);
    row.setUint32(16, crc, true);
    row.setUint32(20, body.length, true);
    row.setUint32(24, data.length, true);
    row.setUint16(28, file.length, true);
    row.setUint32(42, at, true);
    list.push(new Uint8Array(row.buffer), file);
    at += 30 + file.length + body.length;
  }
  const size = list.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return new File([...parts, ...list, new Uint8Array(end.buffer)], name);
}

function memory({ room = Infinity } = {}) {
  const packs = new Map();
  const sounds = new Map();
  return {
    sounds,
    packs: async () => [...packs.values()],
    putPack: async (p) => { packs.set(p.id, p); },
    deletePack: async (id) => { packs.delete(id); },
    soundIds: async () => [...sounds.keys()],
    sound: async (id) => sounds.get(id) ?? null,
    putSound: async (id, b) => {
      if (sounds.size >= room) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      sounds.set(id, b);
    },
    deleteSounds: async (ids) => { for (const id of ids) sounds.delete(id); },
  };
}

function parse(text) {
  const store = new InstanceStore();
  const result = new Parser({ AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils }, store).parse(text);
  return { store, result };
}

const KICK = bytes('kick '.repeat(500));
const SNARE = bytes('snare '.repeat(500));

let kept;
beforeEach(() => { clearDecoded(); kept = memory(); setPackStorage(kept); });

describe('The zip reader', () => {
  it('reads stored and deflated files, and leaves folders out', async () => {
    const files = await readZip(zip([['a/', bytes(''), { store: true }], ['a/kick.wav', KICK], ['snare é.wav', SNARE, { store: true }]]));
    expect(files.map(f => f.path)).toEqual(['a/kick.wav', 'snare é.wav']);
    expect(await files[0].read()).toEqual(KICK);
    expect(await files[1].read()).toEqual(SNARE);
  });

  it('counts what unpacks, whatever the zip says', async () => {
    const [file] = await readZip(zip([['kick.wav', KICK]]));
    await expect(file.read(100)).rejects.toThrow('too big');
  });

  it('notices damage: a file, the list, or no zip at all', async () => {
    const [file] = await readZip(zip([['kick.wav', KICK, { crc: 1 }]]));
    await expect(file.read()).rejects.toThrow('damaged');
    const whole = zip([['kick.wav', KICK]]);
    await expect(readZip(whole.slice(0, whole.size - 30))).rejects.toThrow('cut short');
    await expect(readZip(whole.slice(20))).rejects.toThrow('damaged');
    await expect(readZip(new Blob(['hello']))).rejects.toThrow("isn't a zip");
  });

  it('says a zip with a password can\'t be read', async () => {
    await expect(filesInZip(zip([['kick.wav', KICK, { flags: 1 }]]))).rejects.toThrow('"Kit.zip" has a password');
  });
});

describe('A pack', () => {
  const load = async (files, name = 'Kit') => keepPack(name, await filesInZip(zip(files)));

  it('keeps the sounds, less the folder they all sit in, and counts the rest', async () => {
    const { pack, skipped, unreadable } = await load([
      ['Kit/Kicks/kick.wav', KICK], ['Kit/snare.aif', SNARE], ['Kit/readme.txt', KICK],
      ['__MACOSX/Kit/._kick.wav', KICK], ['Kit/.hidden.wav', KICK], ['Kit/bad.wav', KICK, { crc: 5 }],
    ]);
    expect(pack.sounds.map(s => s.path)).toEqual(['Kicks/kick.wav', 'snare.aif']);
    expect([skipped, unreadable]).toEqual([1, 1]);
    expect((await listPacks()).map(p => p.name)).toEqual(['Kit']);
  });

  it('reads a folder the same way', async () => {
    const files = filesInFolder([{ path: 'Kit/kick.wav', file: new File([KICK], 'kick.wav') }]);
    expect((await keepPack('Kit', files)).pack.sounds).toMatchObject([{ path: 'kick.wav', size: KICK.length }]);
    expect(soundsAmong(filesInFolder([{ path: 'kick.wav' }])).sounds[0].path).toBe('kick.wav');
  });

  it('two packs with the same sound keep it once, and removing one leaves it', async () => {
    const one = await load([['kick.wav', KICK], ['snare.wav', SNARE]], 'One');
    const two = await load([['other kick.wav', KICK]], 'Two');
    expect(kept.sounds.size).toBe(2);
    await removePack(one.pack.id);
    expect([...kept.sounds.keys()]).toEqual([two.pack.sounds[0].id]);
  });

  it('the same pack again isn\'t kept twice; another of the same name is numbered', async () => {
    const one = await load([['kick.wav', KICK]]);
    const again = await load([['kick.wav', KICK]]);
    expect([again.already, again.pack.id]).toEqual([true, one.pack.id]);
    expect((await load([['snare.wav', SNARE]])).pack.name).toBe('Kit 2');
    await renamePack(one.pack.id, ' Drums ');
    expect((await listPacks()).map(p => p.name)).toEqual(['Drums', 'Kit 2']);
  });

  it('one that doesn\'t fit is not kept at all, and what was there stays', async () => {
    kept = memory({ room: 2 });
    setPackStorage(kept);
    await load([['kick.wav', KICK]], 'One');
    await expect(load([['snare.wav', SNARE], ['third.wav', bytes('third')]], 'Two')).rejects.toThrow("doesn't fit");
    expect(kept.sounds.size).toBe(1);
    expect((await listPacks()).map(p => p.name)).toEqual(['One']);
  });

  it('says so when there is no sound in it', async () => {
    await expect(load([['readme.txt', KICK]])).rejects.toThrow('has no sounds in it');
  });

  it('gives a document the sounds it is missing', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData() { return { length: 4, numberOfChannels: 1, getChannelData: () => new Float32Array(4) }; }
    });
    try {
      const { pack } = await load([['a/kick.wav', KICK], ['snare.wav', SNARE]]);
      const text = kitLines([{ name: 'kick.wav', id: pack.sounds[0].id, seconds: 1 }, { name: 'gone.wav', id: '00000000', seconds: 1 }]).lines.join('\n');
      expect(missingSamples(text)).toHaveLength(2);
      expect(await supplyFromPacks(text)).toBe(1);
      expect(missingSamples(text)).toEqual(['gone.wav #00000000']);
      expect(findSample(`kick.wav #${pack.sounds[0].id}`)).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Finding a sound', () => {
  const sounds = ['Hats/hat 10.wav', 'Hats/hat 2.wav', 'kick.wav'].map(path => ({ path }));
  it('by folder in reading order, or by words in any order', () => {
    expect(byFolder(sounds).map(f => [f.folder, f.sounds.map(s => s.path)])).toEqual([
      ['', ['kick.wav']], ['Hats', ['Hats/hat 2.wav', 'Hats/hat 10.wav']],
    ]);
    expect(matching(sounds, '10 HAT').map(s => s.path)).toEqual(['Hats/hat 10.wav']);
  });
});

describe('A kit', () => {
  const sounds = Array.from({ length: 18 }, (_, i) => ({ name: 'Hit #1.wav', id: `0000000${i.toString(16)}`.slice(-8), seconds: 0.41 }));

  it('is a note for each sound from c2 up, sixteen at most, and parses clean', () => {
    const { lines, notes } = kitLines(sounds);
    expect([notes.length, notes[0], notes[1], notes.at(-1)]).toEqual([16, 'c2', 'c#2', 'd#3']);
    expect(lines.slice(0, 8)).toEqual(['note c2', '  sample hit_1', '    file Hit #1.wav #00000000', '    root c2', '    volume 70', '    attack 0', '    release 410', '']);
    const { result } = parse(lines.join('\n'));
    expect([result.errors, result.warnings]).toEqual([[], []]);
  });

  it('leaves alone the notes a document already has', () => {
    expect(kitNotes(2, n => n === 'c2')).toEqual(['c#2', 'd2']);
  });

  it('beside other sounds, each is an instrument, so nothing else plays on its note', () => {
    const { lines } = kitLines(sounds.slice(0, 2), { alone: false, chords: true, arps: true });
    const { store, result } = parse(`oscillator lead\n\nmaster\n  chord minor\n\narp\n  rate 1/8\n\n${lines.join('\n')}`);
    expect([result.errors, result.warnings]).toEqual([[], []]);
    const ctx = fakeContext();
    const engine = new AudioEngine(ctx, store);
    expect(engine.instrumentAt(36)).toBe('hit_1');
    expect(engine.chordNotes(36, null, null).notes).toHaveLength(1);
  });

  it('a loop plays a note with the instrument its section names, as the keyboard does', () => {
    const { store } = parse('oscillator lead\n\ninstrument kick\n  oscillator body\n\ninstrument other\n  oscillator tone\n\nnote c2\n  instrument kick\n');
    const ctx = fakeContext();
    const engine = new AudioEngine(ctx, store);
    const played = [];
    engine.voiceOn = (name, hz, { patch }) => { played.push([name, patch?.name ?? null]); return 'v'; };
    engine.voiceOff = () => {};
    const player = new LoopPlayer(engine);
    player._sound(new Set(), 36, 36, 0, 1, 1, null);
    player._sound(new Set(), 48, 48, 0, 1, 1, null);
    player._sound(new Set(), 36, 36, 0, 1, 1, engine.instrumentFor('other'), null, { named: true });
    expect(played).toEqual([['c2', 'kick'], ['c3', null], ['c2', 'other']]);
  });

  it('is seen when its sounds aren\'t here', () => {
    const text = 'note c2\n  sample kick\n    # mine\n    file kick.wav #3f9a2c1e\n  oscillator tone\n    file nothing\npad 1\n  sample\n    file snare.wav #81d2f0aa';
    expect(usesSamples(text)).toBe(true);
    expect(missingSamples(text)).toEqual(['kick.wav #3f9a2c1e', 'snare.wav #81d2f0aa']);
    addDecoded('3f9a2c1e', 'kick.wav', new Float32Array(10));
    expect(missingSamples(text)).toEqual(['snare.wav #81d2f0aa']);
  });

  it('a # by itself in a file\'s name doesn\'t start a comment', () => {
    expect(fileValue('Kick # 2.wav', '3f9a2c1e')).toBe('Kick 2.wav #3f9a2c1e');
  });
});
