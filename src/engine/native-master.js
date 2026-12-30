/**
 * The master chain as settings for the native engine (dsp/src/native.rs,
 * MasterSettings in dsp/include/clarity_dsp.h). Notes the iPhone app plays
 * natively never pass through the page's master chain, so the native
 * engine runs its own: one filter, one effect, the limiter and the volume.
 *
 * Not native yet: the compressor, a pan, and modulation of master's
 * components or volume. Those still shape notes played in the page.
 */
import { reader } from './component-factory.js';

const FILTER_MODES = { lowpass: 0, highpass: 1, bandpass: 2, notch: 3 };
const EFFECTS = { reverb: 1, distortion: 2, delay: 3 };
export const NATIVE_FILTER_NONE = 99;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * `refs` are master's component names ({ filters, compressor, effects }, as
 * engine._masterRefs gives them); `volume` is 0..100; `limiter` true when on.
 * Natively there is one filter and one effect: the first of each kind heard.
 */
export function nativeMasterSettings(store, refs, { volume, limiter }) {
  const settings = {
    volume: clamp(volume / 100, 0, 1),
    limiter: limiter ? 1 : 0,
    filter_mode: NATIVE_FILTER_NONE,
    filter_frequency: 1000,
    filter_resonance: 0,
    effect: 0,
    mix: 0,
    decay: 1.5,
    amount: 25,
    time: 0.25,
    feedback: 0.3,
  };
  // The page's chain is compressor > filter > effect, each any processor;
  // natively there is a filter, then an effect, so each goes where its kind does
  const names = [refs.compressor, ...(refs.filters ?? [refs.filter]), ...(refs.effects ?? [refs.effect])];
  let hasFilter = false;
  let hasEffect = false;
  for (const name of names) {
    const component = name && store.getComponent(name);
    if (!component) continue;
    const num = reader(store, component, null);
    if (component.type in FILTER_MODES && !hasFilter) {
      hasFilter = true;
      settings.filter_mode = FILTER_MODES[component.type];
      settings.filter_frequency = num('frequency');
      settings.filter_resonance = num('resonance');
    } else if (component.type in EFFECTS && !hasEffect) {
      hasEffect = true;
      settings.effect = EFFECTS[component.type];
      settings.mix = clamp(num('mix') / 100, 0, 1);
      if (component.type === 'reverb') settings.decay = Math.max(0.05, num('decay') / 1000);
      if (component.type === 'distortion') settings.amount = num('amount');
      if (component.type === 'delay') {
        settings.time = clamp(num('time') / 1000, 0.001, 2);
        settings.feedback = clamp(num('feedback') / 100, 0, 0.95);
      }
    }
  }
  for (const [key, value] of Object.entries(settings)) if (!Number.isFinite(value)) settings[key] = 0;
  return settings;
}
