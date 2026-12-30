/**
 * Letting go of a chord key (Nick, Dec 29): the tones it added drop away
 * and the note under the finger goes back to what it plays by itself,
 * still sounding, not struck again. `revoice` does that: it hands each
 * held note to the engine again with the chord keys still down
 * (AudioEngine.noteOn's `from` keeps the shared tones).
 *
 * Two things decide when. The sustain pedal holds a chord as it holds a
 * note, so with the pedal down the chord waits for it. And two chord keys
 * let go together never lift at the same instant: while another is still
 * down, a moment passes first, so the chord of the last one up isn't heard.
 *
 * The web app (src/app.js) and the iPhone app's core both use this.
 */
export const LIFT_TOGETHER_MS = 50;

export function createChordLift(revoice, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let timer = null;
  let waiting = false; // lifted while the pedal was down
  const settle = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    waiting = false;
  };
  return {
    /** A chord key went up. `others`: another is still down */
    lifted({ pedal = false, others = false } = {}) {
      settle();
      if (pedal) waiting = true;
      else if (others) timer = setTimer(() => { timer = null; revoice(); }, LIFT_TOGETHER_MS);
      else revoice();
    },
    /** A chord key went down: held notes take its chord now, whatever was on its way */
    pressed() {
      settle();
      revoice();
    },
    /** The pedal came up (after the notes it held have been let go) */
    pedalUp() {
      if (!waiting) return;
      settle();
      revoice();
    },
  };
}
