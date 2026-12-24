/**
 * The engines, and which one plays. An engine is a component that adds
 * itself to this registry (registerEngine); the app, the docs and the
 * engine switch read the registry rather than a fixed list. The contract an
 * engine meets is in ENGINES.md.
 *
 * Everything above the engine (notes, chords, envelopes, modulation, the
 * sequencer) is shared. An engine decides two things:
 *
 *   processors  'hotmix': HOT MIX's own filters, reverb and drive
 *               (./worklet.js, on the audio thread); 'browser': the
 *               browser's built-in nodes
 *   notes       null: every note is a graph of nodes (../voice.js);
 *               otherwise where notes go: a function (ctx, destination) that
 *               makes a transport for the synth host (../synth-host.js), or
 *               { processor } naming an AudioWorklet processor that speaks
 *               the synth's commands
 *
 * and may need an AudioWorklet module loaded first (`module`: 'builtin' for
 * ./worklet.js, or a URL). Until what an engine needs has loaded, and
 * wherever AudioWorklet is missing, the classic engine plays, so sound
 * never waits on it.
 */
import { workletTransport } from '../synth-transport.js';

import { getPref, setPref } from '../../prefs.js';

/** The engines' names, in the order they were added (kept up to date) */
export const ENGINES = [];
const registry = new Map();
// Contexts the built-in worklet has gone into, so a module chosen or
// registered later follows it
const knownContexts = new Set();

/**
 * Add an engine (or replace one of the same name). `spec`:
 *   name         a word: how ?engine= and the switch name it
 *   description  one line for people
 *   processors   'hotmix' | 'browser' (default 'browser')
 *   notes        null | (ctx, destination) => transport | { processor }
 *   module       null | 'builtin' | a URL | { text } (the module's source)
 * Returns a function that removes it again.
 */
export function registerEngine(spec) {
  const name = String(spec?.name || '').trim();
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`an engine needs a lowercase name, not "${spec?.name}"`);
  const processors = spec.processors ?? 'browser';
  if (processors !== 'hotmix' && processors !== 'browser') throw new Error(`engine ${name}: processors is 'hotmix' or 'browser'`);
  const notes = spec.notes ?? null;
  if (notes !== null && typeof notes !== 'function' && typeof notes?.processor !== 'string') {
    throw new Error(`engine ${name}: notes is null, a transport factory or { processor }`);
  }
  const engine = Object.freeze({
    name,
    description: spec.description || '',
    processors,
    notes,
    module: spec.module ?? (processors === 'hotmix' ? 'builtin' : null),
  });
  registry.set(name, engine);
  if (!ENGINES.includes(name)) ENGINES.push(name);
  if (state.chosen === name) {
    if (engine.module && engine.module !== 'builtin') {
      for (const ctx of knownContexts) loadModule(ctx, engine.module);
    }
    notify();
  }
  return () => {
    if (registry.get(name) !== engine) return;
    registry.delete(name);
    ENGINES.splice(ENGINES.indexOf(name), 1);
    if (state.chosen === name) notify();
  };
}

/** An engine's entry, or null */
export function engineInfo(name) {
  return registry.get(name) ?? null;
}

// The built-in engines. 'synth' (the default since Dec 20) plays notes in
// the Rust synth in one node (../synth-host.js) instead of a graph of
// nodes per note; 'new' (?engine=new) keeps the graph, for comparison
export const DEFAULT_ENGINE = 'synth';

const state = {
  chosen: null, // read once the built-ins are in (below)
  loaded: new WeakMap(), // context -> Set of modules loaded into it
  listeners: new Set(),
  problem: null, // why the chosen engine couldn't load, if it couldn't
  builtinSource: null, // the built-in worklet's URL or { text }, from loadNewEngine
};

function notify() {
  for (const listener of state.listeners) listener(state.chosen);
}

registerEngine({
  name: 'new',
  description: 'HOT MIX\'s own processors, every note a graph of browser nodes',
  processors: 'hotmix',
});
registerEngine({
  name: 'classic',
  description: 'the browser\'s built-in nodes only',
  processors: 'browser',
});
registerEngine({
  name: 'synth',
  description: 'every note in the Rust synth, in one node, with HOT MIX\'s own processors',
  processors: 'hotmix',
  notes: (ctx, destination) => workletTransport(ctx, destination, 'hotmix-synth'),
});

state.chosen = readChoice();

/** Why the chosen engine isn't running, or null */
export function engineProblem() {
  return state.problem;
}

function readChoice() {
  try {
    const fromUrl = new URLSearchParams(globalThis.location?.search || '').get('engine');
    if (registry.has(fromUrl)) return fromUrl;
    // (a 'new' saved before Dec 20 meant the default; src/prefs.js drops it)
    const saved = getPref('engine');
    // An engine added later (one loaded from a URL) is chosen when it registers
    if (saved) return saved;
  } catch (e) { /* no storage: the default */ }
  return DEFAULT_ENGINE;
}

/** The engine chosen, whether or not it can run (or is registered yet) */
export function chosenEngine() {
  return state.chosen;
}

/** The chosen engine's entry; the default's while it isn't registered */
function current() {
  return registry.get(state.chosen) ?? registry.get(DEFAULT_ENGINE);
}

/** Choose an engine; saved for next time. Listeners rebuild the sound. */
export function chooseEngine(name) {
  if (!registry.has(name) || name === state.chosen) return;
  state.chosen = name;
  setPref('engine', name);
  const engine = registry.get(name);
  // A module of its own loads into every context that has the built-in one
  if (engine.module && engine.module !== 'builtin') {
    for (const ctx of knownContexts) loadModule(ctx, engine.module);
  }
  notify();
}

/** Be told when the engine changes, or becomes ready: returns an unsubscribe */
export function onEngineChange(listener) {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

function hasModule(ctx, module) {
  if (!module) return true;
  return !!ctx && !!state.loaded.get(ctx)?.has(module);
}

/** Whether an engine's needs are loaded into this context */
function ready(ctx, engine) {
  if (!ctx || !engine) return false;
  if (engine.processors === 'hotmix' && !hasModule(ctx, 'builtin')) return false;
  return hasModule(ctx, engine.module);
}

/** Whether HOT MIX's own processors should be built on this context now */
export function usesNewEngine(ctx) {
  const engine = current();
  return engine.processors === 'hotmix' && ready(ctx, engine);
}

/** Whether notes on this context go to a synth (a note transport) rather than voice.js */
export function usesSynth(ctx) {
  const engine = current();
  return !!engine.notes && ready(ctx, engine);
}

/**
 * The chosen engine's note transport factory for this context:
 * (ctx, destination) => transport, or null when notes are voice.js's.
 * The name says which engine it is, so the audio engine can tell a switch.
 */
export function noteEngine(ctx) {
  if (!usesSynth(ctx)) return null;
  const engine = current();
  const make = typeof engine.notes === 'function'
    ? engine.notes
    : (c, destination) => workletTransport(c, destination, engine.notes.processor);
  return { name: engine.name, make };
}

async function loadModule(ctx, module) {
  const set = state.loaded.get(ctx) ?? new Set();
  state.loaded.set(ctx, set);
  if (set.has(module)) return true;
  const source = module === 'builtin' ? state.builtinSource : module;
  let url = source;
  let blobUrl = null;
  if (typeof source === 'object' && source?.text) {
    blobUrl = URL.createObjectURL(new Blob([source.text], { type: 'text/javascript' }));
    url = blobUrl;
  }
  try {
    await ctx.audioWorklet.addModule(url);
    set.add(module);
    notify();
    return true;
  } catch (e) {
    state.problem = `the worklet didn't load: ${e?.message || e}`;
    return false;
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Load the built-in worklet into a context, and the chosen engine's own
 * module if it has one. `source` is the module's URL, or `{ text }` with
 * its source (the iPhone app, which can't fetch files). Resolves true once
 * the built-in one has loaded; false where AudioWorklet is missing or fails.
 */
export async function loadNewEngine(ctx, source) {
  if (!ctx?.audioWorklet || typeof AudioWorkletNode !== 'function' || !source) {
    state.problem = globalThis.isSecureContext === false
      ? 'AudioWorklet needs a secure page (https)'
      : 'this browser has no AudioWorklet';
    return false;
  }
  state.builtinSource = source;
  knownContexts.add(ctx);
  const own = current().module;
  if (own && own !== 'builtin') loadModule(ctx, own);
  return loadModule(ctx, 'builtin');
}

/** For the tests: pretend a context has the built-in worklet (and any other modules) loaded */
export function _markLoaded(ctx, modules = ['builtin']) {
  const set = state.loaded.get(ctx) ?? new Set();
  for (const m of modules) set.add(m);
  state.loaded.set(ctx, set);
}

/** For the tests: set the choice without storage or listeners */
export function _setChosen(name) {
  state.chosen = name;
}

/** Whether the worklet is in this context, whichever engine is chosen */
export function workletLoaded(ctx) {
  return !!ctx && state.loaded.has(ctx);
}

// The iPhone app's native synth (core/bridge.js there, dsp/src/native.rs
// here): the app registers it as the 'native' engine, the synth engine
// with the Rust synth running in the app instead of the page. Until it
// does, 'native' chosen plays the default.
let removeNative = null;

/**
 * The app registers its native synth: `factory(ctx)` makes a transport
 * (native-transport.js). Listeners rebuild the sound. Null unregisters.
 */
export function registerNativeSynth(factory) {
  removeNative?.();
  removeNative = null;
  if (factory) {
    removeNative = registerEngine({
      name: 'native',
      description: 'every note in the Rust synth, running in the iPhone app',
      processors: 'hotmix',
      notes: factory,
    });
  }
  notify();
}

/** The native synth's transport factory when notes on this context go to it, else null */
export function nativeSynth(ctx) {
  return noteEngine(ctx)?.name === 'native' ? registry.get('native').notes : null;
}
