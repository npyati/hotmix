/**
 * AudioEngine — time-addressable voice engine.
 *
 * All public methods take absolute AudioContext timestamps via `when`
 * (0 = now), so a future transport/scheduler drives the identical API
 * that live keyboard/MIDI input uses today.
 *
 * Chord expansion lives HERE: noteOn snapshots the chord (and key-scope
 * state) at call time and returns a NoteHandle capturing every voice, so
 * note-off never recomputes anything — editing the chord while holding a
 * note can no longer strand voices.
 *
 * Node topology:
 *   voices -> busIn -> head -> [compressor?] -> [filters, in order] -> [effects, in order] -> [tremolo?]
 *          -> [limiter?] -> chainOut -> masterGain -> destination
 *   routed voices -> mix and send inputs -> mixes, sends, feedback (routing.js) -> head
 * busIn and masterGain are permanent (voices connect to busIn; the
 * visualizer taps masterGain). When the chain's structure changes (a
 * processor added, removed, retyped or rewired), a new chain is built
 * beside the old one and they crossfade; the old one is then torn down.
 */
import { CHORD_DEFINITIONS } from '../dsl/chords.js';
import { InstanceStore } from '../dsl/instance-store.js';
import { instrumentOutput } from '../dsl/output.js';
import { Voice, playGroupOf } from './voice.js';
import { setDelayLimit } from './delay-limit.js';
import { onEngineChange, noteEngine } from './dsp/next.js';
import { SynthHost } from './synth-host.js';
import { createProcessor, createModulatorFor, createLimiter, limiterSignature, processorSignature, roleOf } from './component-factory.js';
import { nativeMasterSettings } from './native-master.js';
import { modulationRefs, amountOf, amountKey, controlValue } from './modulation.js';
import { resolveAttr, resolveNumeric, reachOrder, reachScope, isFirst } from './resolve.js';
import { smoothSet } from './param.js';
import { cancelAndHold } from './envelopes.js';
import { ComponentRole, TRIGGER_SCHEMAS, MOTION_SOURCES, controlRange } from '../dsl/schemas.js';
import { buildRouting, routingSignature, routesVoice, synthRoute, routeKey } from './routing.js';
import { oscillatorsFor } from './synth-patch.js';
import { synthGroups, SplitVoice } from './synth-split.js';
import { sharedChain } from './osc-effects.js';
import { resolveChord, voiceChord, orderNotes, noteNameToMidi, combineChords, walkStep, addTones } from './voicing.js';
import { lockedStore } from './locks.js';
import { chordOfNote, currentKey, isNumeral } from '../dsl/scales.js';

const NOTE_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];

const CHAIN_FADE = 0.03;     // crossfade between old and new master chains
const CHAIN_PREROLL = 0.012; // new chain runs silently this long before fading in
const MIN_STEP = 0.03;       // arp / bass rhythm floor, seconds per step
const TAIL_PRESSURE = 0.75;  // share of the voice cap where arp tails shorten
const MONO_HANDOFF = 0.02;   // one note at a time: the last note's release, cut short
const LATE_START = 0.04;     // a synced part pressed this soon after a step plays at once
const WALK_STEP = 0.25;      // a walking bass with no rhythm walks in quarter notes
const MIN_STRUM_TONE = 0.03; // a tapped strum's tones sound at least this long
const MAX_ROUTE_SYNTHS = 12; // synths for routed and split notes, past which they play on browser nodes

export function midiToNoteName(midiNote) {
  const octave = Math.floor(midiNote / 12) - 1;
  return `${NOTE_NAMES[midiNote % 12]}${octave}`;
}

export function midiToFrequency(midiNote) {
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}

export class AudioEngine {
  constructor(audioContext, store, { maxVoices = 64 } = {}) {
    this.audioContext = audioContext;
    this.store = store;
    this.maxVoices = maxVoices;
    this._noteHosts = new Map(); // engine name -> its synth host (./synth-host.js)

    // Permanent output stage — the visualizer connects to masterGain once
    this.masterGain = audioContext.createGain();
    this.masterGain.gain.value = 0.8;
    this.masterGain.connect(audioContext.destination);

    // Recording tap (realtime contexts only; offline contexts lack it)
    this.recordDestination = null;
    if (typeof audioContext.createMediaStreamDestination === 'function') {
      this.recordDestination = audioContext.createMediaStreamDestination();
      this.masterGain.connect(this.recordDestination);
    }

    // Permanent bus input; the chain behind it is rebuilt on structure change
    this.busIn = audioContext.createGain();
    // Permanent inputs of the mixes and sends (`mix:drums`, `send:echo`),
    // which routed voices connect to; the graph behind them is the chain's
    this._routeIns = new Map();
    this._chain = null; // { out, processors: [{ name, processor }], modulators, signature }

    this.voices = new Map();   // voiceId -> Voice
    this.handles = new Map();  // handleId -> NoteHandle
    this._voiceSeq = 0;
    this._handleSeq = 0;
    this.transport = null;
    // The shared beat: arpeggio and bass steps sit on a grid of the tempo
    // counted from here (a loop that starts moves it to its own downbeat)
    this.beatOrigin = 0;
    // MIDI out (src/midi-out.js), set by the app once MIDI is connected:
    // an instrument or track with `output midi` plays hardware through it
    this.midiOut = null;

    // Chord name -> semitones (0 = root)
    this.chordTable = {};
    for (const chord of CHORD_DEFINITIONS) {
      this.chordTable[chord.name] = chord.semitones;
    }
    this._lastChord = null; // voiced MIDI notes of the last chord, for voice leading

    // Pitch bend: one constant source (in cents) feeds every oscillator's
    // detune, so a bend moves held voices and new ones alike
    this.bendSource = null;
    // The wheel's position itself (-1..1), for `modulation bend`
    this.bendPosition = null;
    this._bend = 0;
    if (typeof audioContext.createConstantSource === 'function') {
      this.bendSource = audioContext.createConstantSource();
      this.bendSource.offset.value = 0;
      this.bendSource.start();
      this.bendPosition = audioContext.createConstantSource();
      this.bendPosition.offset.value = 0;
      this.bendPosition.start();
    }

    // Aftertouch (`modulation pressure`): the channel's pressure, 0..1,
    // feeds every note; a key's own (poly) pressure feeds its notes only
    this.pressureNode = null;
    this._pressure = 0;
    // Knobs and pads read directly (`modulation cc74`): name -> { value, node }
    this._controls = new Map();
    if (typeof audioContext.createConstantSource === 'function') {
      this.pressureNode = audioContext.createConstantSource();
      this.pressureNode.offset.value = 0;
      this.pressureNode.start();
    }

    this._rebuildBus();
  }

  /**
   * Aftertouch from a controller, 0..1: channel pressure (no note) moves
   * every note, poly pressure (a MIDI note number) the notes of that key
   */
  setPressure(amount, midiNote = null) {
    const value = Math.max(0, Math.min(1, Number(amount) || 0));
    const t = this.audioContext.currentTime;
    const glideTo = (param) => {
      param.cancelScheduledValues(t);
      param.setTargetAtTime(value, t, 0.01);
    };
    if (midiNote === null || midiNote === undefined) {
      this._pressure = value;
      if (this.pressureNode) glideTo(this.pressureNode.offset);
      for (const host of this._noteHosts.values()) host.setPressure(value);
      return;
    }
    for (const handle of this.handles.values()) {
      if (handle.midi !== midiNote) continue;
      handle.pressure = value;
      if (handle.pressureNode) glideTo(handle.pressureNode.offset);
      for (const { voiceId } of handle.voices) {
        const voice = this.voices.get(voiceId);
        if (voice?.synthId) voice.host.setNotePressure(voice, value);
      }
    }
  }

  /**
   * A controller's knob or pad as a modulation source (`modulation cc74`,
   * `modulation pad3`), 0..1, or a phone's `tilt` and `lean`, -1..1.
   * Every note reads the same one, live. The motion sensor's steps are
   * glided over (the synth does its own: dsp/src/synth/mod.rs).
   */
  setControl(name, amount) {
    const value = controlRange(name, amount);
    let control = this._controls.get(name);
    if (!control) this._controls.set(name, control = { value, node: null });
    control.value = value;
    if (control.node) {
      const t = this.audioContext.currentTime;
      control.node.offset.cancelScheduledValues(t);
      control.node.offset.setTargetAtTime(value, t, MOTION_SOURCES.includes(name) ? 0.03 : 0.01);
    }
    for (const host of this._noteHosts.values()) host.setControl?.(name, value);
  }

  /** A control's value now (0 until it has moved) */
  controlValue(name) {
    return this._controls.get(name)?.value ?? 0;
  }

  /** A control's node, made when a modulation first needs it */
  _controlNode(name) {
    let control = this._controls.get(name);
    if (!control) this._controls.set(name, control = { value: 0, node: null });
    if (!control.node && typeof this.audioContext.createConstantSource === 'function') {
      control.node = this.audioContext.createConstantSource();
      control.node.offset.value = control.value;
      control.node.start();
    }
    return control.node;
  }

  /** A key's own aftertouch, made when a `pressure` modulation first needs it */
  _polyPressureNode(handle) {
    if (!handle.pressureNode && typeof this.audioContext.createConstantSource === 'function') {
      handle.pressureNode = this.audioContext.createConstantSource();
      handle.pressureNode.offset.value = handle.pressure || 0;
      handle.pressureNode.start();
    }
    return handle.pressureNode;
  }

  /** Master `velocity`: how the force of playing maps to velocity */
  _curveVelocity(velocity) {
    const v = Math.max(0, Math.min(1, (Number(velocity) || 0) / 127));
    switch (this._masterSetting('velocity')) {
      case 'soft': return 127 * Math.sqrt(v);
      case 'hard': return 127 * v * v;
      case 'full': return 127;
      default: return 127 * v;
    }
  }

  /**
   * Pitch bend from a controller: amount -1..1, scaled by master `bend`
   * (semitones). A short ramp keeps a fast strip from zippering.
   */
  setBend(amount) {
    const position = Math.max(-1, Math.min(1, Number(amount) || 0));
    this._bend = position;
    for (const host of this._noteHosts.values()) host.setBend(position);
    if (!this.bendSource) return;
    const semitones = this._num('master', 'bend', 2);
    const cents = position * semitones * 100;
    const t = this.audioContext.currentTime;
    this.bendSource.offset.cancelScheduledValues(t);
    this.bendSource.offset.setTargetAtTime(cents, t, 0.005);
    if (this.bendPosition) {
      this.bendPosition.offset.cancelScheduledValues(t);
      this.bendPosition.offset.setTargetAtTime(position, t, 0.005);
    }
  }

  /** What a modulator on the master chain can use: the wheel, no note */
  _masterEnv() {
    return {
      bendNode: this.bendPosition,
      bend: () => this._bend,
      pressureNodes: () => (this.pressureNode ? [this.pressureNode] : []),
      controlNode: (name) => this._controlNode(name),
      control: (name) => this.controlValue(name),
      // An envelope on master waits for a note when none is held
      idle: (t) => !this._heldAt(t),
    };
  }

  /** Whether any note is held (started, not yet released) at time t */
  _heldAt(t, except = null) {
    for (const voice of this.voices.values()) {
      if (voice === except || voice._hardStopped) continue;
      if (voice.startTime <= t + 1e-9 && voice.releaseAt > t) return true;
    }
    return false;
  }

  /**
   * Envelopes on the master chain (a filter sweep, a swell on master
   * volume) follow the playing: they start again when a note begins after
   * silence, and release when the last held note does. Legato playing
   * (a new note while another is held) doesn't restart them.
   */
  _masterGate(on, t) {
    if (!this._chain) return;
    const each = (fn) => {
      for (const { processor } of this._chain.processors) fn(processor);
      for (const modulator of this._chain.modulators) fn(modulator);
      for (const { processor } of this._chain.routing?.processors ?? []) fn(processor);
      for (const modulator of this._chain.routing?.modulators ?? []) fn(modulator);
    };
    if (on) each(m => m.retrigger?.(t));
    else each(m => m.release?.(t));
  }

  /** After a release booked at t: master lets go if nothing is held then */
  _masterReleased(t) {
    if (this._heldAt(t)) return;
    this._masterGate(false, t);
    // A note already booked to start later still restarts it
    let next = Infinity;
    for (const voice of this.voices.values()) {
      if (!voice._hardStopped && voice.startTime > t && voice.startTime < next) next = voice.startTime;
    }
    if (Number.isFinite(next)) this._masterGate(true, next);
  }

  setTransport(transport) {
    this.transport = transport;
  }

  _time(when) {
    return when && when > 0 ? when : this.audioContext.currentTime;
  }

  // --------------------------------------------------------------------
  // Snapshot application (master chain + live param refresh)
  // --------------------------------------------------------------------

  _masterRefs() {
    // A reference written before its component is declared stays a plain
    // name in the store; it means the same thing
    const one = (value) => {
      if (value && value.type === 'component_ref') return value.value;
      return typeof value === 'string' && this.store.getComponent(value) ? value : null;
    };
    // A pad's `turns echo on` keeps echo out of the chain until it is held
    const bypassed = this.store.bypassed?.() ?? new Set();
    const live = (name) => (name && !bypassed.has(name) ? name : null);
    const ref = (attr) => live(one(this.store.getTriggerAttribute('master', attr)));
    // Filters and effects: one name, or several in the order they are heard
    const list = (attr) => {
      const value = this.store.getTriggerAttribute('master', attr);
      return (Array.isArray(value) ? value : [value]).map(one).map(live).filter(Boolean);
    };
    return {
      filters: list('filter'),
      compressor: ref('compressor'),
      effects: list('effect'),
    };
  }

  _masterSetting(attr) {
    const value = this.store.getTriggerAttribute('master', attr);
    return value ?? TRIGGER_SCHEMAS.master.attributes[attr]?.default;
  }

  /** Modulations of master `volume` (a tremolo on the whole output) */
  _masterVolumeModulations() {
    const raw = this.store.getTriggerAttributeWithModulation('master', 'volume');
    return modulationRefs(this.store, raw).filter(ref => ref.componentType);
  }

  /** What the master chain is made of; a change means building it again */
  _chainSignature() {
    const refs = this._masterRefs();
    const parts = [];
    for (const name of [refs.compressor, ...refs.filters, ...refs.effects]) {
      const component = name && this.store.getComponent(name);
      if (component && roleOf(component.type) === ComponentRole.PROCESSOR) parts.push(processorSignature(component, this.store, this.audioContext));
    }
    for (const mod of this._masterVolumeModulations()) parts.push(`volume<${mod.value}*${amountKey(mod)}`);
    if (this._masterSetting('limiter') === 'on') parts.push(limiterSignature(this.audioContext));
    // Mixes, sends and feedback (nothing written: nothing added)
    const routing = routingSignature(this.store, this.audioContext);
    if (routing) parts.push(`routing{${routing}}`);
    return parts.join(' > ');
  }

  /** The permanent input routed voices reach a mix or send through */
  _routeInput(key) {
    let node = this._routeIns.get(key);
    if (!node) {
      node = this.audioContext.createGain();
      this._routeIns.set(key, node);
    }
    return node;
  }

  _rebuildBus() {
    const ctx = this.audioContext;
    const t = ctx.currentTime;
    const refs = this._masterRefs();
    setDelayLimit(this.busIn, this.store);
    const chain = { processors: [], modulators: [], signature: this._chainSignature() };

    // busIn -> head -> [compressor] -> [filters…] -> [effects…] -> [tremolo] -> [limiter] -> out
    // (mixes and sends play into head too, so master finishes every sound)
    chain.head = ctx.createGain();
    this.busIn.connect(chain.head);
    chain.routing = buildRouting(ctx, this.store, {
      head: chain.head, input: (key) => this._routeInput(key), env: this._masterEnv(), when: t,
    });
    let tail = chain.head;
    const append = (name, processor) => {
      tail.connect(processor.input);
      tail = processor.output;
      chain.processors.push({ name, processor });
    };
    for (const name of [refs.compressor, ...refs.filters, ...refs.effects]) {
      if (!name) continue;
      const component = this.store.getComponent(name);
      if (!component || roleOf(component.type) !== ComponentRole.PROCESSOR) continue;
      const processor = createProcessor(ctx, this.store, component, null, { when: t, env: this._masterEnv() });
      if (processor) append(name, processor);
    }

    const mods = this._masterVolumeModulations();
    if (mods.length) {
      const tremolo = ctx.createGain();
      tremolo.gain.value = 1;
      for (const mod of mods) {
        const modulator = createModulatorFor(ctx, this.store, mod.value, null, this._masterEnv());
        if (!modulator) continue;
        modulator.connect(tremolo.gain, 'percentage', 1, t, () => amountOf(this.store, mod, null));
        chain.modulators.push(modulator);
      }
      tail.connect(tremolo);
      tail = tremolo;
      chain.tremolo = tremolo;
    }

    // Master modulation can raise a peak above full scale: limit after it
    if (this._masterSetting('limiter') === 'on') append(null, createLimiter(ctx));

    // Crossfade: the new chain fades in as the old one fades out
    chain.out = ctx.createGain();
    tail.connect(chain.out);
    chain.out.connect(this.masterGain);
    const old = this._chain;
    if (old) {
      // A short pre-roll lets a processor with lookahead (the limiter) fill
      // before it is heard, so its first output isn't a step
      const from = t + CHAIN_PREROLL;
      chain.out.gain.setValueAtTime(0, t);
      chain.out.gain.setValueAtTime(0, from);
      chain.out.gain.linearRampToValueAtTime(1, from + CHAIN_FADE);
      // (hold wherever the old chain's own fade-in has got to, if it's mid-way)
      cancelAndHold(old.out.gain, from);
      old.out.gain.linearRampToValueAtTime(0, from + CHAIN_FADE);
      const teardown = () => this._disposeChain(old);
      if (typeof setTimeout === 'function') setTimeout(teardown, (CHAIN_PREROLL + CHAIN_FADE) * 1000 + 50);
      else teardown();
    }
    this._chain = chain;
  }

  _disposeChain(chain) {
    try { this.busIn.disconnect(chain.head); } catch (e) { /* fine */ }
    chain.routing?.dispose();
    try { chain.head.disconnect(); } catch (e) { /* fine */ }
    for (const { processor } of chain.processors) processor.dispose();
    for (const modulator of chain.modulators) modulator.dispose();
    for (const node of [chain.tremolo, chain.out]) {
      if (!node) continue;
      try { node.disconnect(); } catch (e) { /* fine */ }
    }
  }

  /** The master chain's processors, in order (for inspection and tests) */
  get busProcessors() {
    return this._chain ? this._chain.processors : [];
  }

  /**
   * Apply the (already-parsed) instance store to the running graph.
   * `at` is reserved for quantized application via a transport.
   * Returns whether the bus structure was rebuilt.
   */
  applySnapshot({ at = 0 } = {}) {
    const structureChanged = this._chainSignature() !== this._chain?.signature;

    if (structureChanged) {
      this._rebuildBus();
    } else {
      // Values-only: every bound processor follows the document live
      for (const { processor } of this._chain.processors) processor.refresh();
      for (const modulator of this._chain.modulators) if (modulator.refresh) modulator.refresh();
      this._chain.routing?.refresh();
    }

    // Held notes follow the document too: a knob, a strip or a typed
    // number moves vibrato depth, oscillator levels, note filters...
    for (const voice of this.voices.values()) voice.refresh(this.store);
    for (const host of this._noteHosts.values()) host.refresh(this.store);

    const volume = resolveNumeric(this.store, this.store.getTriggerAttribute('master', 'volume'), null,
      TRIGGER_SCHEMAS.master.attributes.volume.default);
    smoothSet(this.audioContext, this.masterGain.gain, Math.max(0, Math.min(1, volume / 100)));
    this._sendNativeMaster(volume);

    return structureChanged;
  }

  // --------------------------------------------------------------------
  // Notes and voices
  // --------------------------------------------------------------------

  // Held chord keys > note-specific chord ('c4', then 'c') > master chord.
  // `chordScopes`: every held chord key and pad, in the order pressed;
  // two or more combine into one chord. Without it, `keyScope` alone.
  /**
   * With `chords on`, the chord of the key on a note ('none' outside the
   * key); null when the document has no `chords on` or no key.
   */
  _keyChord(noteName, held) {
    const get = (scope, attr) => this.store.getTriggerAttribute(scope, attr);
    if (get('master', 'chords') !== 'on') return null;
    const key = currentKey(get, [...held, `note_${noteName.replace(/-?\d+$/, '')}`, `note_${noteName}`]);
    return key && (chordOfNote(key, noteNameToMidi(noteName)) ?? 'none');
  }

  _chordSpec(noteName, keyScope, chordScopes = null) {
    const get = (scope) => this.store.getTriggerAttribute(scope, 'chord');
    const set = (chord) => chord && chord !== 'none' && !isNumeral(chord); // (a pad with `chord IV` plays its own)
    const held = (chordScopes ?? (keyScope ? [keyScope] : [])).map(get).filter(set);
    if (held.length > 1) {
      const lists = held.map(spec => resolveChord(spec, this.chordTable)).filter(Boolean).map(c => c.intervals);
      const combined = combineChords(lists).join(' ');
      const named = Object.keys(this.chordTable)
        .find(name => [...this.chordTable[name]].sort((a, b) => a - b).join(' ') === combined);
      return named || combined;
    }
    // A note section that says `first` wins over a held key (unless that
    // key says first too)
    const noteScopes = [`note_${noteName}`, `note_${noteName.replace(/-?\d+$/, '')}`];
    const heldScopes = chordScopes ?? (keyScope ? [keyScope] : []);
    if (!heldScopes.some(s => isFirst(this.store, s))) {
      const first = noteScopes.find(s => isFirst(this.store, s) && set(get(s)));
      if (first) return get(first);
    }
    return held[0]
      || get(noteScopes[0])
      || get(noteScopes[1])
      || this._keyChord(noteName, heldScopes)
      || get('master')
      || 'none';
  }

  _num(scope, attr, fallback, scopeKey = null) {
    return resolveNumeric(this.store, this.store.getTriggerAttribute(scope, attr), scopeKey, fallback);
  }

  /**
   * A section's number as a note (or step) starts: the written value moved
   * by its modulations. `raw` is the stored { value, modulation }.
   */
  _noteNumber(sectionType, attr, raw, fallback, scopeKey, info) {
    const base = resolveNumeric(this.store, raw, scopeKey, fallback);
    const schema = TRIGGER_SCHEMAS[sectionType]?.attributes?.[attr];
    return controlValue(this.store, raw, schema, scopeKey, base, info);
  }

  _rawAttr(scope, attr) {
    return this.store.components.triggers[scope]?.attributes?.[attr];
  }

  /** The moment a note-time value is read: the key press and now */
  _info(handleInfo, at) {
    return handleInfo ? { ...handleInfo, at, bend: this._bend, pressure: this._pressure } : null;
  }

  _barSeconds(info = null) {
    const tempo = Math.max(20, this._noteNumber('master', 'tempo', this._rawAttr('master', 'tempo'), 100, null, info));
    return 240 / tempo;
  }

  /**
   * How one play group plays a chord (playGroupOf): all at once, strummed
   * or as an arpeggio. A named section (`arp sparkle`) takes what it sets
   * and falls back to the main `arp` for the rest. A held key's or pad's
   * `arp` or `strum` overrides the main one only: oscillators that follow
   * a named one keep it. `play` sections, the older way to write these,
   * are read after them.
   */
  _playSettings(keyScope, group = '', info = null) {
    const triggers = this.store.components.triggers;
    const named = /^(arp|strum) (.+)$/.exec(group);
    const own = named && triggers[`${named[1]}_${named[2]}`] ? named : null;
    const old = group && !named && group !== 'off' ? `play_${group}` : 'play';
    const isSet = (raw) => raw && raw.value !== undefined && raw.value !== null;
    const read = (raw) => resolveAttr(this.store, raw, keyScope).value;
    const isOff = (scope) => read(this._rawAttr(scope, 'off')) === 'on';

    let mode;
    if (group === 'off') mode = 'chord';
    else if (own) mode = isOff(`${own[1]}_${own[2]}`) ? 'chord' : own[1];
    else if (!group && keyScope) mode = this.store.playModeOf(keyScope);
    // An old named play has a mode of its own, before the document's
    if (!mode && old !== 'play') mode = read(this._rawAttr(old, 'mode'));
    if (!mode) mode = ['arp', 'strum'].find(type => triggers[type] && !isOff(type));
    if (!mode) mode = read(this._rawAttr('play', 'mode')) || 'chord';

    // The whole stored attribute (value and modulation) in use, and the
    // section type it was written in
    const section = mode === 'strum' ? 'strum' : 'arp';
    const stored = (attr) => {
      const name = attr === 'strum' ? 'time' : attr;
      const places = [
        ...(own ? [[`${section}_${own[2]}`, section, name]] : []),
        ...(old !== 'play' ? [[old, 'play', attr]] : []),
        [section, section, name],
        ['play', 'play', attr],
      ];
      for (const [scope, type, word] of places) {
        const raw = this._rawAttr(scope, word);
        if (isSet(raw)) return { raw, type, word };
      }
      return { raw: undefined, type: 'play', word: attr };
    };
    const num = (attr, fallback) => {
      const { raw, type, word } = stored(attr);
      return this._noteNumber(type, word, raw, fallback, keyScope, info);
    };
    return {
      mode,
      strum: Math.max(0, num('strum', 30)) / 1000,
      direction: read(stored('direction').raw) || 'up',
      rate: Math.max(1 / 64, num('rate', 0.125)),
      octaves: Math.max(1, Math.min(6, Math.round(num('octaves', 1)))),
      gate: Math.max(0.05, Math.min(1, num('gate', 80) / 100)),
      sync: read(stored('sync').raw) !== 'off',
    };
  }

  /**
   * A named instrument (a loop track's sound) as a patch for voiceOn. The
   * parser replaces the store's maps on every edit; the patch keeps the
   * ones it was made from, so a phrase can finish on its instrument even
   * if one edit both reassigns the track and removes the definition.
   */
  instrumentFor(name, routing = null) {
    // A track that names none plays master's instrument, if it names one
    // that is there; else the oscillators at the left margin
    name ||= this._definedInstrument(this.store.getTriggerAttribute('master', 'instrument'));
    // A track's own into and send (CL-60) go with every note it plays
    const route = routing && (routing.into || routing.sends?.length)
      ? { into: routing.into ?? null, sends: routing.sends ?? [] } : null;
    if (!name) return route ? { name: null, scopeKey: null, store: this.store, routing: route } : null;
    const store = Object.assign(new InstanceStore(), this.store);
    return { name, scopeKey: `instrument_${name}`, store, routing: route };
  }

  _definedInstrument(name) {
    return typeof name === 'string' && this.store.components.triggers[`instrument_${name}`] ? name : null;
  }

  /** The instrument a note's own section names (note c4, then note c), or null */
  noteInstrument(noteName) {
    return this._definedInstrument(this.store.getTriggerAttribute(`note_${noteName}`, 'instrument'))
      || this._definedInstrument(this.store.getTriggerAttribute(`note_${noteName.replace(/-?\d+$/, '')}`, 'instrument'));
  }

  /**
   * The instrument a played note sounds (CL-60): a held key or pad that
   * names one (the last pressed first), then the note's own section (note
   * c4, then note c), then an instrument on the MIDI channel it came in on,
   * then one whose range holds the note, then master's. null: the loose
   * oscillators, the unnamed instrument.
   */
  instrumentAt(midiNote, { keyScope = null, chordScopes = null, channel = null } = {}) {
    const chosen = (scope) => scope && this._definedInstrument(this.store.getTriggerAttribute(scope, 'instrument'));
    const held = [keyScope, ...[...(chordScopes ?? [])].reverse()].filter(Boolean);
    for (const scope of held) if (chosen(scope)) return chosen(scope);
    const own = this.noteInstrument(midiToNoteName(midiNote));
    if (own) return own;
    const instruments = this.store.getTriggersByType('instrument');
    if (channel) {
      for (const key of instruments) {
        const own = resolveNumeric(this.store, this.store.getTriggerAttribute(key, 'channel'), key, null);
        if (own === channel) return key.slice('instrument_'.length);
      }
    }
    for (const key of instruments) {
      const range = this.store.getTriggerAttribute(key, 'range');
      const [low, high] = typeof range === 'string' ? range.split(/\s+/).map(noteNameToMidi) : [];
      if (low == null || high == null) continue;
      if (midiNote >= Math.min(low, high) && midiNote <= Math.max(low, high)) return key.slice('instrument_'.length);
    }
    return this._definedInstrument(this.store.getTriggerAttribute('master', 'instrument'));
  }

  /** The play groups the chord oscillators fall into ('' = main play) */
  _playGroups(noteName, keyScope, patch = null, store = patch?.store ?? this.store) {
    const noteScope = `note_${noteName}`;
    const { components } = this._componentsForNote(noteScope, keyScope, patch, store);
    const scope = patch?.scopeKey ?? reachScope(store, keyScope, noteScope);
    const groups = new Set();
    for (const osc of Object.values(components.oscillators || {})) {
      const plays = resolveAttr(store, osc.attributes.part, scope).value || 'both';
      if (plays === 'bass') continue;
      groups.add(playGroupOf(store, osc, scope));
    }
    if (!patch?.name && groups.size === 0) groups.add('');
    return [...groups];
  }

  _bassSettings(info = null) {
    const num = (attr, fallback) => this._noteNumber('bass', attr, this._rawAttr('bass', attr), fallback, null, info);
    return {
      mode: this.store.getTriggerAttribute('bass', 'mode') || 'off',
      octave: Math.round(num('octave', -1)),
      rhythm: Math.max(0, num('rhythm', 0)),
      sync: this.store.getTriggerAttribute('bass', 'sync') !== 'off',
    };
  }

  /**
   * The notes a key press will sound, after chord lookup and voicing.
   * Pure with respect to audio; updates the voice-leading memory.
   */
  chordNotes(midiNote, keyScope = null, chordScopes = null, ownChord = null) {
    const noteName = midiToNoteName(midiNote);
    // A pad with `chord IV` brings its own chord
    const spec = ownChord || this._chordSpec(noteName, keyScope, chordScopes);
    const chord = resolveChord(spec, this.chordTable) || { intervals: [0], custom: false };
    const master = (attr) => this.store.getTriggerAttribute('master', attr);
    // A held pad or key can change the spacing, the centre and the tones
    // (voicing open, register c5, adds 7)
    const held = chordScopes ?? (keyScope ? [keyScope] : []);
    const heldSetting = (attr) => this.store.heldSetting?.(held, attr);
    const adds = held.flatMap(scope => String(this.store.getTriggerAttribute(scope, 'adds') || '').split(/\s+/).filter(Boolean));
    // The key's chords lead into each other, in the octave played
    const inKey = master('chords') === 'on' && !!this._keyChord(noteName, held);
    const intervals = adds.length ? addTones(chord.intervals, adds) : chord.intervals;
    const notes = voiceChord(midiNote, intervals, {
      voicing: heldSetting('voicing') || master('voicing') || 'close',
      register: noteNameToMidi(heldSetting('register') || master('register')),
      leading: (master('leading') ?? (inKey ? 'on' : 'off')) === 'on',
      near: inKey,
      previous: this._lastChord,
      custom: chord.custom,
    });
    if (notes.length > 1) this._lastChord = notes;

    const pitchClass = noteName.replace(/-?\d+$/, '');
    let label = (spec === 'none' || !spec) ? noteName
      : chord.custom ? `${noteName} (${spec})`
      : `${pitchClass} ${spec}`;
    if (adds.length) label += ` add ${adds.join(' ')}`;
    return { notes, label };
  }

  _componentsForNote(noteScope, keyScope, patch = null, store = patch?.store ?? this.store) {
    // A named instrument owns its whole voice: its oscillators and
    // processors only. Both feed the master bus.
    if (patch?.name) {
      const scoped = store.getTriggerScopedComponents(patch.scopeKey);
      const components = {};
      const scopedProcessors = [];
      for (const [type, instances] of Object.entries(scoped)) {
        components[type] = { ...instances };
        for (const component of Object.values(instances)) {
          if (roleOf(component.type) === ComponentRole.PROCESSOR) scopedProcessors.push(component);
        }
      }
      return { components, scopedProcessors };
    }

    let components = store.getAllComponentsInScope('global');
    const merge = (extra) => {
      const result = { ...components };
      for (const [type, instances] of Object.entries(extra)) {
        result[type] = { ...result[type], ...instances };
      }
      return result;
    };

    // Trigger-scoped components only (no global merge — global processors
    // are patched via master references, not per voice). `note c` (every
    // C) comes first, then `note c4`, which wins where both name one
    // The section that wins (reachOrder: a held key, then note c4, then
    // note c, unless one says `first`) is merged last
    const scopedSets = reachOrder(store, keyScope, noteScope).reverse()
      .map(scope => store.getTriggerScopedComponents(scope));
    for (const scoped of scopedSets) components = merge(scoped);

    const scopedProcessors = [];
    for (const scoped of scopedSets) {
      for (const instances of Object.values(scoped)) {
        for (const component of Object.values(instances)) {
          if (roleOf(component.type) === ComponentRole.PROCESSOR) {
            scopedProcessors.push(component);
          }
        }
      }
    }

    return { components, scopedProcessors };
  }

  _resumeIfNeeded() {
    if (this.audioContext.state === 'suspended') {
      this.audioContext.resume().catch(() => {});
    }
  }

  /**
   * Start a note: chord lookup, voicing, play mode (chord / strum / arp)
   * and the bass part. Returns a NoteHandle that owns every voice and
   * every scheduled event, so off() always silences everything.
   *
   * `chordScopes` are the held chord keys and pads, in the order pressed:
   * two or more make one chord (minor + dominant7 is minor7).
   *
   * `from` is the handle this note replaces when a chord key changes the
   * chord under a held note: tones both chords share, and a held bass,
   * keep sounding rather than starting again, and an arpeggio or bass line
   * carries on from its place instead of restarting.
   * @param {number} midiNote - MIDI note number of the root
   */
  noteOn(midiNote, { velocity = 127, keyScope = null, chordScopes = null, chord = null, instrument = null, channel = null, when = 0, from = null } = {}) {
    this._resumeIfNeeded();
    const t = this._time(when);
    // A held pad or key with `octave 1` moves what is played (the last
    // pressed that says one; its modulation is read as the note starts)
    const octaveScope = (chordScopes ?? (keyScope ? [keyScope] : [])).findLast(s => this._rawAttr(s, 'octave') !== undefined);
    if (octaveScope) {
      const info = { origin: t, at: t, velocity, midi: midiNote, seed: 0, bend: this._bend, pressure: this._pressure };
      const shift = Math.round(this._noteNumber(octaveScope.split('_')[0], 'octave', this._rawAttr(octaveScope, 'octave'), 0, octaveScope, info)) || 0;
      if (shift) midiNote = Math.max(0, Math.min(127, midiNote + 12 * shift));
    }
    const noteName = midiToNoteName(midiNote);
    // The keyboard can play a loop track's instrument; else the one the
    // document gives this note (a held key, the note, its channel or range)
    const patch = this.instrumentFor(instrument || this.instrumentAt(midiNote, { keyScope, chordScopes, channel }));
    const { notes, label } = this.chordNotes(midiNote, keyScope, chordScopes, chord);
    // `output midi` on the instrument: the chord goes to a MIDI device
    // too, or instead of the synth (src/dsl/output.js)
    const output = instrumentOutput(instrument, this.store);
    if (from && !this.handles.has(from.id)) from = null;
    // A re-voiced note keeps its press: velocity, seed and when it began
    velocity = from ? from.velocity : this._curveVelocity(velocity);

    // What note-time modulation reads: the key press, how hard, which key
    const handleInfo = from?.info ?? { origin: t, velocity, midi: midiNote, seed: Math.random() };

    const handle = {
      id: `h${this._handleSeq++}`,
      midi: midiNote,
      root: noteName,
      label,
      notes,
      keyScope,
      patch,
      velocity,
      info: handleInfo,
      voices: [],
      events: [],
      repeaters: {},
      start: t,
      stopped: false,
      pressure: 0,
      pressureNode: null,
      off: (opts = {}) => this.noteOff(handle, opts),
    };

    if (output?.midi) {
      this._releaseMIDI(from, t);
      handle.midiHeld = this.midiOut?.hold(output, notes, velocity, t) ?? null;
    }
    if (output && !output.synth) {
      // MIDI only: no voice of its own; a re-voiced note lets its old ones go
      if (from) {
        this.handles.delete(from.id);
        this._silence(from, t, Infinity, { cut: true });
      }
    } else if (this._masterSetting('voices') === 'mono') {
      handle.mono = true;
      if (from) this._monoReplace(from, handle, t);
      else this._monoOn(handle, t);
    } else if (from) {
      this._soundHandle(handle, t, null, from);
      // What was adopted now belongs to the new handle; the rest stops
      const kept = new Set(handle.voices.map(v => v.voiceId));
      from.voices = from.voices.filter(v => !kept.has(v.voiceId));
      this.handles.delete(from.id);
      // Its aftertouch carries on with it
      handle.pressureNode = from.pressureNode;
      from.pressureNode = null;
      this._silence(from, t, Infinity, { cut: true });
    } else {
      this._soundHandle(handle, t, this._glideFrom(midiNote, t, handleInfo));
    }
    this._lastPlayed = midiNote;
    this.handles.set(handle.id, handle);
    return handle;
  }

  /** Master `glide`, in seconds, as a note starts */
  _glideTime(info) {
    const raw = this._rawAttr('master', 'glide');
    return Math.max(0, this._noteNumber('master', 'glide', raw, 0, null, info)) / 1000;
  }

  /**
   * With `glide` set, a new note slides in from the last one played:
   * { from: frequency ratio, time } for its voices, or null
   */
  _glideFrom(midiNote, t, handleInfo) {
    if (this._lastPlayed === undefined || this._lastPlayed === midiNote) return null;
    const time = this._glideTime(this._info(handleInfo, t));
    if (!(time > 0)) return null;
    return { from: Math.pow(2, (this._lastPlayed - midiNote) / 12), time };
  }

  /** Start a handle's voices: its chord, in each play group, and the bass */
  _soundHandle(handle, t, glide = null, from = null) {
    const { midi: midiNote, root: noteName, notes, keyScope, patch, velocity, info: handleInfo } = handle;
    const rootPc = ((midiNote % 12) + 12) % 12;
    handle.stopped = false;
    handle.cut = false;

    // Held tones of the old chord that the new one sounds too
    const adoptable = from && from.patch?.name === patch?.name ? this._adoptable(from, keyScope) : new Map();

    // All chord voices use the played note's scope (note_c4 overrides apply).
    // `chordSize` is how many tones sound together, for master `balance`.
    const sound = (m, at, part = 'chord', playGroup = '', chordSize = 1) => {
      const key = `${part}|${playGroup}|${m}`;
      if (!handle.repeating && adoptable.has(key)) {
        const entry = adoptable.get(key);
        adoptable.delete(key);
        handle.voices.push(entry);
        return entry.voiceId;
      }
      const frequency = midiToFrequency(m);
      const voiceId = this.voiceOn(noteName, frequency, {
        velocity, keyScope, patch, when: at, part, playGroup, chordSize,
        isSynthetic: ((m % 12) + 12) % 12 !== rootPc,
        origin: from ? handleInfo.origin : t, seed: handleInfo.seed,
        glide: glide && at <= t + 1e-9 ? glide : null,
        handle,
      });
      handle.voices.push({ voiceId, frequency, m, part, key, isRoot: m === midiNote, repeating: handle.repeating });
      return voiceId;
    };

    // Each play group plays the same chord its own way: one oscillator can
    // hold it while another arpeggiates it
    for (const group of this._playGroups(noteName, keyScope, patch)) {
      this._playChord(handle, notes, t, (at) => this._playSettings(keyScope, group, this._info(handleInfo, at)),
        (m, at, size) => sound(m, at, 'chord', group, size), handleInfo, { group, from });
    }

    this._startBass(handle, midiNote, t, (m, at, part, size) => sound(m, at, part, '', size), handleInfo,
      { notes, from });
  }

  /**
   * The held, single tones of a handle that a new chord can take over,
   * keyed part|group|note. Only when the key scope sounds the same: a
   * chord key with its own pitch, level or oscillators starts afresh.
   */
  _adoptable(from, keyScope) {
    const adoptable = new Map();
    const sig = (scope) => {
      const get = (attr) => JSON.stringify((scope && this.store.getTriggerAttribute(scope, attr)) ?? null);
      if (!scope) return `${get('pitch')}|${get('volume')}`;
      const own = Object.values(this.store.getTriggerScopedComponents(scope) || {})
        .some(instances => Object.keys(instances).length > 0);
      return own ? `own:${scope}` : `${get('pitch')}|${get('volume')}`;
    };
    if (sig(from.keyScope) !== sig(keyScope)) return adoptable;
    for (const entry of from.voices) {
      if (entry.repeating || !entry.key) continue;
      const voice = this.voices.get(entry.voiceId);
      if (!voice || voice.released) continue;
      if (!adoptable.has(entry.key)) adoptable.set(entry.key, entry);
    }
    return adoptable;
  }

  // --------------------------------------------------------------------
  // One note at a time (master `voices mono`)
  // --------------------------------------------------------------------
  // The newest key sounds. Played legato (a key down while another is
  // held), the sounding voices move to the new note without starting
  // again, gliding there over master `glide`; let go, and the line returns
  // to the key still held. An arpeggio, a bass rhythm or a note section
  // with its own components starts the note fresh instead.

  _monoOn(handle, t) {
    const stack = (this._monoStack || []).filter(h => this.handles.has(h.id));
    const current = this._monoSounding && this.handles.has(this._monoSounding.id) ? this._monoSounding : null;
    this._monoStack = [...stack, handle];
    this._monoMove(current, handle, t);
  }

  /** A chord change under a held mono note: the new handle takes its place */
  _monoReplace(from, handle, t) {
    this._monoStack = (this._monoStack || []).map(h => (h === from ? handle : h));
    this.handles.delete(from.id);
    if (this._monoSounding === from) this._monoMove(from, handle, t);
    else this._silence(from, t, Infinity, { cut: true });
  }

  _monoOff(handle, t) {
    this._monoStack = (this._monoStack || []).filter(h => h !== handle && this.handles.has(h.id));
    if (this._monoSounding !== handle) {
      // Not sounding: its voices already moved on
      this._silence(handle, t);
      return;
    }
    const back = this._monoStack.at(-1);
    if (back) {
      this._monoMove(handle, back, t);
    } else {
      this._silence(handle, t);
      this._monoSounding = null;
    }
  }

  /** Hand the line from one key to another: legato if it can, else afresh */
  _monoMove(from, to, t) {
    this._monoSounding = to;
    if (from && this._legato(from, to, t)) return;
    if (from) this._silence(from, t, MONO_HANDOFF);
    to.voices = [];
    to.events = [];
    const glide = from ? this._monoGlide(from, to, t) : this._glideFrom(to.midi, t, to.info);
    this._soundHandle(to, t, glide);
  }

  _monoGlide(from, to, t) {
    const time = this._glideTime(this._info(to.info, t));
    if (!(time > 0) || from.midi === to.midi) return null;
    return { from: Math.pow(2, (from.midi - to.midi) / 12), time };
  }

  /** Whether a note section gives this note components of its own */
  _hasNoteComponents(noteName) {
    const has = (scope) => Object.keys(this.store.getTriggerScopedComponents(scope)).length > 0;
    return has(`note_${noteName}`) || has(`note_${noteName.replace(/-?\d+$/, '')}`);
  }

  /** Move `from`'s voices to `to`'s notes without restarting them */
  _legato(from, to, t) {
    if (from.events.length || from.keyScope !== to.keyScope || from.patch?.name !== to.patch?.name) return false;
    if (from.notes.length !== to.notes.length) return false;
    if (this._hasNoteComponents(from.root) || this._hasNoteComponents(to.root)) return false;
    const info = this._info(to.info, t);
    for (const group of this._playGroups(to.root, to.keyScope, to.patch)) {
      if (this._playSettings(to.keyScope, group, info).mode === 'arp') return false;
    }
    const bass = this._bassSettings(info);
    if (bass.mode !== 'off' && (bass.rhythm > 0 || bass.mode === 'walk')) return false;
    const moves = [];
    for (const entry of from.voices) {
      const voice = this.voices.get(entry.voiceId);
      if (!voice || voice.released || voice.startTime > t) return false;
      const k = from.notes.indexOf(entry.m);
      const m = entry.part === 'bass' ? entry.m + (to.midi - from.midi) : to.notes[k];
      if (m === undefined || (entry.part !== 'bass' && k < 0)) return false;
      moves.push({ voice, entry, m });
    }
    if (!moves.length) return false;
    const time = this._glideTime(info);
    for (const { voice, entry, m } of moves) {
      const frequency = midiToFrequency(m);
      voice.glideTo(frequency, t, time);
      voice.noteName = to.root;
      to.voices.push({ ...entry, frequency, m, isRoot: m === to.midi });
    }
    from.voices = [];
    from.stopped = true;
    to.stopped = false;
    // Its aftertouch moves with it
    to.pressureNode = from.pressureNode;
    from.pressureNode = null;
    return true;
  }

  /**
   * When a repeating part's first step falls. Synced (the default), steps
   * sit on one grid of the tempo shared by every arpeggio, bass line and
   * loop, so the part starts on the next step; a press just after a step
   * (within LATE_START) plays at once. Free (`sync off`), it starts now.
   */
  _firstStep(t, step, sync) {
    if (!sync) return t;
    const origin = this.beatOrigin;
    const k = Math.ceil((t - origin) / step - 1e-9);
    const next = origin + k * step;
    const late = Math.min(LATE_START, step / 4);
    return next - t > step - late ? t : next;
  }

  /** The step after `at`: on the shared grid when synced */
  _nextStep(at, step, sync) {
    if (!sync) return at + step;
    const origin = this.beatOrigin;
    const next = origin + Math.round((at + step - origin) / step) * step;
    return next > at + step / 2 ? next : next + step;
  }

  /**
   * `playAt(at)` gives the play settings at a moment: an arpeggio reads
   * its rate, gate and octaves again at every step, so a modulation on
   * them (an lfo, velocity...) moves the pattern while it plays
   */
  _playChord(handle, notes, t, playAt, sound, handleInfo = null, { group = '', from = null } = {}) {
    const play = playAt(t);
    if (play.mode === 'arp' && this.transport && notes.length > 0) {
      const stepAt = (at, now = playAt(at)) =>
        Math.max(MIN_STEP, now.rate * this._barSeconds(this._info(handleInfo, at)));
      this._repeat(handle, `arp:${group}`, t, stepAt, play.sync, (i, at) => {
        const now = playAt(at);
        const sequence = orderNotes(notes, now.direction, now.octaves);
        const step = stepAt(at, now);
        const m = now.direction === 'random'
          ? sequence[Math.floor(Math.random() * sequence.length)]
          : sequence[i % sequence.length];
        const id = sound(m, at, 1);
        this.voiceOff(id, { when: at + step * now.gate, maxRelease: this._tailLimit(step) });
      }, from);
    } else if (play.mode === 'strum' && notes.length > 1) {
      const ordered = play.direction === 'random'
        ? [...notes].sort(() => Math.random() - 0.5)
        : orderNotes(notes, play.direction === 'down' ? 'down' : 'up', 1);
      ordered.forEach((m, i) => sound(m, t + i * play.strum, notes.length));
    } else {
      notes.forEach(m => sound(m, t, notes.length));
    }
  }

  _startBass(handle, midiNote, t, sound, handleInfo = null, { notes = [midiNote], from = null } = {}) {
    const bass = this._bassSettings(this._info(handleInfo, t));
    if (bass.mode === 'off') return;
    const root = midiNote + 12 * bass.octave;
    const intervals = notes.map(n => n - midiNote);
    const walk = bass.mode === 'walk';
    const pattern = bass.mode === 'fifth' ? [root, root + 7] : [root];

    if ((bass.rhythm <= 0 && !walk) || !this.transport) {
      pattern.forEach(m => sound(m, t, 'bass', pattern.length));
      return;
    }
    // The rhythm is read again at every step (it may be modulated). A walk
    // with no rhythm set walks in quarter notes
    const stepAt = (at) => {
      const rhythm = this._bassSettings(this._info(handleInfo, at)).rhythm || bass.rhythm || WALK_STEP;
      return Math.max(MIN_STEP, rhythm * this._barSeconds(this._info(handleInfo, at)));
    };
    this._repeat(handle, 'bass', t, stepAt, bass.sync, (i, at) => {
      const step = stepAt(at);
      const m = walk ? root + walkStep(intervals, i) : pattern[i % pattern.length];
      const id = sound(m, at, 'bass', 1);
      this.voiceOff(id, { when: at + step * 0.9, maxRelease: this._tailLimit(step) });
    }, from);
  }

  /**
   * How long a repeating note may ring after its gate: unlimited, until the
   * voices run short; then about one step, so tails don't crowd out held notes
   */
  _tailLimit(step) {
    return this.voices.size >= this.maxVoices * TAIL_PRESSURE ? Math.max(MIN_STEP, step) : Infinity;
  }

  /**
   * Run fn(i, at) at the first step and every step after until the handle
   * stops. Steps already in the past (a background tab slowed the timers)
   * are skipped rather than played in a burst; the pattern keeps its phase.
   * `name` keeps the part's place on the handle, so a handle that replaces
   * it (`from`, a chord change) carries on at the same step.
   */
  _repeat(handle, name, t, stepOf, sync, fn, from = null) {
    const stepAtTime = (at) => (typeof stepOf === 'function' ? stepOf(at) : stepOf);
    const state = { next: null, last: null };
    handle.repeaters[name] = state;

    const tick = (i, at, first = false) => {
      // A tap shorter than the wait for the first synced step still plays it
      if (handle.stopped && !(first && !handle.cut)) return;
      const now = this.audioContext.currentTime;
      const step = stepAtTime(at);
      if (at < now - 0.005) {
        const behind = Math.ceil((now - at) / step);
        i += behind;
        at += behind * step;
      }
      handle.repeating = true;
      try { fn(i, at); } finally { handle.repeating = false; }
      state.last = { i, at };
      // Keep the handle's voice list short: only finished (released) notes
      // drop off, never a held one
      this._trimHandle(handle);
      if (handle.stopped) return;
      const nextAt = this._nextStep(at, step, sync);
      state.next = { i: i + 1, at: nextAt };
      later(i + 1, nextAt);
    };
    const later = (i, at, first = false) => {
      const event = this.transport.schedule(at, (when) => {
        const k = handle.events.indexOf(event);
        if (k >= 0) handle.events.splice(k, 1);
        tick(i, when, first);
      });
      event.first = first;
      handle.events.push(event);
    };

    // Carry on from the handle this one replaces: the step it had
    // scheduled ahead (cancelled with it) or the one after
    const prior = from?.repeaters?.[name];
    const now = this.audioContext.currentTime;
    if (prior && (prior.last || prior.next)) {
      const resume = prior.last && prior.last.at > Math.max(t, now) + 1e-6 ? prior.last : prior.next;
      if (resume) {
        if (resume.at <= t + 1e-6) tick(resume.i, Math.max(resume.at, t));
        else later(resume.i, resume.at);
        return;
      }
    }
    const start = this._firstStep(t, stepAtTime(t), sync);
    if (start <= t) tick(0, t, true);
    else {
      state.next = { i: 0, at: start };
      later(0, start, true);
    }
  }

  _trimHandle(handle, keep = 16) {
    if (handle.voices.length <= keep) return;
    let excess = handle.voices.length - keep;
    handle.voices = handle.voices.filter(({ voiceId }) => {
      if (excess <= 0) return true;
      const voice = this.voices.get(voiceId);
      const finished = !voice || (voice.released && (voice.releaseAt ?? 0) <= this.audioContext.currentTime);
      if (finished) { excess--; return false; }
      return true;
    });
  }

  noteOff(handle, { when = 0 } = {}) {
    if (!handle || !this.handles.has(handle.id)) return;
    const t = this._time(when);
    this.handles.delete(handle.id);
    this._releaseMIDI(handle, t);
    if (handle.mono) this._monoOff(handle, t);
    else this._silence(handle, t);
  }

  /**
   * Stop a handle at t. Its tones release (`maxRelease` cuts their tails
   * short); an arp or bass step scheduled ahead never sounds, except a
   * synced part's first step, which a tap shorter than the wait still
   * plays. Strummed tones not yet started finish the strum: each sounds as
   * long as the first was held. `cut` (a chord change, or everything off)
   * cancels whatever hasn't started.
   */
  /** A held note's MIDI out notes go off */
  _releaseMIDI(handle, t) {
    if (!handle?.midiHeld) return;
    this.midiOut?.release(handle.midiHeld, t);
    handle.midiHeld = null;
  }

  _silence(handle, t, maxRelease = Infinity, { cut = false } = {}) {
    this._releaseMIDI(handle, t);
    handle.stopped = true;
    handle.cut = cut || Number.isFinite(maxRelease);
    const keep = (event) => event.first && !handle.cut;
    if (this.transport) {
      for (const event of handle.events) if (!keep(event)) this.transport.cancel(event);
    }
    handle.events = handle.events.filter(keep);
    const held = Math.max(MIN_STRUM_TONE, t - (handle.start ?? t));
    for (const { voiceId, repeating } of handle.voices) {
      const voice = this.voices.get(voiceId);
      if (voice && voice.startTime > t && (repeating || handle.cut)) {
        voice.cancel();
        continue;
      }
      // Handing a mono line on: a step already booked to end later ends now
      if (voice && voice.released && Number.isFinite(maxRelease) && voice.releaseAt > t) {
        voice.stop(t);
        continue;
      }
      // (a strum's later tones: the first sounded from the handle's start)
      const strummed = voice && !repeating && voice.startTime > (handle.start ?? t) + 1e-6;
      const at = strummed ? Math.max(t, voice.startTime + held) : t;
      this.voiceOff(voiceId, { when: at, maxRelease });
    }
    // A key's own aftertouch stops once its notes have died away
    if (handle.pressureNode) {
      let end = t;
      for (const { voiceId } of handle.voices) end = Math.max(end, this.voices.get(voiceId)?.endTime ?? t);
      try { handle.pressureNode.stop(end + 0.1); } catch (e) { /* fine */ }
      handle.pressureNode = null;
    }
  }

  /**
   * Start a single voice (chord-agnostic). Returns its id.
   */
  voiceOn(noteName, frequency, {
    velocity = 127, keyScope = null, when = 0, isSynthetic = false, part = 'chord', playGroup = '', chordSize = 1,
    origin = null, seed = 0, patch = null, glide = null, handle = null, lock = null,
  } = {}) {
    this._resumeIfNeeded();
    const t = this._time(when);
    // A pattern step's own values (a parameter lock): the note reads a
    // copy of the store that holds them (locks.js)
    const store = lockedStore(patch?.store ?? this.store, lock);

    // Polyphony cap. A voice counts until it is reaped; released notes are
    // stolen first (the one closest to its end), then the oldest held
    if (this.voices.size >= this.maxVoices) {
      const victim = this._stealCandidate();
      if (victim) {
        victim.stop(this.audioContext.currentTime);
        this.voices.delete(victim.id);
      }
    }

    const noteScope = `note_${noteName}`;
    const { components, scopedProcessors } = this._componentsForNote(noteScope, keyScope, patch, store);

    const instrumentScope = patch?.name ? `instrument_${patch.name}` : null;
    const routing = patch?.routing ?? null;
    const options = {
      id: `v${this._voiceSeq++}`,
      instrument: patch?.name,
      // Into a mix, or a share to a send (CL-60): the inputs it reaches them by
      routing,
      routeInput: (key) => this._routeInput(key),
      noteName,
      frequency,
      velocity,
      noteScope,
      keyScope,
      components,
      scopedProcessors,
      isSynthetic,
      part,
      playGroup,
      chordSize,
      bendSource: this.bendSource,
      glide,
      // What its modulations can read: how hard, which note, the wheel,
      // aftertouch (the channel's, plus its key's own when played live)
      env: {
        velocity,
        midi: 69 + 12 * Math.log2(frequency / 440),
        bendNode: this.bendPosition,
        bend: () => this._bend,
        pressureNodes: () => [this.pressureNode, handle && this._polyPressureNode(handle)].filter(Boolean),
        pressure: () => this._pressure + (handle?.pressure || 0),
        controlNode: (name) => this._controlNode(name),
        control: (name) => this.controlValue(name),
        origin: origin ?? t,
        seed,
      },
      onEnded: (v) => this.voices.delete(v.id),
    };

    // The synth engine plays the note in its one node when it can. A note
    // or key section's own effects stay on browser nodes. A note routed
    // into a mix or to a send plays on a synth of its own for that route,
    // whose output goes there (CL-91); one whose oscillators go different
    // ways, or with a delay or reverb of its own, is split between synths,
    // one for each way (CL-46, synth-split.js)
    const scopeKey = instrumentScope || reachScope(store, keyScope, noteScope);
    const note = {
      store, components, noteScope, keyScope, instrumentScope, part, playGroup,
      scopeKey, env: options.env, when: t,
    };
    let voice = null;
    if (scopedProcessors.length === 0) {
      const oscs = oscillatorsFor(store, components, scopeKey, part, playGroup);
      const groups = synthGroups(store, oscs, instrumentScope, routing, scopeKey);
      if (groups === null) {
        const route = routesVoice(store, components, instrumentScope, routing)
          ? synthRoute(store, oscs, instrumentScope, routing, scopeKey)
          : null;
        if (route !== false) voice = this._synth(route)?.makeVoice(note, { ...options, store }) || null;
      } else if (groups) {
        voice = this._splitVoice(groups, note, { ...options, store });
      }
    }
    voice ||= new Voice(this.audioContext, store, options);

    if (!this._heldAt(t)) this._masterGate(true, t);
    voice.start(this.busIn, t);
    // A held key may already have aftertouch when the arpeggiator or
    // bass books another strike: send it once the new note has an ID
    if (voice.synthId && handle?.pressure) voice.host.setNotePressure(voice, handle.pressure);
    this.voices.set(voice.id, voice);
    return voice.id;
  }

  /**
   * The chosen engine's synth host, when its notes go to one (the synth
   * engine, or another registered in ./dsp/next.js). Each engine keeps its
   * own host; one no longer chosen is let go once its notes have ended.
   */
  _synth(route = null, chain = null) {
    const chosen = noteEngine(this.audioContext);
    for (const [name, host] of this._noteHosts) {
      // (one playing into a delay or reverb since rebuilt is let go too)
      const stale = host.chain && (host.chain.retired || host.chain.disposed);
      if ((host.engineName === chosen?.name && !stale) || host.sounding) continue;
      host.dispose();
      host.routeOut?.disconnect();
      this._noteHosts.delete(name);
    }
    if (!chosen) return null;
    // The app's native synth plays outside the page, past its routing and chains
    if ((route || chain) && chosen.name === 'native') return null;
    const name = (route ? `${chosen.name}|${route.key}` : chosen.name) + (chain ? `|chain:${this._chainId(chain)}` : '');
    let host = this._noteHosts.get(name);
    if (!host) {
      if ((route || chain) && this._noteHosts.size > MAX_ROUTE_SYNTHS) return null; // browser nodes, as before
      const out = route || chain ? this._routeOut(route, chain) : null;
      const destination = out ? out.node : this.busIn;
      host = new SynthHost(this.audioContext, destination, chosen.make(this.audioContext, destination));
      host.engineName = chosen.name;
      host.chain = chain;
      if (host.native) this._sendNativeMaster(null, host);
      if (out) {
        host.routeOut = out.node;
        // (a send's share follows the document, as a browser voice's does)
        const refresh = host.refresh.bind(host);
        host.refresh = (store) => {
          refresh(store);
          out.update(store);
        };
      }
      this._noteHosts.set(name, host);
      // A controller may already be in use before the first synth note
      if (this._bend) host.setBend(this._bend);
      if (this._pressure) host.setPressure(this._pressure);
      for (const [control, { value }] of this._controls) if (value) host.setControl(control, value);
    }
    return host;
  }

  /**
   * A routed synth's output (CL-91): into its mix (or the bus), and a share
   * to each send, at the share the document gives now
   */
  _routeOut(route, chain = null) {
    const ctx = this.audioContext;
    const node = ctx.createGain();
    // (an oscillator's own delay or reverb plays into its mix or the bus)
    node.connect(chain ? chain.input : route?.into ? this._routeInput(routeKey(route.into, true)) : this.busIn);
    const sends = (route?.sends ?? []).map(send => {
      const gain = ctx.createGain();
      gain.gain.value = route.share(this.store, send.name);
      node.connect(gain);
      gain.connect(this._routeInput(routeKey(send.name, send.mix)));
      return { gain, send };
    });
    return {
      node,
      update: (store) => {
        for (const { gain, send } of sends) smoothSet(ctx, gain.gain, route.share(store, send.name));
      },
    };
  }

  /** A number for each shared effect chain, for its synth's name */
  _chainId(chain) {
    this._chainIds ||= new WeakMap();
    if (!this._chainIds.has(chain)) this._chainIds.set(chain, (this._chainSeq = (this._chainSeq || 0) + 1));
    return this._chainIds.get(chain);
  }

  /**
   * A note split between synths (CL-46): each group of its oscillators on
   * the synth for where it goes. Null if any part can't be played there
   * (the note then plays on browser nodes).
   */
  _splitVoice(groups, note, options) {
    if (!noteEngine(this.audioContext)) return null;
    const parts = [];
    const undo = () => {
      for (const part of parts) part.voice.host.reap(part.voice);
      return null;
    };
    for (const [i, group] of groups.entries()) {
      let chain = null;
      if (group.chain) {
        const into = group.route?.into ? this._routeInput(routeKey(group.route.into, true)) : null;
        chain = sharedChain(this.audioContext, note.store, group.chain.osc.name, note.instrumentScope,
          group.chain.effects, into || this.busIn);
        if (!chain) return undo();
      }
      const host = this._synth(group.route, chain);
      const voice = host?.makeVoice(
        { ...note, only: group.names, chained: chain ? new Set([group.chain.osc.name]) : null },
        { ...options, id: `${options.id}.${i}`, onEnded: () => {} },
      );
      if (!voice) return undo();
      parts.push({ voice, chain });
    }
    return new SplitVoice(parts, options);
  }

  /** The chosen engine's synth host, if it has made one */
  get _synthHost() {
    const chosen = noteEngine(this.audioContext);
    return (chosen && this._noteHosts.get(chosen.name)) || undefined;
  }

  /** A native synth plays past the page's master chain: it gets its own */
  _sendNativeMaster(volume = null, host = this._synthHost) {
    if (!host?.native) return;
    volume ??= resolveNumeric(this.store, this.store.getTriggerAttribute('master', 'volume'), null,
      TRIGGER_SCHEMAS.master.attributes.volume.default);
    host.setMaster(nativeMasterSettings(this.store, this._masterRefs(), {
      volume,
      limiter: this._masterSetting('limiter') === 'on',
    }));
  }

  _stealCandidate() {
    let released = null;
    let held = null;
    for (const voice of this.voices.values()) {
      if (voice.released) {
        if (!released || (voice.endTime ?? Infinity) < (released.endTime ?? Infinity)) released = voice;
      } else if (!held || voice.startTime < held.startTime) {
        held = voice;
      }
    }
    return released || held;
  }

  voiceOff(voiceId, { when = 0, maxRelease = Infinity } = {}) {
    const voice = this.voices.get(voiceId);
    if (!voice) return;
    const t = this._time(when);
    const first = !voice.released;
    voice.release(t, { maxRelease });
    if (first) this._masterReleased(t);
    // The voice deletes itself from the map when it actually ends
  }

  allOff({ when = 0 } = {}) {
    const t = this._time(when);
    for (const handle of this.handles.values()) this._silence(handle, t, Infinity, { cut: true });
    for (const voice of this.voices.values()) {
      voice.release(t);
    }
    this._masterReleased(t);
    this.handles.clear();
    this._monoStack = [];
    this._monoSounding = null;
  }

  /**
   * Info for the note display: currently sounding voices.
   */
  activeVoiceInfo() {
    const info = [];
    for (const voice of this.voices.values()) {
      const now = this.audioContext.currentTime;
      const sounding = voice.startTime <= now + 0.02 &&
        (!voice._released || (voice.releaseAt ?? 0) > now);
      if (sounding) {
        info.push({ frequency: voice.frequency, isSynthetic: voice.isSynthetic });
      }
    }
    return info.sort((a, b) => a.frequency - b.frequency);
  }

  /** Names of the chords currently held, e.g. ['d minor7'] */
  heldChordLabels() {
    // (one note at a time: only the key that sounds)
    return [...this.handles.values()].filter(h => !h.mono || h === this._monoSounding).map(h => h.label);
  }
}

// Global instance (window.audioEngine is the visualizer bridge)
let audioEngine = null;

let stopFollowingEngine = null;

function initializeAudioEngine(audioContext, store) {
  audioEngine = new AudioEngine(audioContext, store);
  // Choosing an engine, or the new one finishing loading, rebuilds the
  // master chain; notes started from then on use it
  stopFollowingEngine?.();
  const engine = audioEngine;
  stopFollowingEngine = onEngineChange(() => engine.applySnapshot());
  window.audioEngine = audioEngine;
  return audioEngine;
}

export { audioEngine, initializeAudioEngine };
