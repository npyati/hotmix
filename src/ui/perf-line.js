/**
 * The line under "playing" that says how the instrument is running: the
 * time from a key to the speaker that the browser reports (the context's
 * base latency plus the output's), how many voices sound (of the 64 the
 * engine allows), and, where the browser measures it, how much of each
 * audio block's time the rendering takes (AudioContext.renderCapacity,
 * Chrome). A cell under the chord, in the muted label ink.
 */

const ms = (s) => Math.round(s * 1000);

/**
 * The line's text. Pure, for tests.
 * @param {object} o
 * @param {number} [o.baseLatency] - seconds
 * @param {number} [o.outputLatency] - seconds (0 or missing where the browser doesn't say)
 * @param {number} o.voices - voices sounding or releasing
 * @param {number} o.maxVoices
 * @param {number|null} [o.load] - share of the render time used, 0..1, or null if unknown
 */
export function perfLineText({ baseLatency, outputLatency, voices, maxVoices, load = null }) {
  const parts = [];
  const latency = (Number(baseLatency) || 0) + (Number(outputLatency) || 0);
  if (latency > 0) parts.push(`${ms(latency)} ms`);
  parts.push(`${voices}/${maxVoices} voices`);
  if (load !== null && Number.isFinite(load)) parts.push(`load ${Math.round(Math.max(0, load) * 100)}%`);
  return parts.join(' · ');
}

/**
 * A title for the line: what each number is.
 */
export function perfLineTitle({ baseLatency, outputLatency, load = null }) {
  const lines = [
    `Latency: ${ms(Number(baseLatency) || 0)} ms in the browser's audio, ${ms(Number(outputLatency) || 0)} ms to the output`,
    'Voices: notes sounding or fading, of the most that play at once',
  ];
  if (load !== null) lines.push('Load: how much of each audio block\'s time rendering takes (over 100% crackles)');
  return lines.join('\n');
}

/**
 * Keep `el` up to date while the page is visible.
 * @param {HTMLElement} el
 * @param {{ getContext(): AudioContext|null, getEngine(): { voices: Map, maxVoices: number }|null }} o
 */
export function startPerfLine(el, { getContext, getEngine, every = 500 }) {
  if (!el) return () => {};
  let load = null;
  let watching = null;
  function watchLoad(ctx) {
    if (watching === ctx) return;
    watching = ctx;
    const capacity = ctx?.renderCapacity;
    if (!capacity?.start) return;
    try {
      capacity.addEventListener('update', (e) => { load = e.averageLoad ?? null; });
      capacity.start({ updateInterval: 1 });
    } catch (e) { /* not this browser */ }
  }
  let shown = '';
  const tick = () => {
    if (document.hidden) return;
    const ctx = getContext();
    const engine = getEngine();
    if (!ctx || !engine) return;
    watchLoad(ctx);
    const o = {
      baseLatency: ctx.baseLatency,
      outputLatency: ctx.outputLatency,
      voices: engine.voices?.size ?? 0,
      maxVoices: engine.maxVoices ?? 64,
      load: ctx.state === 'running' ? load : null,
    };
    const text = perfLineText(o);
    if (text === shown) return;
    shown = text;
    el.textContent = text;
    el.title = perfLineTitle(o);
    el.hidden = false;
  };
  tick();
  const timer = setInterval(tick, every);
  return () => clearInterval(timer);
}
