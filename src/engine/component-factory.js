/**
 * Schema-role-keyed component factory.
 *
 * A new component type needs only a schema entry (role + attributes) and,
 * if it introduces genuinely new node behavior, one factory entry here.
 *
 * Every built modulator and processor reads its component back from the
 * store BY NAME whenever it refreshes, so a held note follows a typed number
 * (`volume 40` -> `80`) as well as a variable. Fallbacks come from the
 * schema defaults, never from numbers written here.
 *
 * Modulation depth semantics (lfo / noise / envelope `depth`; velocity,
 * key and bend count as depth 100), by the target attribute's schema
 * `modulationUnit` (see modulation.js deltaFor):
 *  - 'absolute' / 'cents' -> shape x depth, in the attribute's own units
 *  - 'percentage' -> shape x (depth/100) x base value (volume, resonance)
 *  - 'frequency'  -> shape x (depth/100) x base frequency (filter cutoff)
 *  - 'steps'      -> shape x depth/100 whole steps
 * Every live modulation is an AudioParam connection, never a jump.
 */
import { COMPONENT_SCHEMAS } from '../dsl/schemas.js';
import {
  modulationRefs, amountOf, amountKey, deltaFor, isRelativeUnit, controlValue,
  isBuiltInSource, isExternalSource, BUILT_IN_DEPTH, stepSeconds, stepValues,
} from './modulation.js';
import { resolveAttr, resolveNumeric } from './resolve.js';
import { EnvelopeTracker, scheduleEnvelope, releaseCurved } from './envelopes.js';
import {
  getSharedNoiseBuffer, NOISE_BASE_RATE, getHeldRandomBuffer, getStepsBuffer, HELD_BASE_RATE, HELD_VALUES,
} from './noise.js';
import { lfoWave } from './lfo-wave.js';
import { smoothSet } from './param.js';
import { BAND_TYPES, bandOf, bandRoutes } from './band.js';
import { feedbackCap, followDelayLimit } from './delay-limit.js';
import { usesNewEngine, workletLoaded } from './dsp/next.js';

const SWAP_FADE = 0.04; // crossfade when a reverb or distortion is regenerated

/** The schema default of a component attribute (undefined if none) */
export function schemaDefault(type, attr) {
  return COMPONENT_SCHEMAS[type]?.attributes?.[attr]?.default;
}

/** The component as it is in the store now (by name), else as built */
export function currentComponent(store, component) {
  return (component && store.getComponent(component.name)) || component;
}

/** Numeric reader for a component's attributes: live, schema-defaulted */
export function reader(store, component, scopeKey) {
  return (attr, fallback = schemaDefault(component.type, attr)) => {
    const now = currentComponent(store, component);
    return resolveNumeric(store, now.attributes[attr], scopeKey, fallback);
  };
}

/**
 * A component attribute's value as a note starts: the written value moved
 * by its note-time modulations (envelope times, octave)
 */
export function noteValue(store, component, attr, scopeKey, info) {
  const now = currentComponent(store, component);
  const schema = COMPONENT_SCHEMAS[component.type]?.attributes?.[attr];
  const base = resolveNumeric(store, now.attributes[attr], scopeKey, schema?.default);
  return controlValue(store, now.attributes[attr], schema, scopeKey, base, info);
}

/**
 * The live modulations written under a component's attributes (and under
 * the variables they use), as the schema allows them: [{ attr, ref, unit }]
 */
export function liveModulationsOf(store, component) {
  const schema = COMPONENT_SCHEMAS[component.type];
  const found = [];
  for (const [attr, value] of Object.entries(component.attributes || {})) {
    const attrSchema = schema?.attributes?.[attr];
    if (!attrSchema?.acceptsModulation || attrSchema.modulationTiming !== 'live') continue;
    for (const ref of modulationRefs(store, value)) {
      if (!ref.componentType) continue;
      found.push({ attr, ref, unit: attrSchema.modulationUnit || 'absolute' });
    }
  }
  return found;
}

/**
 * Connect a node to a modulation target: an AudioParam, or a facade that
 * fans out to several (a wet/dry mix: wet up, dry down)
 */
function connectTo(ctx, node, target, extras) {
  if (target && Array.isArray(target.fanout)) {
    for (const [param, scale] of target.fanout) {
      if (scale === 1) {
        node.connect(param);
      } else {
        // (-1 for a dry gain against its wet one; other scales for a pair)
        const invert = ctx.createGain();
        invert.gain.value = scale;
        node.connect(invert);
        invert.connect(param);
        extras.push(invert);
      }
    }
  } else {
    node.connect(target);
  }
}

// ---------------------------------------------------------------------------
// MODULATORS (lfo, noise, envelope, and the built-in velocity, key, bend)
// ---------------------------------------------------------------------------
// A modulator's shape signal runs through one depth gain per target it
// drives. connect(target, unit, baseValue, when, amount): `baseValue` and
// `amount` may be functions (a filter cutoff that moves, an amount that
// follows a variable); refresh() re-reads them.

/**
 * Depth gains for each param a modulator drives, re-scalable live.
 */
function connectionTracker(ctx, depthOf) {
  const links = [];
  const extras = [];
  const baseOf = (b) => (typeof b === 'function' ? b() : b);
  const gainOf = (link) => deltaFor(link.unit, depthOf(), baseOf(link.baseValue)) * link.amountOf();
  return {
    add(target, unit, baseValue, amount = 1) {
      const depthGain = ctx.createGain();
      const link = { depthGain, unit, baseValue, amountOf: typeof amount === 'function' ? amount : () => amount };
      depthGain.gain.value = gainOf(link);
      connectTo(ctx, depthGain, target, extras);
      links.push(link);
      return link;
    },
    /** What one unit of depth is worth on a link (for depth modulation) */
    perDepth(link) {
      return deltaFor(link.unit, 1, baseOf(link.baseValue)) * link.amountOf();
    },
    refresh() {
      for (const link of links) {
        const target = gainOf(link);
        if (Math.abs(target - link.depthGain.gain.value) > 1e-6) smoothSet(ctx, link.depthGain.gain, target);
      }
    },
    dispose() {
      for (const node of [...links.map(l => l.depthGain), ...extras]) {
        try { node.disconnect(); } catch (e) { /* fine */ }
      }
    },
  };
}

/**
 * The parts every modulator shares: its depth links, the modulations
 * written under its own attributes (an lfo whose rate another lfo moves,
 * an envelope fading a vibrato's depth in), starting once.
 *
 * `core` gives: output (the shape node), depthOf(), params ({ attr:
 * AudioParam } its own modulations can drive), paramScale, start(when),
 * refresh(), release(when), stop(at), dispose().
 */
function assembleModulator(ctx, store, component, scopeKey, env, seen, core) {
  const links = connectionTracker(ctx, core.depthOf);
  const num = component ? reader(store, component, scopeKey) : null;
  const subs = [];
  if (component) {
    const inner = new Set(seen).add(component.name);
    for (const { attr, ref, unit } of liveModulationsOf(store, component)) {
      if (inner.has(ref.value)) continue; // a loop: the editor reports it
      const sub = createModulatorFor(ctx, store, ref.value, scopeKey, env, inner);
      if (sub) subs.push({ attr, unit, sub, amountOf: () => amountOf(store, ref, scopeKey) });
    }
  }
  let started = false;
  const fed = []; // the depth gains its shape feeds

  return {
    connect(target, unit, baseValue, when, amount = 1) {
      if (!started) {
        started = true;
        core.start(when);
        // Its own attributes' modulations (rate...) start with it
        for (const s of subs) {
          if (s.attr === 'depth') continue;
          const param = core.params?.[s.attr];
          if (!param) continue;
          const scale = core.paramScale?.[s.attr] ?? 1;
          const unitScale = isRelativeUnit(s.unit) ? 1 : scale;
          s.sub.connect(param, s.unit, () => num(s.attr) * scale, when, () => s.amountOf() * unitScale);
        }
      }
      const link = links.add(target, unit, baseValue, amount);
      core.output.connect(link.depthGain);
      fed.push(link.depthGain);
      // Depth modulation moves this link's depth gain: a change of depth,
      // times what one unit of depth is worth here
      for (const s of subs) {
        if (s.attr !== 'depth') continue;
        s.sub.connect(link.depthGain.gain, s.unit, () => core.depthOf(), when,
          () => s.amountOf() * links.perDepth(link));
      }
    },
    refresh() {
      if (core.refresh) core.refresh();
      links.refresh();
      for (const s of subs) s.sub.refresh();
    },
    tracker: core.tracker,
    retrigger(when) {
      if (core.retrigger) core.retrigger(when);
      for (const s of subs) s.sub.retrigger(when);
    },
    release(when) {
      let end = when;
      const own = core.release ? core.release(when) : undefined;
      if (typeof own === 'number') end = Math.max(end, own);
      for (const s of subs) s.sub.release(when);
      return end;
    },
    stop(at) {
      if (core.stop) core.stop(at);
      for (const s of subs) s.sub.stop(at);
    },
    dispose() {
      if (core.stop) core.stop(ctx.currentTime);
      if (core.dispose) core.dispose();
      // A shared source (the bend wheel) lets go of its own gains only
      for (const gain of fed) {
        try { core.output.disconnect(gain); } catch (e) { /* fine */ }
      }
      if (!core.shared) {
        try { core.output.disconnect(); } catch (e) { /* fine */ }
      }
      links.dispose();
      for (const s of subs) s.sub.dispose();
    },
  };
}

/** A word setting of a component, as written now (or its schema's unset) */
function wordOf(store, component, attr, scopeKey) {
  const now = currentComponent(store, component);
  const value = resolveAttr(store, now.attributes[attr], scopeKey).value;
  return value ?? COMPONENT_SCHEMAS[component.type]?.attributes?.[attr]?.unset;
}

/** Held values from a buffer (./noise.js), `stepsPerSecond` of them a second */
function heldSource(ctx, buffer, stepsPerSecond) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.playbackRate.value = Math.max(1e-4, stepsPerSecond) / HELD_BASE_RATE;
  return source;
}

function buildLfo(ctx, store, component, scopeKey, env) {
  const num = reader(store, component, scopeKey);
  const rateOf = () => Math.max(0.01, num('rate'));
  const wave = resolveAttr(store, component.attributes.wave, scopeKey).value || schemaDefault('lfo', 'wave');
  const free = wordOf(store, component, 'retrigger', scopeKey) === 'off';
  // Its phase as a note starts (a modulation on phase is read then)
  const phaseAt = (when) => {
    const deg = noteValue(store, component, 'phase', scopeKey, noteInfo(env, when)) || 0;
    // Free-running: where it has got to since the context started
    return deg / 360 + (free ? rateOf() * when : 0);
  };

  // random: a new value each cycle, held (from the shared held buffer)
  if (wave === 'random') {
    const source = heldSource(ctx, getHeldRandomBuffer(ctx), rateOf());
    return {
      output: source,
      depthOf: () => num('depth'),
      params: { rate: source.playbackRate },
      paramScale: { rate: 1 / HELD_BASE_RATE },
      start(when) {
        // Each note its own values, unless it runs freely
        const steps = phaseAt(when) + (free ? 0 : Math.floor(Math.random() * HELD_VALUES));
        source.start(when, (steps / HELD_BASE_RATE) % (HELD_VALUES / HELD_BASE_RATE));
      },
      refresh() {
        const playback = rateOf() / HELD_BASE_RATE;
        if (Math.abs(playback - source.playbackRate.value) > 1e-6) smoothSet(ctx, source.playbackRate, playback);
      },
      stop(at) {
        try { source.stop(at); } catch (e) { /* already stopped */ }
      },
    };
  }

  const lfo = ctx.createOscillator();
  // A plain wave from its start is the browser's own; a falling ramp, a
  // phase or a free-running lfo is drawn as a PeriodicWave at its phase
  const plain = wave !== 'down' && !free && component.attributes.phase === undefined;
  if (plain) lfo.type = wave;
  lfo.frequency.value = rateOf();

  return {
    output: lfo,
    depthOf: () => num('depth'),
    params: { rate: lfo.frequency },
    start(when) {
      if (!plain) lfo.setPeriodicWave(lfoWave(ctx, wave, phaseAt(when)));
      lfo.start(when);
    },
    // Live update while the note sounds (a knob moved a variable)
    refresh() {
      const rate = rateOf();
      if (Math.abs(rate - lfo.frequency.value) > 1e-6) smoothSet(ctx, lfo.frequency, rate);
    },
    stop(at) {
      try { lfo.stop(at); } catch (e) { /* already stopped */ }
    },
  };
}

function buildNoise(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const playbackOf = () => Math.max(0.01, num('rate')) / NOISE_BASE_RATE;

  const source = ctx.createBufferSource();
  source.buffer = getSharedNoiseBuffer(ctx);
  source.loop = true;
  source.playbackRate.value = playbackOf();

  return {
    output: source,
    depthOf: () => num('depth'),
    params: { rate: source.playbackRate },
    paramScale: { rate: 1 / NOISE_BASE_RATE },
    // Each voice starts at its own random point in the (seamless) loop,
    // so a chord's notes drift independently
    start(when) {
      const duration = source.buffer.duration || (source.buffer.length / ctx.sampleRate);
      source.start(when, Math.random() * duration);
    },
    refresh() {
      const playback = playbackOf();
      if (Math.abs(playback - source.playbackRate.value) > 1e-6) smoothSet(ctx, source.playbackRate, playback);
    },
    stop(at) {
      try { source.stop(at); } catch (e) { /* already stopped */ }
    },
  };
}

/** A new random value each step of its rate, held */
function buildRandom(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const rateOf = () => Math.max(0.01, num('rate'));
  const source = heldSource(ctx, getHeldRandomBuffer(ctx), rateOf());
  return {
    output: source,
    depthOf: () => num('depth'),
    params: { rate: source.playbackRate },
    paramScale: { rate: 1 / HELD_BASE_RATE },
    // Each note starts on a value of its own, at the start of a step
    start(when) {
      const step = Math.floor(Math.random() * HELD_VALUES);
      source.start(when, step / HELD_BASE_RATE);
    },
    refresh() {
      const playback = rateOf() / HELD_BASE_RATE;
      if (Math.abs(playback - source.playbackRate.value) > 1e-6) smoothSet(ctx, source.playbackRate, playback);
    },
    stop(at) {
      try { source.stop(at); } catch (e) { /* already stopped */ }
    },
  };
}

/**
 * A row of values in order, one each step, from the note's start. The
 * row's buffer is swapped in place when the values change; the step
 * length follows master tempo (and its rate) as the document changes.
 */
function buildSteps(ctx, store, component, scopeKey, env) {
  const num = reader(store, component, scopeKey);
  const out = ctx.createGain();
  out.gain.value = 1;
  const valuesNow = () => stepValues(store, currentComponent(store, component), scopeKey);
  const stepsPerSecond = (when) => {
    const rate = noteValue(store, component, 'rate', scopeKey, noteInfo(env, when));
    return 1 / stepSeconds(store, currentComponent(store, component), scopeKey, rate);
  };
  let values = valuesNow();
  let key = values.join(' ');
  let rate = stepsPerSecond(ctx.currentTime);
  let source = null;
  let startedAt = null;
  let stepAtStart = 0;
  const make = (offsetSteps, when) => {
    const node = ctx.createBufferSource();
    node.buffer = getStepsBuffer(ctx, values);
    node.loop = true;
    node.playbackRate.value = rate / HELD_BASE_RATE;
    node.connect(out);
    node.start(when, (offsetSteps % values.length) / HELD_BASE_RATE);
    return node;
  };
  const position = (t) => stepAtStart + Math.max(0, t - startedAt) * rate;
  return {
    output: out,
    depthOf: () => num('depth'),
    start(when) {
      rate = stepsPerSecond(when);
      startedAt = when;
      source = make(0, when);
    },
    refresh() {
      if (startedAt === null) return;
      const t = ctx.currentTime;
      const nextValues = valuesNow();
      const nextRate = stepsPerSecond(t);
      const nextKey = nextValues.join(' ');
      if (nextKey === key && Math.abs(nextRate - rate) < 1e-9) return;
      // Carry on from the step it has reached, at the new rate or row
      const at = position(Math.max(t, startedAt));
      stepAtStart = at;
      startedAt = Math.max(t, startedAt);
      rate = nextRate;
      if (nextKey !== key) {
        values = nextValues;
        key = nextKey;
        const old = source;
        source = make(at, startedAt);
        try { old.stop(startedAt); } catch (e) { /* fine */ }
      } else {
        smoothSet(ctx, source.playbackRate, rate / HELD_BASE_RATE, 0.005);
      }
    },
    stop(at) {
      try { source?.stop(at); } catch (e) { /* already stopped */ }
    },
    dispose() {
      try { out.disconnect(); } catch (e) { /* fine */ }
    },
  };
}

function buildEnvelopeModulator(ctx, store, component, scopeKey, env) {
  const num = reader(store, component, scopeKey);

  // ConstantSource carries the 0..1 envelope shape; a gain node scales it
  // to the target unit. Its times are read as the note starts (they may
  // be modulated: velocity can shorten an attack); its depth follows the
  // document live.
  const shape = ctx.createConstantSource();
  shape.offset.value = 0;
  const tracker = new EnvelopeTracker(shape.offset);
  let releaseTime = num('release') / 1000;
  let curve = 0;
  const times = (when) => {
    const info = noteInfo(env, when);
    const at = (attr) => noteValue(store, component, attr, scopeKey, info) || 0;
    releaseTime = at('release') / 1000;
    curve = at('curve');
    return {
      attack: at('attack') / 1000, decay: at('decay') / 1000, sustain: at('sustain') / 100,
      delay: at('delay') / 1000, hold: at('hold') / 1000, curve,
      repeat: wordOf(store, component, 'repeat', scopeKey) === 'on',
    };
  };

  return {
    output: shape,
    depthOf: () => num('depth'),
    start(when) {
      shape.start(when);
      // On the master chain with no note held, it waits for the next one
      if (env.idle && env.idle(when)) {
        tracker.setValueAt(0, when);
        return;
      }
      scheduleEnvelope(tracker, times(when), when);
    },
    tracker,
    // Master's envelopes start again at a note played after silence,
    // from wherever they are (no jump, so no click)
    retrigger(when) {
      const shape = times(when);
      const from = tracker.holdAt(when);
      scheduleEnvelope(tracker, shape, when, { from, fresh: false });
    },
    release(when) {
      return releaseCurved(tracker, when, releaseTime, curve);
    },
    stop(at) {
      try { shape.stop(at); } catch (e) { /* already stopped */ }
    },
  };
}

/**
 * velocity and key: a constant for the note; bend: the controller wheel;
 * pressure: aftertouch, the channel's plus the key's own, summed
 */
function buildBuiltIn(ctx, name, env) {
  if (name === 'bend') {
    if (!env.bendNode) return null;
    return { output: env.bendNode, depthOf: () => BUILT_IN_DEPTH, start() {}, shared: true };
  }
  if (name === 'pressure') {
    const nodes = typeof env.pressureNodes === 'function' ? env.pressureNodes() : (env.pressureNodes || []);
    if (!nodes.length) return null;
    const sum = ctx.createGain();
    sum.gain.value = 1;
    for (const node of nodes) node.connect(sum);
    return {
      output: sum,
      depthOf: () => BUILT_IN_DEPTH,
      start() {},
      dispose() {
        for (const node of nodes) {
          try { node.disconnect(sum); } catch (e) { /* fine */ }
        }
      },
    };
  }
  if (isExternalSource(name)) {
    // A controller's knob or pad, shared by every note, as the wheel is
    const node = typeof env.controlNode === 'function' ? env.controlNode(name) : null;
    if (!node) return null;
    return { output: node, depthOf: () => BUILT_IN_DEPTH, start() {}, shared: true };
  }
  const value = name === 'velocity'
    ? (env.velocity == null ? null : env.velocity / 127)
    : (env.midi == null ? null : (env.midi - 60) / 12);
  if (value === null) return null; // no note here (master)
  const source = ctx.createConstantSource();
  source.offset.value = value;
  return {
    output: source,
    depthOf: () => BUILT_IN_DEPTH,
    start(when) { source.start(when); },
    stop(at) {
      try { source.stop(at); } catch (e) { /* already stopped */ }
    },
  };
}

/** The moment a note-time value is read at, from a voice's env */
export function noteInfo(env = {}, when = 0) {
  return {
    origin: env.origin ?? when,
    at: when,
    velocity: env.velocity,
    midi: env.midi,
    bend: env.bend ? env.bend() : 0,
    pressure: env.pressure ? env.pressure() : 0,
    control: env.control,
    seed: env.seed || 0,
  };
}

const MODULATOR_BUILDERS = {
  lfo: buildLfo,
  noise: buildNoise,
  envelope: buildEnvelopeModulator,
  random: buildRandom,
  steps: buildSteps,
};

/** Hz of the smoothing filter that reaches a new value in about `ms` */
export function slewFrequency(ms, sampleRate = 48000) {
  if (!(ms > 0)) return sampleRate / 2;
  return Math.min(sampleRate / 2, 0.675 / (ms / 1000));
}

/**
 * `slew`: the modulator's shape through a gentle lowpass, so each new
 * value is reached in about the slew time instead of at once
 */
function withSlew(ctx, store, component, scopeKey, env, core) {
  if (currentComponent(store, component).attributes.slew === undefined) return core;
  const num = reader(store, component, scopeKey);
  const smooth = ctx.createBiquadFilter();
  smooth.type = 'lowpass';
  smooth.Q.value = -3; // no peak (Web Audio reads lowpass Q in dB)
  const msAt = (when) => noteValue(store, component, 'slew', scopeKey, noteInfo(env, when)) || 0;
  smooth.frequency.value = slewFrequency(msAt(env.origin ?? ctx.currentTime), ctx.sampleRate);
  core.output.connect(smooth);
  return {
    ...core,
    output: smooth,
    refresh() {
      if (core.refresh) core.refresh();
      const hz = slewFrequency(num('slew', 0), ctx.sampleRate);
      if (Math.abs(hz - smooth.frequency.value) > 1e-6) smoothSet(ctx, smooth.frequency, hz);
    },
    dispose() {
      if (core.dispose) core.dispose();
      try { core.output.disconnect(smooth); } catch (e) { /* fine */ }
    },
  };
}

/**
 * A modulator by source name: an lfo, envelope or noise component, or a
 * built-in source. `env` is the note it plays in ({ velocity, midi,
 * bendNode, bend, origin, seed }); master passes no note. null when the
 * source means nothing here.
 */
export function createModulatorFor(ctx, store, name, scopeKey, env = {}, seen = new Set()) {
  if (isBuiltInSource(name, store)) {
    const core = buildBuiltIn(ctx, name, env);
    if (!core) return null;
    return assembleModulator(ctx, store, null, scopeKey, env, seen, core);
  }
  const component = store.getComponent(name);
  if (!component) return null;
  return createModulator(ctx, store, component, scopeKey, env, seen);
}

// ---------------------------------------------------------------------------
// PROCESSORS (filters, compressor, effects) — audio in, audio out
// ---------------------------------------------------------------------------
// A builder returns { input, output, nodes, params, paramScale?, update?,
// tail? }. createProcessor wraps it with modulation, refresh and teardown.

/** One of HOT MIX's own processors (./dsp/worklet.js), told to stop with its node */
function workletNode(ctx, name, options) {
  const node = new AudioWorkletNode(ctx, name, { numberOfInputs: 1, numberOfOutputs: 1, ...options });
  node.stopProcessing = () => { try { node.port.postMessage({ stop: true }); } catch (e) { /* fine */ } };
  return node;
}

function buildFilter(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  if (BAND_TYPES.has(component.type)) return buildBand(ctx, store, component, num);
  if (usesNewEngine(ctx)) {
    // The new engine's state-variable filter: same cutoff and resonance,
    // smoother sweeps and a resonance that rounds off instead of whistling
    const filter = workletNode(ctx, 'hotmix-filter', {
      processorOptions: { mode: component.type },
      parameterData: { frequency: num('frequency'), resonance: num('resonance') },
    });
    return {
      input: filter,
      output: filter,
      nodes: [filter],
      params: { frequency: filter.parameters.get('frequency'), resonance: filter.parameters.get('resonance') },
      dispose: () => filter.stopProcessing(),
    };
  }
  const filter = ctx.createBiquadFilter();
  filter.type = component.type; // lowpass | highpass | bandpass | notch
  filter.frequency.value = num('frequency');
  filter.Q.value = num('resonance');
  return {
    input: filter,
    output: filter,
    nodes: [filter],
    params: { frequency: filter.frequency, resonance: filter.Q },
  };
}

/**
 * A bandpass or notch: written as low and high, or frequency and width (or
 * resonance), it comes down to a centre and a Q (./band.js). Those follow
 * the document through update(); a modulation on frequency moves the
 * whole band.
 */
function buildBand(ctx, store, component, num) {
  const has = (attr) => currentComponent(store, component).attributes[attr] !== undefined;
  const band = () => bandOf(component.type, has, num);
  const start = band();
  let node, frequency, q, dispose;
  if (usesNewEngine(ctx)) {
    // (a band's resonance, in the new engine's filter, is its Q)
    node = workletNode(ctx, 'hotmix-filter', {
      processorOptions: { mode: component.type },
      parameterData: { frequency: start.frequency, resonance: start.q },
    });
    frequency = node.parameters.get('frequency');
    q = node.parameters.get('resonance');
    dispose = () => node.stopProcessing();
  } else {
    node = ctx.createBiquadFilter();
    node.type = component.type;
    node.frequency.value = start.frequency;
    node.Q.value = start.q;
    frequency = node.frequency;
    q = node.Q;
  }
  return {
    input: node,
    output: node,
    nodes: [node],
    params: {},
    // A modulation of any of the band's lines moves its centre and Q
    modRoutes(attr) {
      const params = { frequency, resonance: q };
      const bases = { frequency: () => band().frequency, resonance: () => band().q };
      return bandRoutes(component.type, has, num, attr).map(r => ({
        param: params[r.param], base: bases[r.param], unit: r.unit,
        factor: () => bandRoutes(component.type, has, num, attr).find(x => x.param === r.param)?.factor ?? 0,
      }));
    },
    update() {
      const now = band();
      if (Math.abs(now.frequency - frequency.value) > 1e-6) smoothSet(ctx, frequency, now.frequency);
      if (Math.abs(now.q - q.value) > 1e-6) smoothSet(ctx, q, now.q);
    },
    ...(dispose ? { dispose } : {}),
  };
}

function buildCompressor(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = num('threshold');
  comp.ratio.value = num('ratio');
  comp.knee.value = num('knee');
  // Written in milliseconds, like every other time
  comp.attack.value = Math.min(1, Math.max(0, num('attack') / 1000));
  comp.release.value = Math.min(1, Math.max(0, num('release') / 1000));
  return {
    input: comp,
    output: comp,
    nodes: [comp],
    params: {
      threshold: comp.threshold,
      ratio: comp.ratio,
      knee: comp.knee,
      attack: comp.attack,
      release: comp.release,
    },
    paramScale: { attack: 1 / 1000, release: 1 / 1000 },
  };
}

/**
 * Wet/dry facade: one "param" that fans out to the wet and dry gains so
 * live mix updates stay a single bound attribute. Implements the subset
 * of the AudioParam interface that smoothSet/cancelAndHold use.
 */
function mixParam(wetGain, dryGain) {
  return {
    // A modulation drives both: the wet gain up, the dry gain down
    fanout: [[wetGain.gain, 1], [dryGain.gain, -1]],
    get value() { return wetGain.gain.value; },
    setValueAtTime(v, t) {
      wetGain.gain.setValueAtTime(v, t);
      dryGain.gain.setValueAtTime(1 - v, t);
    },
    setTargetAtTime(v, t, tc) {
      wetGain.gain.setTargetAtTime(v, t, tc);
      dryGain.gain.setTargetAtTime(1 - v, t, tc);
    },
    cancelScheduledValues(t) {
      wetGain.gain.cancelScheduledValues(t);
      dryGain.gain.cancelScheduledValues(t);
    },
  };
}

/** Shell for wet/dry effects: input -> dry -> output, input -> (chain) -> wet -> output */
function wetDryShell(ctx, mixPercent) {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const mix = Math.max(0, Math.min(1, mixPercent / 100));
  dry.gain.value = 1 - mix;
  wet.gain.value = mix;
  input.connect(dry);
  dry.connect(output);
  wet.connect(output);
  return { input, output, dry, wet, nodes: [input, output, dry, wet] };
}

/**
 * A node that can be regenerated in place (a reverb's impulse response, a
 * distortion's curve): the new one fades in while the old one fades out,
 * so an edit is heard without a click and the old tail rings on briefly.
 */
function swappable(ctx, input, output, make) {
  const add = (fadeIn) => {
    const node = make();
    const gain = ctx.createGain();
    input.connect(node);
    node.connect(gain);
    gain.connect(output);
    if (fadeIn) {
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(1, t + SWAP_FADE);
    }
    return { node, gain };
  };
  let current = add(false);
  return {
    swap() {
      const old = current;
      const t = ctx.currentTime;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setValueAtTime(old.gain.gain.value, t);
      old.gain.gain.linearRampToValueAtTime(0, t + SWAP_FADE);
      current = add(true);
      setTimeout(() => {
        try { input.disconnect(old.node); } catch (e) { /* fine */ }
        try { old.node.disconnect(); old.gain.disconnect(); } catch (e) { /* fine */ }
      }, (SWAP_FADE * 1000) + 60);
    },
    get node() { return current.node; },
    dispose() {
      for (const n of [current.node, current.gain]) {
        try { n.disconnect(); } catch (e) { /* fine */ }
      }
    },
  };
}

/**
 * A WaveShaper curve that clamps a control signal in -1..1 to [lo, hi]
 */
function clampCurve(lo, hi, samples = 1025) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.max(lo, Math.min(hi, x));
  }
  return curve;
}

/** Whether an attribute of a component has a live modulation */
function isModulated(store, component, attr) {
  return liveModulationsOf(store, component).some(m => m.attr === attr);
}

/** Longest delay time, in seconds (the schema's hard range) */
const MAX_DELAY = 10;

function buildDelay(ctx, store, component, scopeKey, bus) {
  const num = reader(store, component, scopeKey);
  const shell = wetDryShell(ctx, num('mix'));
  const delay = ctx.createDelay(MAX_DELAY);
  delay.delayTime.value = Math.min(MAX_DELAY, Math.max(0.001, num('time') / 1000));
  const feedbackGain = ctx.createGain();
  let cap = feedbackCap(store);
  const limitFeedback = value => Math.max(0, Math.min(cap, value));
  const feedback = limitFeedback(num('feedback') / 100);
  const nodes = [...shell.nodes, delay, feedbackGain];
  let feedbackParam = feedbackGain.gain;
  let feedbackSource = null;
  let clamp;
  if (isModulated(store, component, 'feedback')) {
    // A moving feedback must never pass its cap (the echoes would grow): the
    // value and its modulation sum in a constant source, are clamped,
    // then set the feedback gain
    feedbackSource = ctx.createConstantSource();
    feedbackSource.offset.value = feedback;
    clamp = ctx.createWaveShaper();
    clamp.curve = clampCurve(0, cap);
    feedbackGain.gain.value = 0;
    feedbackSource.connect(clamp);
    clamp.connect(feedbackGain.gain);
    feedbackSource.start();
    feedbackParam = feedbackSource.offset;
    nodes.push(feedbackSource, clamp);
  } else {
    feedbackGain.gain.value = feedback;
  }

  // `freeze on`: nothing new goes in and the echoes go round as they are
  // (a loop of their own, past the feedback and its darkening)
  const frozenNow = () => wordOf(store, component, 'freeze', scopeKey) === 'on';
  let frozen = frozenNow();
  const inGain = ctx.createGain();
  const thaw = ctx.createGain();
  const hold = ctx.createGain();
  inGain.gain.value = frozen ? 0 : 1;
  thaw.gain.value = frozen ? 0 : 1;
  hold.gain.value = frozen ? 1 : 0;
  nodes.push(inGain, thaw, hold);
  shell.input.connect(inGain);
  inGain.connect(delay);
  if (usesNewEngine(ctx)) {
    // Each repeat a little darker than the last, as a tape or analog delay
    // does, instead of identical digital copies
    const darken = ctx.createBiquadFilter();
    darken.type = 'lowpass';
    darken.frequency.value = 5200;
    darken.Q.value = -3; // no peak (Web Audio reads lowpass Q in dB)
    delay.connect(darken);
    darken.connect(feedbackGain);
    nodes.push(darken);
  } else {
    delay.connect(feedbackGain);
  }
  // A ringing delay follows master's limit as it changes, even after
  // its notes have ended (src/engine/delay-limit.js)
  const unfollow = followDelayLimit(bus, next => {
    if (next === cap) return;
    cap = next;
    if (clamp) clamp.curve = clampCurve(0, cap);
    // Replace any outstanding ramp even when the current value looks safe
    smoothSet(ctx, feedbackParam, limitFeedback(num('feedback') / 100));
  });
  feedbackGain.connect(thaw);
  thaw.connect(delay);
  delay.connect(hold);
  hold.connect(delay);
  delay.connect(shell.wet);

  return {
    input: shell.input,
    output: shell.output,
    nodes,
    params: {
      time: delay.delayTime, // NOTE: bound value is in seconds; text is ms
      feedback: feedbackParam,
      mix: mixParam(shell.wet, shell.dry),
    },
    dispose() {
      unfollow?.();
      if (feedbackSource) {
        try { feedbackSource.stop(); } catch (e) { /* fine */ }
      }
    },
    // References and expressions may bypass the parser's literal check.
    paramClamp: { feedback: limitFeedback },
    // Live param refresh needs unit conversion
    paramScale: { time: 1 / 1000, feedback: 1 / 100, mix: 1 / 100 },
    update() {
      const next = frozenNow();
      if (next === frozen) return;
      frozen = next;
      smoothSet(ctx, inGain.gain, frozen ? 0 : 1, 0.01);
      smoothSet(ctx, thaw.gain, frozen ? 0 : 1, 0.01);
      smoothSet(ctx, hold.gain, frozen ? 1 : 0, 0.01);
    },
    // Until the echoes fall below -60 dB
    tail() {
      if (frozen) return 10;
      const time = Math.min(MAX_DELAY, Math.max(0.001, num('time') / 1000));
      const feedback = Math.min(0.95, Math.max(0, num('feedback') / 100));
      const repeats = feedback > 0.001 ? Math.ceil(Math.log(0.001) / Math.log(feedback)) : 1;
      return Math.min(10, time * (repeats + 1));
    },
  };
}

/** Exponentially decaying noise impulse response */
function makeImpulseResponse(ctx, decaySeconds) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * decaySeconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.5);
    }
  }
  return buffer;
}

/** The level that puts the new reverb's tail where the classic one sat */
export const NEW_REVERB_LEVEL = 0.43;

function buildRoom(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const decayOf = () => Math.max(0.05, num('decay') / 1000);
  const shell = wetDryShell(ctx, num('mix'));
  const freezeOf = () => (wordOf(store, component, 'freeze', scopeKey) === 'on' ? 1 : 0);
  const room = workletNode(ctx, 'hotmix-reverb', {
    outputChannelCount: [2],
    parameterData: { decay: decayOf(), freeze: freezeOf() },
  });
  const level = ctx.createGain();
  level.gain.value = NEW_REVERB_LEVEL;
  shell.input.connect(room);
  room.connect(level);
  level.connect(shell.wet);
  const decayParam = room.parameters.get('decay');
  const freezeParam = room.parameters.get('freeze');
  return {
    input: shell.input,
    output: shell.output,
    nodes: [...shell.nodes, room, level],
    params: { mix: mixParam(shell.wet, shell.dry) },
    paramScale: { mix: 1 / 100 },
    // A new decay glides: the room changes size without a seam
    update() {
      const next = decayOf();
      if (Math.abs(next - decayParam.value) > 1e-6) smoothSet(ctx, decayParam, next);
      // `freeze on` glides in: the room holds what it has and takes nothing new
      const freeze = freezeOf();
      if (freezeParam && Math.abs(freeze - freezeParam.value) > 1e-6) smoothSet(ctx, freezeParam, freeze, 0.03);
    },
    tail: () => (freezeOf() ? 10 : decayOf()),
    dispose: () => room.stopProcessing(),
  };
}

function buildReverb(ctx, store, component, scopeKey) {
  if (usesNewEngine(ctx)) return buildRoom(ctx, store, component, scopeKey);
  const num = reader(store, component, scopeKey);
  const decayOf = () => Math.max(0.01, num('decay') / 1000);
  const shell = wetDryShell(ctx, num('mix'));
  let decay = decayOf();
  const room = swappable(ctx, shell.input, shell.wet, () => {
    const convolver = ctx.createConvolver();
    convolver.buffer = makeImpulseResponse(ctx, decay);
    return convolver;
  });

  return {
    input: shell.input,
    output: shell.output,
    nodes: shell.nodes,
    params: { mix: mixParam(shell.wet, shell.dry) },
    paramScale: { mix: 1 / 100 },
    // A new decay needs a new impulse response: regenerate in place
    update() {
      const next = decayOf();
      if (Math.abs(next - decay) < 1e-6) return;
      decay = next;
      room.swap();
    },
    tail: () => decay,
    dispose: () => room.dispose(),
  };
}

function distortionCurve(amount) {
  const k = amount * 4;
  const samples = 1024;
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function buildDistortion(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const shell = wetDryShell(ctx, num('mix'));
  let amount = num('amount');
  // Unity unless `amount` is modulated: then it drives the curve harder
  // or softer (the curve stays the one built for the written amount)
  const driveGain = ctx.createGain();
  driveGain.gain.value = 1;
  shell.input.connect(driveGain);
  if (usesNewEngine(ctx)) {
    // The same curve, run at four times the sample rate: heavy settings
    // stay free of the harsh aliasing a plain waveshaper adds
    const shaper = workletNode(ctx, 'hotmix-drive', { parameterData: { amount } });
    driveGain.connect(shaper);
    shaper.connect(shell.wet);
    const amountParam = shaper.parameters.get('amount');
    return {
      input: shell.input,
      output: shell.output,
      nodes: [...shell.nodes, driveGain, shaper],
      params: { mix: mixParam(shell.wet, shell.dry) },
      paramScale: { mix: 1 / 100 },
      modTargets: { amount: { param: driveGain.gain, base: () => 1 } },
      update() {
        const next = num('amount');
        if (next !== amountParam.value) smoothSet(ctx, amountParam, next);
      },
      dispose: () => shaper.stopProcessing(),
    };
  }
  const drive = swappable(ctx, driveGain, shell.wet, () => {
    const shaper = ctx.createWaveShaper();
    shaper.curve = distortionCurve(amount);
    shaper.oversample = '2x';
    return shaper;
  });

  return {
    input: shell.input,
    output: shell.output,
    nodes: [...shell.nodes, driveGain],
    params: { mix: mixParam(shell.wet, shell.dry) },
    paramScale: { mix: 1 / 100 },
    modTargets: { amount: { param: driveGain.gain, base: () => 1 } },
    // A new amount needs a new curve: regenerate in place
    update() {
      const next = num('amount');
      if (next === amount) return;
      amount = next;
      drive.swap();
    },
    dispose: () => drive.dispose(),
  };
}

function buildPan(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, num('position') / 100));
  return {
    input: panner,
    output: panner,
    nodes: [panner],
    params: { position: panner.pan },
    paramScale: { position: 1 / 100 },
  };
}

// ---------------------------------------------------------------------------
// More effects: chorus, flanger, phaser, eq and tape from the browser's own
// nodes (their every number an AudioParam, so all of them modulate), crush
// and shift from HOT MIX's own processors (./dsp/worklet.js)
// ---------------------------------------------------------------------------

/**
 * One "param" that drives several at once, each scaled: a stereo pair (the
 * left swing up while the right goes down) or a tilt (highs up, lows down).
 * The subset of the AudioParam interface that smoothSet uses; a modulation
 * fans out to each (connectTo).
 */
function linkedParam(entries) {
  const [first, firstScale] = entries[0];
  return {
    fanout: entries,
    get value() { return first.value / firstScale; },
    setValueAtTime(v, t) { for (const [p, k] of entries) p.setValueAtTime(v * k, t); },
    setTargetAtTime(v, t, tc) { for (const [p, k] of entries) p.setTargetAtTime(v * k, t, tc); },
    cancelScheduledValues(t) { for (const [p] of entries) p.cancelScheduledValues(t); },
  };
}

/** An effect's own sweep: a sine lfo at `rate` Hz, started at once */
function sweepLfo(ctx, rate) {
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = Math.max(0.001, rate);
  lfo.start(ctx.currentTime);
  return lfo;
}

/**
 * Chorus and flanger: the sound through two short delays, one heard on
 * each side, their times swept in opposite directions by one lfo.
 * `base` and `swing` are seconds (swing at depth 100); a flanger feeds
 * each delay back into itself.
 */
function buildSweptDelay(ctx, store, component, scopeKey, { base, swing, feedback = 0, spread = 0.7 }) {
  const num = reader(store, component, scopeKey);
  const shell = wetDryShell(ctx, num('mix'));
  const lfo = sweepLfo(ctx, num('rate'));
  const nodes = [...shell.nodes, lfo];
  const swings = [];
  for (const side of [-1, 1]) {
    const delay = ctx.createDelay(0.05);
    delay.delayTime.value = base;
    const amount = ctx.createGain();
    amount.gain.value = side * swing * (num('depth') / 100);
    lfo.connect(amount);
    amount.connect(delay.delayTime);
    const pan = ctx.createStereoPanner();
    pan.pan.value = side * spread;
    shell.input.connect(delay);
    delay.connect(pan);
    pan.connect(shell.wet);
    nodes.push(delay, amount, pan);
    if (feedback) {
      const back = ctx.createGain();
      back.gain.value = feedback;
      delay.connect(back);
      back.connect(delay);
      nodes.push(back);
    }
    swings.push([amount.gain, side]);
  }
  return {
    input: shell.input,
    output: shell.output,
    nodes,
    params: { rate: lfo.frequency, depth: linkedParam(swings), mix: mixParam(shell.wet, shell.dry) },
    paramScale: { depth: swing / 100, mix: 1 / 100 },
    dispose() {
      try { lfo.stop(); } catch (e) { /* fine */ }
    },
  };
}

function buildChorus(ctx, store, component, scopeKey) {
  return buildSweptDelay(ctx, store, component, scopeKey, { base: 0.014, swing: 0.008 });
}

function buildFlanger(ctx, store, component, scopeKey) {
  return buildSweptDelay(ctx, store, component, scopeKey, { base: 0.003, swing: 0.0027, feedback: 0.55, spread: 0.4 });
}

/** Cents the phaser's notches sweep either way at depth 100 */
const PHASER_SWING = 2400;

/** Phaser: four allpass stages whose centre an lfo sweeps, mixed with the dry sound */
function buildPhaser(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const shell = wetDryShell(ctx, num('mix'));
  const lfo = sweepLfo(ctx, num('rate'));
  const amount = ctx.createGain();
  amount.gain.value = PHASER_SWING * (num('depth') / 100);
  lfo.connect(amount);
  const nodes = [...shell.nodes, lfo, amount];
  let tail = shell.input;
  for (const hz of [500, 700, 900, 1100]) {
    const stage = ctx.createBiquadFilter();
    stage.type = 'allpass';
    stage.frequency.value = hz;
    stage.Q.value = 0.6;
    amount.connect(stage.detune);
    tail.connect(stage);
    tail = stage;
    nodes.push(stage);
  }
  tail.connect(shell.wet);
  return {
    input: shell.input,
    output: shell.output,
    nodes,
    params: { rate: lfo.frequency, depth: amount.gain, mix: mixParam(shell.wet, shell.dry) },
    paramScale: { depth: PHASER_SWING / 100, mix: 1 / 100 },
    dispose() {
      try { lfo.stop(); } catch (e) { /* fine */ }
    },
  };
}

/** Three bands and a tilt, in dB: shelves at 200 Hz and 4 kHz, a bell at 1 kHz */
function buildEq(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const band = (type, hz, gain, q = 0.7) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.gain.value = gain;
    return f;
  };
  const tilt = num('tilt', 0);
  const low = band('lowshelf', 200, num('low'));
  const mid = band('peaking', 1000, num('mid'));
  const high = band('highshelf', 4000, num('high'));
  const tiltLow = band('lowshelf', 1000, -tilt / 2);
  const tiltHigh = band('highshelf', 1000, tilt / 2);
  const chain = [low, mid, high, tiltLow, tiltHigh];
  for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i]);
  return {
    input: low,
    output: tiltHigh,
    nodes: chain,
    params: {
      low: low.gain,
      mid: mid.gain,
      high: high.gain,
      tilt: linkedParam([[tiltHigh.gain, 0.5], [tiltLow.gain, -0.5]]),
    },
  };
}

/** White noise, two seconds, looped: tape hiss */
const whiteBuffers = new WeakMap();
function whiteNoise(ctx) {
  let buffer = whiteBuffers.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    whiteBuffers.set(ctx, buffer);
  }
  return buffer;
}

/** A soft saturation curve: tanh, level at small signals */
function tapeCurve(samples = 2049) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = ((i * 2) / (samples - 1) - 1) * 4;
    curve[i] = Math.tanh(x);
  }
  return curve;
}

// What 100 of each tape setting is worth
const TAPE = {
  wobble: 0.003 / 100, // seconds of delay swing at 0.6 Hz: about 20 cents
  flutter: 0.00012 / 100, // at 6.5 Hz: about 8 cents
  hiss: 0.05 / 100, // noise level
  drive: 0.05, // extra drive per point of saturation
  even: 0.35, // the peak the level is evened at (tapeLevel)
};

/**
 * What the curve's sound is turned by, so tape changes the colour and not
 * the volume: a sound peaking around half of full scale keeps its level at
 * any saturation. Louder peaks are squashed, quieter ones lifted a little,
 * as a tape does. (dsp/src/synth/effects.rs tape_level is the same)
 */
export const tapeLevel = (saturation) => TAPE.even / Math.tanh(TAPE.even * (1 + TAPE.drive * Math.max(0, saturation)));

/**
 * Tape: driven into a soft curve (saturation), through a short delay whose
 * time two lfos move (a slow wobble and a fast flutter), with hiss under it
 */
function buildTape(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const input = ctx.createGain();
  const output = ctx.createGain();
  // Drive: 1, plus the saturation (a number moved by its modulations)
  // through its scale, so the written value reads as itself
  const drive = ctx.createGain();
  drive.gain.value = 1;
  const saturation = ctx.createConstantSource();
  saturation.offset.value = num('saturation');
  const driveScale = ctx.createGain();
  driveScale.gain.value = TAPE.drive;
  saturation.connect(driveScale);
  driveScale.connect(drive.gain);
  saturation.start(ctx.currentTime);
  const shaper = ctx.createWaveShaper();
  // (the curve's input runs -4..4, so it is read a quarter as hard)
  const pre = ctx.createGain();
  pre.gain.value = 0.25;
  shaper.curve = tapeCurve();
  shaper.oversample = '2x';
  // Level back where it was, for the written saturation
  const level = ctx.createGain();
  level.gain.value = tapeLevel(num('saturation'));
  const delay = ctx.createDelay(0.05);
  delay.delayTime.value = 0.008;
  const wobble = sweepLfo(ctx, 0.6);
  const flutter = sweepLfo(ctx, 6.5);
  const wobbleAmount = ctx.createGain();
  wobbleAmount.gain.value = num('wobble') * TAPE.wobble;
  const flutterAmount = ctx.createGain();
  flutterAmount.gain.value = num('flutter') * TAPE.flutter;
  wobble.connect(wobbleAmount);
  wobbleAmount.connect(delay.delayTime);
  flutter.connect(flutterAmount);
  flutterAmount.connect(delay.delayTime);
  const noise = ctx.createBufferSource();
  noise.buffer = whiteNoise(ctx);
  noise.loop = true;
  const hissTone = ctx.createBiquadFilter();
  hissTone.type = 'highpass';
  hissTone.frequency.value = 1500;
  const hiss = ctx.createGain();
  hiss.gain.value = num('hiss') * TAPE.hiss;
  noise.connect(hissTone);
  hissTone.connect(hiss);
  hiss.connect(output);
  noise.start(ctx.currentTime);

  input.connect(drive);
  drive.connect(pre);
  pre.connect(shaper);
  shaper.connect(level);
  level.connect(delay);
  delay.connect(output);
  const sources = [saturation, wobble, flutter, noise];
  return {
    input,
    output,
    nodes: [input, output, drive, driveScale, pre, shaper, level, delay, wobbleAmount, flutterAmount, hissTone, hiss, ...sources],
    params: {
      wobble: wobbleAmount.gain,
      flutter: flutterAmount.gain,
      hiss: hiss.gain,
      saturation: saturation.offset,
    },
    paramScale: { wobble: TAPE.wobble, flutter: TAPE.flutter, hiss: TAPE.hiss },
    update() {
      const target = tapeLevel(num('saturation'));
      if (Math.abs(target - level.gain.value) > 1e-6) smoothSet(ctx, level.gain, target);
    },
    dispose() {
      for (const source of sources) {
        try { source.stop(); } catch (e) { /* fine */ }
      }
    },
  };
}

/** A curve that rounds a signal to `bits` (the crusher where the worklet isn't) */
function crushCurve(bits, samples = 4096) {
  const curve = new Float32Array(samples);
  const steps = Math.pow(2, Math.max(1, bits) - 1);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.round(x * steps) / steps;
  }
  return curve;
}

/**
 * Crush: each sample held for as long as `rate` says and rounded to
 * `bits`, in HOT MIX's own processor. Where the worklet isn't loaded, the
 * bits alone, by a waveshaper.
 */
function buildCrush(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const shell = wetDryShell(ctx, num('mix'));
  if (workletLoaded(ctx)) {
    const crusher = workletNode(ctx, 'hotmix-crush', {
      parameterData: { bits: num('bits'), rate: num('rate') },
    });
    shell.input.connect(crusher);
    crusher.connect(shell.wet);
    return {
      input: shell.input,
      output: shell.output,
      nodes: [...shell.nodes, crusher],
      params: {
        bits: crusher.parameters.get('bits'),
        rate: crusher.parameters.get('rate'),
        mix: mixParam(shell.wet, shell.dry),
      },
      paramScale: { mix: 1 / 100 },
      dispose: () => crusher.stopProcessing(),
    };
  }
  let bits = num('bits');
  const shaper = swappable(ctx, shell.input, shell.wet, () => {
    const node = ctx.createWaveShaper();
    node.curve = crushCurve(bits);
    return node;
  });
  return {
    input: shell.input,
    output: shell.output,
    nodes: shell.nodes,
    params: { mix: mixParam(shell.wet, shell.dry) },
    paramScale: { mix: 1 / 100 },
    update() {
      const next = num('bits');
      if (next === bits) return;
      bits = next;
      shaper.swap();
    },
    dispose: () => shaper.dispose(),
  };
}

/**
 * Shift: the pitch moved by `pitch` cents in HOT MIX's own processor (two
 * crossfaded read heads on a short delay line). Where the worklet isn't
 * loaded, only the dry sound is heard.
 */
function buildShift(ctx, store, component, scopeKey) {
  const num = reader(store, component, scopeKey);
  const shell = wetDryShell(ctx, num('mix'));
  if (!workletLoaded(ctx)) {
    return { input: shell.input, output: shell.output, nodes: shell.nodes,
      params: { mix: mixParam(shell.wet, shell.dry) }, paramScale: { mix: 1 / 100 } };
  }
  const shifter = workletNode(ctx, 'hotmix-shift', { parameterData: { pitch: num('pitch') } });
  shell.input.connect(shifter);
  shifter.connect(shell.wet);
  return {
    input: shell.input,
    output: shell.output,
    nodes: [...shell.nodes, shifter],
    params: { pitch: shifter.parameters.get('pitch'), mix: mixParam(shell.wet, shell.dry) },
    paramScale: { mix: 1 / 100 },
    dispose: () => shifter.stopProcessing(),
  };
}

/** Effects that are HOT MIX's own processors whatever the engine (no browser node does them) */
const WORKLET_EFFECTS = new Set(['crush', 'shift']);

const PROCESSOR_BUILDERS = {
  lowpass: buildFilter,
  highpass: buildFilter,
  bandpass: buildFilter,
  notch: buildFilter,
  compressor: buildCompressor,
  delay: buildDelay,
  reverb: buildReverb,
  distortion: buildDistortion,
  pan: buildPan,
  chorus: buildChorus,
  flanger: buildFlanger,
  phaser: buildPhaser,
  eq: buildEq,
  tape: buildTape,
  crush: buildCrush,
  shift: buildShift,
};

export function createModulator(ctx, store, component, scopeKey, env = {}, seen = new Set()) {
  const build = MODULATOR_BUILDERS[component.type];
  if (!build) {
    console.warn(`No modulator builder for component type "${component.type}"`);
    return null;
  }
  const core = withSlew(ctx, store, component, scopeKey, env, build(ctx, store, component, scopeKey, env));
  return assembleModulator(ctx, store, component, scopeKey, env, seen, core);
}

/**
 * What a built processor can't follow live: its type and its modulation
 * wiring. When this changes the processor must be built again.
 */
export function processorSignature(component, store = null, ctx = null) {
  if (!component) return '';
  let engine = ctx && usesNewEngine(ctx) ? 'new' : 'classic';
  // (built again once the worklet is in, whichever engine is chosen)
  if (ctx && WORKLET_EFFECTS.has(component.type) && workletLoaded(ctx)) engine += '+own';
  const mods = store
    ? liveModulationsOf(store, component).map(({ attr, ref }) => `${attr}<${ref.value}*${amountKey(ref)}`)
    : [];
  return [component.type, component.name, engine, ...mods].join('|');
}

/**
 * Build a processor: audio in, audio out, with any modulation written
 * under its attributes (an LFO breathing a filter's cutoff, an envelope
 * sweeping it per note, velocity opening it). `when` starts the
 * modulators; `env` is the note it plays in (none on master).
 *
 * The result: { input, output, params, signature, refresh(), release(when),
 * stop(at), tail(), dispose() }.
 */
export function createProcessor(ctx, store, component, scopeKey, { when = ctx.currentTime, env = {}, bus } = {}) {
  const build = PROCESSOR_BUILDERS[component.type];
  if (!build) {
    console.warn(`No processor builder for component type "${component.type}"`);
    return null;
  }
  const built = build(ctx, store, component, scopeKey, bus);
  const modulators = [];

  for (const { attr, ref, unit } of liveModulationsOf(store, component)) {
    // A line that moves more than one param (a band's edge: its centre and Q)
    if (built.modRoutes) {
      const routes = built.modRoutes(attr);
      if (!routes.length) continue;
      const modulator = createModulatorFor(ctx, store, ref.value, scopeKey, env);
      if (!modulator) continue;
      for (const r of routes) {
        modulator.connect(r.param, r.unit, r.base, when, () => amountOf(store, ref, scopeKey) * r.factor());
      }
      modulators.push(modulator);
      continue;
    }
    const special = built.modTargets?.[attr];
    const param = special ? special.param : built.params?.[attr];
    if (!param) continue;
    const modulator = createModulatorFor(ctx, store, ref.value, scopeKey, env);
    if (!modulator) continue;
    const scale = special ? 1 : (built.paramScale?.[attr] ?? 1);
    const baseOf = special
      ? special.base
      : () => resolveNumeric(store, currentComponent(store, component).attributes[attr],
        scopeKey, schemaDefault(component.type, attr)) * scale;
    // A change in the attribute's own units is scaled to the param's
    const unitScale = isRelativeUnit(unit) ? 1 : scale;
    modulator.connect(param, unit, baseOf, when, () => amountOf(store, ref, scopeKey) * unitScale);
    modulators.push(modulator);
  }

  const processor = {
    ...built,
    modulators,
    signature: processorSignature(component, store, ctx),
    /** Follow the document: glide params, regenerate what can't glide */
    refresh() {
      const now = currentComponent(store, component);
      for (const [attrName, param] of Object.entries(built.params || {})) {
        const scale = built.paramScale?.[attrName] ?? 1;
        const raw = resolveNumeric(store, now.attributes[attrName], scopeKey, param.value / scale);
        const clamp = built.paramClamp?.[attrName];
        const target = clamp ? clamp(raw * scale) : raw * scale;
        if (Math.abs(target - param.value) > 1e-6) smoothSet(ctx, param, target);
      }
      if (built.update) built.update();
      for (const modulator of modulators) modulator.refresh();
    },
    retrigger(at) {
      for (const modulator of modulators) modulator.retrigger(at);
    },
    release(at) {
      for (const modulator of modulators) modulator.release(at);
    },
    stop(at) {
      for (const modulator of modulators) modulator.stop(at);
    },
    tail() {
      return built.tail ? built.tail() : 0;
    },
    dispose() {
      for (const modulator of modulators) modulator.dispose();
      if (built.dispose) built.dispose();
      for (const node of built.nodes || []) {
        try { node.disconnect(); } catch (e) { /* already disconnected */ }
      }
    },
  };
  return processor;
}

export function roleOf(componentType) {
  return COMPONENT_SCHEMAS[componentType]?.role || null;
}

/** Whether a processor type rings on after its input stops (delay, reverb) */
export function ringsOut(componentType) {
  return !!COMPONENT_SCHEMAS[componentType]?.ringsOut;
}

// Match dsp/src/limiter.rs. The engine pre-rolls a replacement chain.
const LIMITER_LOOKAHEAD = 0.005;

/** Which limiter the chain holds: the engine rebuilds when this changes */
export function limiterSignature(ctx) {
  return usesNewEngine(ctx) ? 'limiter|worklet' : 'limiter|classic';
}

/**
 * The output limiter (`limiter on` under master). With HOT MIX's own
 * processors loaded: a stereo-linked limiter that looks 5 ms ahead, so no
 * sample leaves above -1 dBFS (after Corey Bricker's ccd6fbc). Otherwise
 * (the classic engine, or while loading): a fast, hard-kneed compressor
 * that only acts near full scale.
 */
export function createLimiter(ctx) {
  if (usesNewEngine(ctx)) {
    const limiter = workletNode(ctx, 'hotmix-limiter', { outputChannelCount: [2] });
    return {
      input: limiter,
      output: limiter,
      params: {},
      signature: 'limiter',
      latency: LIMITER_LOOKAHEAD,
      refresh() {},
      retrigger() {},
      release() {},
      stop() {},
      tail: () => 0,
      dispose() {
        limiter.stopProcessing();
        try { limiter.disconnect(); } catch (e) { /* fine */ }
      },
    };
  }
  const threshold = -2;
  const ratio = 20;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = threshold;
  comp.knee.value = 0;
  comp.ratio.value = ratio;
  comp.attack.value = 0.002;
  comp.release.value = 0.1;
  // Browsers add makeup gain of (1 / full-range gain)^0.6; take it back
  // out so playing below the threshold is left exactly as it was
  const fullRangeGain = Math.pow(10, (threshold - threshold / ratio) / 20);
  const unity = ctx.createGain();
  unity.gain.value = Math.pow(fullRangeGain, 0.6);
  comp.connect(unity);
  return {
    input: comp,
    output: unity,
    params: {},
    signature: 'limiter',
    latency: 0.006, // the compressor's lookahead
    refresh() {},
    retrigger() {},
    release() {},
    stop() {},
    tail: () => 0,
    dispose() {
      for (const node of [comp, unity]) {
        try { node.disconnect(); } catch (e) { /* fine */ }
      }
    },
  };
}
