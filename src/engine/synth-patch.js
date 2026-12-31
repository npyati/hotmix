/**
 * The synth engine's patch builder: what a note sounds like, read from the
 * document the way voice.js reads it, as the plain patch the Rust synth
 * takes (dsp/PATCH.md).
 *
 * A patch is one sound: the oscillators a note of one part, play and key
 * section sounds, their filters, and every modulator their modulations
 * use. The values a note reads as it starts (octave, envelope times,
 * unison count, moved by velocity or key) go with the note as overrides.
 *
 * Returns null when the synth can't play the note as voice.js would yet,
 * and the note is played by browser nodes as before:
 *  - an oscillator's `filter` names something other than a filter
 *  - more oscillators, unison copies, modulators or routes than it holds
 *  - no oscillator sounds for this note
 *  - an oscillator plays `wave harmonics` or `wave shape` (a PeriodicWave)
 *  - an oscillator has effects of its own (`effect` under it) the synth
 *    hasn't got, or whose settings are modulated; the rest it runs
 *    per note (dsp/src/synth/effects.rs), and a
 *    delay or reverb (and what follows) is where the synth plays into when
 *    `note.chained` says so (osc-effects.js, synth-split.js)
 *  - more than three such effects on one oscillator, or four on a note
 *
 * `note.only` (a Set of oscillator names) keeps just those: a note whose
 * oscillators go different ways plays on several synths (synth-split.js).
 *
 * An oscillator named under another's pitch or detune (FM), volume (ring)
 * or `sync` is a route from that oscillator, which the synth reads every
 * sample (dsp/src/synth/audio.rs). One that doesn't sound in this note
 * (another part or play) drives nothing.
 */
import { resolveAttr, resolveNumeric } from './resolve.js';
import { bandOf, bandRoutes } from './band.js';
import { COMPONENT_SCHEMAS, ComponentRole, OSCILLATOR_SOURCES, textRange } from '../dsl/schemas.js';
import {
  modulationRefs, amountOf, controlValue, isBuiltInSource, isExternalSource, stepSeconds, stepValues,
} from './modulation.js';
import {
  currentComponent, liveModulationsOf, noteInfo, noteValue, roleOf, schemaDefault,
} from './component-factory.js';
import { envelopeOf, playGroupOf, sampleOf } from './voice.js';
import { readWave } from '../dsl/wave-shape.js';
import { oscillatorEffects, splitEffects } from './osc-effects.js';
import { SYNTH_MAX_FX, effectSettings } from './dsp/patch-format.js';

/** Effects of their own one note's oscillators hold together (dsp/src/synth/effects.rs VOICE_FX) */
export const VOICE_FX = 4;

/**
 * One of an oscillator's own per-note effects as the synth runs it, or
 * null when it can't yet: a kind it hasn't got, or one whose settings are
 * modulated
 */
function ownEffect(store, effect, scopeKey, num) {
  const attrs = currentComponent(store, effect).attributes || {};
  if (Object.values(attrs).some(v => modulationRefs(store, v).length)) return null;
  // (a setting with no default of its own says what it is while unset)
  const n = (attr) => num(effect, attr) ?? COMPONENT_SCHEMAS[effect.type].attributes[attr].unset;
  switch (effect.type) {
    case 'distortion': return { kind: 'distortion', amount: n('amount'), mix: n('mix') };
    case 'pan': return { kind: 'pan', position: Math.max(-100, Math.min(100, n('position'))) };
    case 'crush': return { kind: 'crush', bits: n('bits'), rate: n('rate'), mix: n('mix') };
    default: {
      const settings = effectSettings(effect.type);
      if (settings) return { kind: effect.type, ...Object.fromEntries(settings.map(name => [name, n(name)])) };
      if (!FILTER_TYPES.has(effect.type)) return null;
      const band = bandOf(effect.type, (attr) => attrs[attr] !== undefined, (attr) => n(attr));
      return { kind: 'filter', mode: effect.type, cutoff: band.frequency, resonance: band.q };
    }
  }
}

/** What the synth holds (dsp/src/synth/patch.rs) */
export const LIMITS = { oscillators: 8, unison: 8, modulators: 16, routes: 32 };
const FILTER_TYPES = new Set(['lowpass', 'highpass', 'bandpass', 'notch']);
const MODULATOR_TYPES = new Set(['lfo', 'noise', 'envelope', 'random', 'steps']);
/** The new engine's oscillator drift (voice.js DRIFT_CENTS) */
export const DRIFT_CENTS = 3;

/**
 * The oscillators a note sounds, as voice.js start() picks them: those
 * that play in this part and, for the chord, follow this note's play
 */
export function oscillatorsFor(store, components, scopeKey, part, playGroup) {
  const chosen = [];
  for (const osc of Object.values(components.oscillators || {})) {
    const plays = resolveAttr(store, osc.attributes.part, scopeKey).value || 'both';
    if (plays !== 'both' && plays !== part) continue;
    if (part === 'chord' && playGroupOf(store, osc, scopeKey) !== playGroup) continue;
    chosen.push(osc);
  }
  return chosen;
}

/** The processor an oscillator's `filter` names, or null */
function filterOf(store, osc, scopeKey) {
  const ref = resolveAttr(store, osc.attributes.filter, scopeKey).value;
  const name = ref && typeof ref === 'object' ? ref.value : ref;
  const component = typeof name === 'string' ? store.getComponent(name) : null;
  return component && roleOf(component.type) === ComponentRole.PROCESSOR ? component : null;
}

/**
 * The patch for one note, and its overrides.
 *
 * `note`: { store, components, scopeKey, keyScope, instrumentScope, part,
 * playGroup, env, when }, as voice.js has them. Returns { patch, overrides }
 * or null (see above).
 */
export function buildPatch(note) {
  const { store, components, scopeKey, keyScope = null, instrumentScope = null, part = 'chord', playGroup = '' } = note;
  // (a note split between synths, CL-46: only some of its oscillators)
  const only = note.only || null;
  const oscs = oscillatorsFor(store, components, scopeKey, part, playGroup).filter(o => !only || only.has(o.name));
  // Oscillators whose delay or reverb the synth's output goes through
  const chained = note.chained || null;
  if (oscs.length === 0 || oscs.length > LIMITS.oscillators) return null;
  const info = noteInfo(note.env || {}, note.when ?? 0);

  const modulators = [];
  const routes = [];
  const indexOf = new Map(); // modulator name -> index
  let unsupported = false;

  const num = (component, attr) => resolveNumeric(store, currentComponent(store, component).attributes[attr],
    scopeKey, schemaDefault(component.type, attr));

  /** A modulator's index, adding it (and the modulators its own rate and depth use) */
  const modulatorFor = (name, seen = new Set()) => {
    if (indexOf.has(name)) return indexOf.get(name);
    if (seen.has(name)) return null; // a loop: the editor reports it
    let entry;
    let component = null;
    if (isBuiltInSource(name, store)) {
      // (a controller's knob or pad, cc74 or pad3, and a phone's tilt are read directly)
      entry = isExternalSource(name) ? { kind: 'control', source: name } : { kind: name };
    } else {
      component = store.getComponent(name);
      if (!component || !MODULATOR_TYPES.has(component.type)) return null;
      // Read as the note starts, with their modulations
      const at = (attr) => noteValue(store, component, attr, scopeKey, info) || 0;
      const word = (attr) => resolveAttr(store, currentComponent(store, component).attributes[attr], scopeKey).value;
      const slew = at('slew') / 1000;
      if (component.type === 'lfo') {
        const wave = word('wave') || schemaDefault('lfo', 'wave');
        entry = {
          kind: 'lfo', wave, rate: Math.max(0.01, num(component, 'rate')), depth: num(component, 'depth'),
          phase: at('phase') / 360, free: word('retrigger') === 'off', slew,
        };
      } else if (component.type === 'noise' || component.type === 'random') {
        entry = { kind: component.type, rate: Math.max(0.01, num(component, 'rate')), depth: num(component, 'depth'), slew };
      } else if (component.type === 'steps') {
        const now = currentComponent(store, component);
        entry = {
          kind: 'steps',
          // (the synth counts steps a second, at master tempo now)
          rate: 1 / stepSeconds(store, now, scopeKey, at('rate')),
          depth: num(component, 'depth'),
          values: stepValues(store, now, scopeKey),
          slew,
        };
      } else {
        entry = {
          kind: 'envelope',
          attack: at('attack') / 1000,
          decay: at('decay') / 1000,
          sustain: at('sustain') / 100,
          release: at('release') / 1000,
          depth: num(component, 'depth'),
          delay: at('delay') / 1000,
          hold: at('hold') / 1000,
          curve: at('curve'),
          repeat: word('repeat') === 'on',
          slew,
        };
      }
    }
    if (modulators.length >= LIMITS.modulators) {
      unsupported = true;
      return null;
    }
    const index = modulators.length;
    modulators.push(entry);
    indexOf.set(name, index);
    // Its own rate and depth, moved by other modulators
    if (component) {
      const inner = new Set(seen).add(name);
      for (const { attr, ref, unit } of liveModulationsOf(store, component)) {
        if (attr !== 'rate' && attr !== 'depth') continue;
        const source = modulatorFor(ref.value, inner);
        if (source === null) continue;
        route(source, { modulator: index, param: attr }, unit, amountOf(store, ref, scopeKey));
      }
    }
    return index;
  };

  const route = (source, target, unit, amount, from) => {
    if (routes.length >= LIMITS.routes) {
      unsupported = true;
      return;
    }
    routes.push({ source, target, unit, amount, ...(from ? { from } : {}) });
  };
  // Oscillators driving oscillators, routed once every oscillator has its index
  const links = [];

  /** Each modulation of a list into an oscillator's param */
  const routeAll = (refs, oscillator, param, unit) => {
    for (const ref of refs) {
      if (!ref.componentType && !isBuiltInSource(ref.value, store)) continue;
      const source = modulatorFor(ref.value);
      if (source === null) continue;
      route(source, { oscillator, param }, unit, amountOf(store, ref, scopeKey));
    }
  };

  // A held key's own pitch and volume, and their modulations
  const keyAttr = (attr) => (keyScope ? store.getTriggerAttribute(keyScope, attr) : undefined);
  const keyNumber = (attr, fallback) => (keyScope ? resolveNumeric(store, keyAttr(attr), scopeKey, fallback) : fallback);
  const keyRefs = (attr) => (keyScope
    ? modulationRefs(store, store.components.triggers[keyScope]?.attributes?.[attr]).filter(ref => ref.componentType)
    : []);

  const oscillators = [];
  const overrides = [];
  let fxTotal = 0;
  oscs.forEach((component, i) => {
    const now = currentComponent(store, component).attributes;
    const attrs = component.attributes;
    const unisonAttr = (attr) => {
      const schema = COMPONENT_SCHEMAS.oscillator.attributes[attr];
      const raw = now[attr];
      const base = resolveNumeric(store, raw, scopeKey, schema.unset);
      const n = controlValue(store, raw, schema, scopeKey, base, info);
      const { min, max } = textRange(schema); // (unison may be written up to 16)
      return Math.max(min, Math.min(max, n));
    };
    const unison = Math.round(unisonAttr('unison'));
    if (unison > LIMITS.unison) unsupported = true;
    const wave = readWave(resolveAttr(store, attrs.wave, scopeKey).value || COMPONENT_SCHEMAS.oscillator.attributes.wave.default);
    if (wave.error || wave.kind === 'harmonics' || wave.kind === 'shape') unsupported = true;
    const noise = wave.kind === 'noise';
    let effects = [];
    if (attrs.effect !== undefined && attrs.effect !== null) {
      const { perNote, shared } = splitEffects(oscillatorEffects(store, component));
      // (a delay or reverb shared by the oscillator's notes is where this
      // synth's output goes, when the engine gave it one)
      if (shared.length && !chained?.has(component.name)) unsupported = true;
      effects = perNote.map(effect => ownEffect(store, effect, scopeKey, num));
      fxTotal += effects.length;
      if (effects.some(e => !e) || effects.length > SYNTH_MAX_FX || fxTotal > VOICE_FX) unsupported = true;
    }

    let filter = null;
    const processor = filterOf(store, component, scopeKey);
    if (processor) {
      if (!FILTER_TYPES.has(processor.type)) {
        unsupported = true;
      } else {
        // (a bandpass or notch may be written as low and high, or with a
        // width: its centre and Q; the kernel reads a band's resonance as Q)
        const band = bandOf(processor.type,
          (attr) => currentComponent(store, processor).attributes[attr] !== undefined,
          (attr) => num(processor, attr));
        filter = { mode: processor.type, cutoff: band.frequency, resonance: band.q };
        for (const { attr, ref } of liveModulationsOf(store, processor)) {
          // (a band's low, high or width moves its centre and Q)
          const routes = bandRoutes(processor.type,
            (a) => currentComponent(store, processor).attributes[a] !== undefined,
            (a) => num(processor, a), attr);
          if (!routes.length) continue;
          const source = modulatorFor(ref.value);
          if (source === null) continue;
          for (const r of routes) {
            route(source, { oscillator: i, param: r.param === 'frequency' ? 'cutoff' : 'resonance' }, r.unit,
              amountOf(store, ref, scopeKey) * r.factor);
          }
        }
      }
    }

    const octave = Math.round(noteValue(store, component, 'octave', scopeKey, info) || 0);
    const envelope = envelopeOf(store, component, scopeKey, info, instrumentScope);
    // A sample: which recording, cut where, and its root folded into detune
    // (the synth plays a recording as recorded on c4); the host gives it a slot
    const sample = component.type === 'sample' ? sampleOf(store, component, scopeKey) : null;
    oscillators.push({
      wave: wave.kind === 'pulse' ? 'pulse' : noise ? 'noise' : (wave.type || 'sine'),
      ...(noise ? { color: wave.color } : {}),
      // (its modulations are routes: the synth moves the width live)
      duty: Math.max(1, Math.min(99, resolveNumeric(store, now.duty, scopeKey, COMPONENT_SCHEMAS.oscillator.attributes.duty.unset))),
      octave,
      detune: (Number(resolveAttr(store, now.detune, scopeKey).value) || 0)
        + (Number(resolveAttr(store, now.pitch, scopeKey).value) || 0)
        + keyNumber('pitch', 0)
        + (sample ? sample.rootCents : 0),
      volume: resolveNumeric(store, now.volume, scopeKey, COMPONENT_SCHEMAS.oscillator.attributes.volume.default)
        * (keyNumber('volume', 100) / 100),
      unison: Math.max(1, Math.min(LIMITS.unison, unison)),
      spread: unisonAttr('spread'),
      width: unisonAttr('width'),
      filter,
      envelope,
      ...(effects.length && !unsupported ? { effects } : {}),
      ...(sample ? { sample: { file: sample.file, start: sample.start, end: sample.end, loop: sample.loop } } : {}),
    });
    overrides.push({ octave, unison: Math.max(1, Math.min(LIMITS.unison, unison)), ...envelope });

    const mods = (attr) => modulationRefs(store, attrs[attr]).filter(ref => ref.componentType);
    routeAll([...mods('pitch'), ...mods('detune'), ...keyRefs('pitch')], i, 'detune', 'cents');
    routeAll([...mods('volume'), ...keyRefs('volume')], i, 'volume', 'percentage');
    if (wave.kind === 'pulse') routeAll(mods('duty'), i, 'duty', 'absolute');

    const driven = (attr) => modulationRefs(store, attrs[attr]).filter(ref => OSCILLATOR_SOURCES.includes(ref.componentType));
    for (const ref of [...driven('pitch'), ...driven('detune')]) links.push({ ref, target: i, param: 'detune' });
    for (const ref of driven('volume')) links.push({ ref, target: i, param: 'volume' });
    const sync = resolveAttr(store, now.sync, scopeKey).value;
    const syncName = sync && typeof sync === 'object' ? sync.value : sync;
    if (typeof syncName === 'string') links.push({ name: syncName, target: i, param: 'sync' });
  });

  for (const { ref, name = ref.value, target, param } of links) {
    const source = oscs.findIndex(o => o.name === name);
    if (source < 0 || (param === 'sync' && source === target)) continue;
    route(source, { oscillator: target, param }, 'absolute', ref ? amountOf(store, ref, scopeKey) : 1, 'oscillator');
  }

  if (unsupported) return null;
  const bend = resolveNumeric(store, store.getTriggerAttribute('master', 'bend'), null, 2);
  return {
    patch: { drift: DRIFT_CENTS, bendRange: bend * 100, oscillators, modulators, routes },
    overrides,
  };
}
