/**
 * Routing (CL-60): send, into, mix and feedback.
 *
 * Unwritten, every note goes the way it always has: into the bus, then
 * master's compressor, filters, effects and limiter. Written:
 *
 *   oscillator / instrument / track --into--> mix --into--> mix ... --> master
 *                                  \--send N%--> effect or mix
 *   mix --feedback N%--> [gate, one block of delay, soft limit] --> itself or a mix upstream
 *   (the gate follows the target's input: once the sound stops, the loop dies away)
 *
 * A mix is heard through its own compressor, filters and effects, then its
 * volume. A send's effect, and a mix that goes into nothing, play into the
 * head of master's chain, so master still finishes the sound.
 *
 * The engine keeps one permanent input per destination (`mix:drums`,
 * `send:echo`) that voices connect to; the graph behind them is rebuilt
 * with master's chain when its structure changes, and crossfaded the same
 * way. Values (a mix's volume, a send's share, feedback) follow the
 * document live.
 */
import { createProcessor, createModulatorFor, processorSignature, roleOf, currentComponent } from './component-factory.js';
import { modulationRefs, amountOf, amountKey } from './modulation.js';
import { resolveNumeric } from './resolve.js';
import { smoothSet } from './param.js';
import { ComponentRole } from '../dsl/schemas.js';

// Feedback never passes this, however it is written, and its loop runs
// through a soft limit: a loop gain past 1 (a distortion inside it) only
// saturates, it can't grow
export const MAX_FEEDBACK = 0.95;

// And it dies away once the sound stops: a gate follows what goes into the
// mix the loop returns to (not the loop's own return). Its level is the
// mean square of that input, smoothed by a lowpass at FOLLOW_HZ; feedback
// is full while the input is above about -50 dB (mean square 1e-5) and
// falls with it below, so even a loop that would sustain itself (a
// distortion at 100 inside it) goes quiet within a fraction of a second
export const FOLLOW_HZ = 20;
export const GATE_SENSITIVITY = 1e5;

/** The gate's opening for a smoothed mean square: 0..1 */
export function gateOpening(meanSquare) {
  return Math.max(0, Math.min(1, meanSquare * GATE_SENSITIVITY));
}

/** A stored value without its { value, modulation } wrapper */
function bare(raw) {
  return raw && typeof raw === 'object' && !Array.isArray(raw) && !raw.type && 'value' in raw ? raw.value : raw;
}

/** The name a reference (or a plain name written before its component) gives */
export function refName(raw) {
  const v = bare(raw);
  if (v && typeof v === 'object') return typeof v.value === 'string' ? v.value : null;
  return typeof v === 'string' ? v : null;
}

/** `send` lines as [{ name, amount (stored), mix }], the last for a name winning */
export function sendsOf(raw) {
  const v = bare(raw);
  const list = (Array.isArray(v) ? v : v ? [v] : [])
    .filter(r => r && typeof r === 'object' && r.type === 'component_ref' && r.amount !== undefined);
  return list.map(r => ({ name: r.value, amount: r.amount, mix: r.componentType === 'mix' }));
}

/** A share (0..1) from a stored amount in percent */
export function shareOf(store, amount, scopeKey = null) {
  const n = resolveNumeric(store, amount, scopeKey, 0);
  return Math.max(0, Math.min(1, n / 100));
}

/** The permanent input a destination is reached through */
export function routeKey(name, isMix) {
  return `${isMix ? 'mix' : 'send'}:${name}`;
}

function isMixName(store, name) {
  return store.getComponent(name)?.type === 'mix';
}

/**
 * Where one oscillator of a voice goes: its own `into` and `send` lines,
 * else its instrument's, else its track's (`patchRouting`: { into, sends }
 * with plain numbers). A send to the same name nearer the oscillator wins.
 * Returns { into: name|null, sends: [{ name, amount, mix }] }.
 */
export function oscillatorRouting(store, component, instrumentScope = null, patchRouting = null) {
  const instrument = instrumentScope ? store.components?.triggers?.[instrumentScope]?.attributes : null;
  const ownInto = refName(component?.attributes?.into);
  const instrumentInto = refName(instrument?.into);
  const into = [ownInto, instrumentInto, patchRouting?.into].find(n => n && isMixName(store, n)) || null;
  const sends = new Map();
  for (const send of patchRouting?.sends ?? []) {
    if (store.getComponent(send.name)) sends.set(send.name, { name: send.name, amount: send.amount, mix: isMixName(store, send.name) });
  }
  for (const send of sendsOf(instrument?.send)) sends.set(send.name, send);
  for (const send of sendsOf(component?.attributes?.send)) sends.set(send.name, send);
  return { into, sends: [...sends.values()] };
}

/**
 * Whether any oscillator of a voice is routed (so it plays on browser
 * nodes, which can go somewhere other than the bus)
 */
export function routesVoice(store, components, instrumentScope = null, patchRouting = null) {
  for (const osc of Object.values(components?.oscillators || {})) {
    const route = oscillatorRouting(store, osc, instrumentScope, patchRouting);
    if (route.into || route.sends.length) return true;
  }
  return false;
}

/**
 * Where a note the synth engine plays goes, when it is routed (CL-91): the
 * one route every oscillator it sounds shares (an oscillator at volume 0,
 * which only drives others, goes along with them). The synth renders the
 * whole note into one output, so the engine gives each route a synth of
 * its own, whose output goes into the mix and to the sends.
 *
 * `oscs`: the oscillators the note sounds. Returns null when nothing is
 * routed, false when its oscillators go different ways (browser nodes play
 * it, as before), or { key, into, sends: [{ name, mix }], share(store, name) }.
 */
export function synthRoute(store, oscs, instrumentScope = null, patchRouting = null, scopeKey = null) {
  const level = (osc) => resolveNumeric(store, currentComponent(store, osc).attributes?.volume, scopeKey, 50);
  const audible = oscs.filter(osc => level(osc) !== 0);
  const routes = (audible.length ? audible : oscs).map(osc => ({ osc, ...oscillatorRouting(store, osc, instrumentScope, patchRouting) }));
  if (!routes.length || routes.every(r => !r.into && !r.sends.length)) return null;
  const shares = (r) => r.sends.map(s => `${s.name}:${s.mix ? 'mix' : 'send'}:${shareOf(store, s.amount, scopeKey)}`).sort().join(',');
  const first = routes[0];
  if (routes.some(r => r.into !== first.into || shares(r) !== shares(first))) return false;
  const lead = first.osc.name;
  return {
    // (whose lines set it, so notes of two instruments that send different
    // amounts don't share a synth)
    key: `into:${first.into ?? ''}|${first.sends.map(s => `${s.name}:${s.mix ? 'mix' : 'send'}`).sort().join(',')}`
      + `|${instrumentScope ?? ''}|${JSON.stringify(patchRouting ?? null)}|${lead}`,
    into: first.into,
    sends: first.sends.map(({ name, mix }) => ({ name, mix })),
    // A send's share now, re-read from the document as it changes
    share(now, name) {
      const osc = now.getComponent(lead) ?? first.osc;
      const send = oscillatorRouting(now, osc, instrumentScope, patchRouting).sends.find(x => x.name === name);
      return shareOf(now, send ? send.amount : 0, scopeKey);
    },
  };
}

/** Every mix in the document, at the margin or inside an instrument */
export function mixesOf(store) {
  const mixes = [];
  for (const [name, info] of store.nameRegistry ?? []) {
    if (info.type !== 'mix') continue;
    const component = store.getComponent(name);
    if (component) mixes.push({ name, component, scopeKey: info.scopeKey ?? null });
  }
  return mixes;
}

/** The processors a mix runs, in order: compressor, filters, effects */
function mixProcessors(store, component) {
  const attrs = component.attributes || {};
  const names = [refName(attrs.compressor)];
  for (const attr of ['filter', 'effect']) {
    const v = bare(attrs[attr]);
    for (const item of Array.isArray(v) ? v : [v]) names.push(refName(item));
  }
  return names.filter(Boolean).map(name => store.getComponent(name))
    .filter(c => c && roleOf(c.type) === ComponentRole.PROCESSOR);
}

/** A mix's feedback line: { to: name, amount } or null */
function feedbackOf(component) {
  const v = bare(component.attributes?.feedback);
  if (!v || typeof v !== 'object' || v.type !== 'feedback') return null;
  return { to: v.to || component.name, amount: v.amount };
}

/** Effects something sends to (the parser lists them, tracks' sends too) */
function sendTargetsOf(store) {
  const names = new Set(store.sendTargets ?? []);
  // (a store not made by the parser: read the components' own lines)
  for (const [name, info] of store.nameRegistry ?? []) {
    if (info.type === 'variable') continue;
    for (const send of sendsOf(store.getComponent(name)?.attributes?.send)) if (!send.mix) names.add(send.name);
  }
  for (const [key, trigger] of Object.entries(store.components?.triggers ?? {})) {
    if (key.startsWith('instrument_')) for (const send of sendsOf(trigger.attributes?.send)) if (!send.mix) names.add(send.name);
  }
  return [...names].filter(name => {
    const c = store.getComponent(name);
    return c && roleOf(c.type) === ComponentRole.PROCESSOR;
  });
}

/** Volume modulations of a mix (a tremolo on the mix) */
function volumeModulations(store, component) {
  return modulationRefs(store, component.attributes?.volume).filter(ref => ref.componentType);
}

/** What the routing graph is made of; a change means building it again */
export function routingSignature(store, ctx = null) {
  const parts = [];
  const mixNames = new Set(mixesOf(store).map(m => m.name));
  for (const { name, component } of mixesOf(store)) {
    const procs = mixProcessors(store, component).map(c => processorSignature(c, store, ctx));
    const into = refName(component.attributes?.into);
    const sends = sendsOf(component.attributes?.send).map(s => s.name);
    const fb = feedbackOf(component);
    const mods = volumeModulations(store, component).map(m => `${m.value}*${amountKey(m)}`);
    parts.push(`mix ${name}[${procs.join(' > ')}]>${mixNames.has(into) ? into : ''}` +
      `${sends.length ? ` send ${sends.join(',')}` : ''}${fb ? ` fb>${fb.to}` : ''}${mods.length ? ` vol<${mods.join(',')}` : ''}`);
  }
  for (const name of sendTargetsOf(store)) {
    parts.push(`send ${processorSignature(store.getComponent(name), store, ctx)}`);
  }
  return parts.join('; ');
}

/** x squared over -1..1 (a waveshaper clamps louder input to 1) */
function squareCurve(samples = 4097) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = x * x;
  }
  return curve;
}

/**
 * A soft limit for the feedback path: tanh, so it saturates, never grows.
 * Its slope is 1 at silence (never more), so with feedback under 100 a
 * loop with nothing loud in it dies away once its input stops.
 */
export function softLimitCurve(samples = 1025) {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x);
  }
  return curve;
}

/**
 * Build the routing graph into `head` (the start of master's chain).
 * `input(key)` gives the permanent input for `mix:<name>` or `send:<name>`;
 * `env` is what a modulator on the master side may read.
 */
export function buildRouting(ctx, store, { head, input, env = {}, when = ctx.currentTime } = {}) {
  const processors = [];  // { name, processor }
  const modulators = [];
  const nodes = [];
  const inputs = [];      // [permanent input, inner node]: undone at dispose
  const live = [];        // () => void: follow the document
  const gain = (value = 1) => {
    const node = ctx.createGain();
    node.gain.value = value;
    nodes.push(node);
    return node;
  };
  const attach = (key, inner) => {
    const from = input(key);
    from.connect(inner);
    inputs.push([from, inner]);
  };

  // A return for each effect something sends to
  const sendInners = new Map();
  for (const name of sendTargetsOf(store)) {
    const component = store.getComponent(name);
    const processor = createProcessor(ctx, store, component, null, { when, env });
    if (!processor) continue;
    const inner = gain();
    attach(routeKey(name, false), inner);
    inner.connect(processor.input);
    processor.output.connect(head);
    processors.push({ name, processor });
    sendInners.set(name, inner);
  }

  // Each mix: input (everything but feedback) -> inner -> its processors
  // -> volume (out). Feedback returns to inner, so the gate hears only
  // what comes from outside the loop.
  const mixes = new Map();
  for (const { name, component, scopeKey } of mixesOf(store)) {
    const input = gain();
    const inner = gain();
    attach(routeKey(name, true), input);
    input.connect(inner);
    let tail = inner;
    for (const c of mixProcessors(store, component)) {
      const processor = createProcessor(ctx, store, c, scopeKey, { when, env });
      if (!processor) continue;
      tail.connect(processor.input);
      tail = processor.output;
      processors.push({ name: c.name, processor, mix: name });
    }
    const volumeOf = () => Math.max(0, resolveNumeric(store, mixAttr(store, name, 'volume'), scopeKey, 100) / 100);
    const out = gain(volumeOf());
    tail.connect(out);
    live.push(() => smoothSet(ctx, out.gain, volumeOf()));
    for (const mod of volumeModulations(store, component)) {
      const modulator = createModulatorFor(ctx, store, mod.value, scopeKey, env);
      if (!modulator) continue;
      modulator.connect(out.gain, 'percentage', volumeOf, when, () => amountOf(store, mod, scopeKey));
      modulators.push(modulator);
    }
    mixes.set(name, { input, inner, out, component, scopeKey });
  }

  // Where each mix goes: into another mix or master; its sends; feedback
  for (const [name, mix] of mixes) {
    const into = refName(mix.component.attributes?.into);
    mix.out.connect(mixes.get(into)?.input ?? head);
    for (const send of sendsOf(mix.component.attributes?.send)) {
      const target = send.mix ? mixes.get(send.name)?.input : sendInners.get(send.name);
      if (!target) continue;
      const shareOfNow = () => shareOf(store, findSend(store, name, send.name)?.amount ?? 0, mix.scopeKey);
      const share = gain(shareOfNow());
      mix.out.connect(share);
      share.connect(target);
      live.push(() => smoothSet(ctx, share.gain, shareOfNow()));
    }
    const fb = feedbackOf(mix.component);
    const target = fb && mixes.get(fb.to);
    if (target) {
      // out -> amount -> gate -> one block of delay (a loop needs one) -> soft limit -> upstream
      const amountNow = () => {
        const now = feedbackOf(currentMix(store, name) ?? mix.component);
        return Math.min(MAX_FEEDBACK, shareOf(store, now?.amount ?? 0, mix.scopeKey));
      };
      const amount = gain(amountNow());
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0; // a loop is held to one render block (128 samples)
      const limit = ctx.createWaveShaper();
      limit.curve = softLimitCurve();
      nodes.push(delay, limit);
      mix.out.connect(amount);
      // The gate: input -> square -> lowpass -> x sensitivity -> 0..1
      // drives the gain after the amount (0 unless the input is sounding)
      const gate = gain(0);
      const square = ctx.createWaveShaper();
      square.curve = squareCurve();
      const follow = ctx.createBiquadFilter();
      follow.type = 'lowpass';
      follow.frequency.value = FOLLOW_HZ;
      follow.Q.value = 0;
      const sensitivity = gain(GATE_SENSITIVITY);
      const opening = ctx.createWaveShaper();
      opening.curve = new Float32Array([0, 0, 1]); // below 0: shut; past 1: open
      nodes.push(square, follow, opening);
      target.input.connect(square);
      square.connect(follow);
      follow.connect(sensitivity);
      sensitivity.connect(opening);
      opening.connect(gate.gain);
      amount.connect(gate);
      gate.connect(delay);
      delay.connect(limit);
      limit.connect(target.inner);
      live.push(() => smoothSet(ctx, amount.gain, amountNow()));
    }
  }

  return {
    processors,
    modulators,
    /** Follow the document: processors, mix volumes, shares, feedback */
    refresh() {
      for (const { processor } of processors) processor.refresh();
      for (const modulator of modulators) modulator.refresh?.();
      for (const fn of live) fn();
    },
    dispose() {
      for (const [from, inner] of inputs) {
        try { from.disconnect(inner); } catch (e) { /* fine */ }
      }
      for (const { processor } of processors) processor.dispose();
      for (const modulator of modulators) modulator.dispose();
      for (const node of nodes) {
        try { node.disconnect(); } catch (e) { /* fine */ }
      }
    },
  };
}

/** The mix as the document has it now (the store's maps are replaced on every edit) */
function currentMix(store, name) {
  const c = store.getComponent(name);
  return c?.type === 'mix' ? c : null;
}

function mixAttr(store, name, attr) {
  return currentMix(store, name)?.attributes?.[attr];
}

function findSend(store, mixName, target) {
  return sendsOf(mixAttr(store, mixName, 'send')).find(s => s.name === target);
}
