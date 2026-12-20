/**
 * The synth engine's page side: one 'clarity-synth' node (dsp/worklet.js)
 * that plays every note the engine gives it, in place of a graph of
 * browser nodes per note.
 *
 * A sound (a play, the bass part, a named instrument, a key section) is a
 * patch in one of the synth's slots. The host keeps which slot holds which
 * sound, sends a slot's patch again when the document changes (held notes
 * glide to it), batches commands into one message per task, and reaps a
 * note when the synth reports it has ended.
 *
 * Where the commands go is the transport's business. The default is the
 * page's own 'clarity-synth' worklet node; the iPhone app passes one that
 * hands them to the same Rust synth running natively (core/bridge.js
 * there, dsp/src/native.rs here), which keeps its own sample clock.
 */
import { encodePatch, encodeOverrides, SYNTH_MAX_PATCHES } from './dsp/patch-format.js';
import { buildPatch } from './synth-patch.js';
import { SynthVoice } from './synth-voice.js';

/** Whether two encoded patches are the same */
function samePatch(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * The page's own synth: a 'clarity-synth' worklet node into `destination`.
 * A transport has post(commands), onmessage (set by the host, given what
 * the synth sends back: { ended } or { refused }), dispose(), and may have
 * frameOf(when) when the synth's clock isn't the context's.
 */
export function workletTransport(ctx, destination) {
  const node = new AudioWorkletNode(ctx, 'clarity-synth', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
  });
  node.connect(destination);
  const transport = {
    kind: 'worklet',
    node,
    onmessage: null,
    post(commands) { node.port.postMessage(commands); },
    dispose() {
      try { node.disconnect(); } catch (e) { /* already */ }
    },
  };
  node.port.onmessage = (e) => transport.onmessage?.(e.data);
  return transport;
}

export class SynthHost {
  constructor(ctx, destination, transport = null) {
    this.ctx = ctx;
    this.transport = transport || workletTransport(ctx, destination);
    this.node = this.transport.node || null;
    this.transport.onmessage = (data) => this._receive(data);
    this._master = null;
    this.slots = new Map(); // sound key -> { slot, note, sent, live }
    this.free = Array.from({ length: SYNTH_MAX_PATCHES }, (_, i) => i);
    this.notes = new Map(); // synth note id -> SynthVoice
    this._queue = [];
    this._flushQueued = false;
    this._nextId = 1;
  }

  /** The synth's sample frame for a context time */
  frameOf(when) {
    if (this.transport.frameOf) return this.transport.frameOf(when);
    return Math.max(0, Math.round(when * this.ctx.sampleRate));
  }

  /** Whether the synth plays outside the page (the iPhone app's native engine) */
  get native() {
    return this.transport.kind === 'native';
  }

  send(command) {
    this._queue.push(command);
    if (this._flushQueued) return;
    this._flushQueued = true;
    queueMicrotask(() => this.flush());
  }

  /** Post what's queued, as one message */
  flush() {
    this._flushQueued = false;
    if (!this._queue.length) return;
    const commands = this._queue;
    this._queue = [];
    this.transport.post(commands);
  }

  /**
   * Which sound a note plays, as a key: a named instrument, else its key
   * section, else its note section when that holds components of its own;
   * then its part and play
   */
  keyOf(note) {
    const { store, instrumentScope, keyScope, noteScope, part, playGroup } = note;
    let scope = instrumentScope || keyScope || '';
    if (!scope && noteScope) {
      const own = (s) => Object.keys(store.getTriggerScopedComponents?.(s) || {}).length > 0;
      if (own(noteScope) || own(noteScope.replace(/-?\d+$/, ''))) scope = noteScope;
    }
    return `${scope}|${part}|${playGroup}`;
  }

  /**
   * A synth note for `note` (what buildPatch reads, plus the voice's own
   * options), or null when the synth can't play it and voice.js should
   */
  makeVoice(note, opts) {
    const built = buildPatch(note);
    if (!built) return null;
    const key = this.keyOf(note);
    let entry = this.slots.get(key);
    if (!entry) {
      if (!this.free.length) this._freeIdleSlot();
      if (!this.free.length) return null;
      entry = { slot: this.free.shift(), note, sent: null, live: 0 };
      this.slots.set(key, entry);
    }
    entry.note = note;
    this._sendPatch(entry, encodePatch(built.patch));
    entry.live++;
    const voice = new SynthVoice(this, {
      ...opts,
      synthId: this._nextId++,
      slotKey: key,
      slot: entry.slot,
      overrides: encodeOverrides(built.overrides),
      releases: built.overrides.map(o => o.release),
    });
    this.notes.set(voice.synthId, voice);
    return voice;
  }

  _sendPatch(entry, data) {
    if (samePatch(entry.sent, data)) return;
    entry.sent = data;
    this.send(['patch', entry.slot, data]);
  }

  /** Give back the slot of a sound no note is using */
  _freeIdleSlot() {
    for (const [key, entry] of this.slots) {
      if (entry.live > 0) continue;
      this.slots.delete(key);
      this.free.push(entry.slot);
      return;
    }
  }

  /** A note is done: the synth said so, or it never started */
  reap(voice) {
    if (!this.notes.has(voice.synthId)) return;
    this.notes.delete(voice.synthId);
    const entry = this.slots.get(voice.slotKey);
    if (entry && entry.slot === voice.slot) entry.live = Math.max(0, entry.live - 1);
    voice._ended();
  }

  _receive(data) {
    if (data?.ended) {
      for (const id of data.ended) {
        const voice = this.notes.get(id);
        if (voice) this.reap(voice);
      }
    }
    if (data?.refused !== undefined) {
      // A patch the synth wouldn't take: build it again next note
      for (const entry of this.slots.values()) if (entry.slot === data.refused) entry.sent = null;
    }
  }

  /**
   * The document changed: every sound with notes sounding is read again
   * and, if it changed, sent; held notes glide to it
   */
  refresh(store) {
    for (const entry of this.slots.values()) {
      if (entry.live === 0) continue;
      const note = entry.note;
      // An instrument's notes keep the store they were made from while the
      // document no longer defines it (as voice.js does)
      const keep = note.instrumentScope && !store.components?.triggers?.[note.instrumentScope];
      if (!keep) note.store = store;
      const built = buildPatch(note);
      if (built) this._sendPatch(entry, encodePatch(built.patch));
    }
  }

  /** The bend wheel, -1..1 */
  setBend(position) {
    this.send(['bend', position]);
  }

  /** Channel aftertouch, 0..1 */
  setPressure(value) {
    this.send(['pressure', value]);
  }

  /** One note's own aftertouch, 0..1 */
  setNotePressure(voice, value) {
    this.send(['notePressure', voice.synthId, value]);
  }

  /**
   * The master chain's settings, for a synth that plays outside the page
   * and so past the page's master chain (native-master.js); sent when
   * they change
   */
  setMaster(settings) {
    const key = JSON.stringify(settings);
    if (key === this._master) return;
    this._master = key;
    this.send(['master', settings]);
  }

  dispose() {
    this.send(['dispose']);
    this.flush();
    this.transport.dispose();
  }
}
