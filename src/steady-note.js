/**
 * The steady note: a switch that keeps what you play sounding, so both
 * hands are free to change the sound. After the drone switch on a Moog
 * (the keys then set its pitch) and the hold button on an Arturia (keys
 * pressed together are held together, the next press replaces them).
 *
 * No DOM and no audio here: the web app and the iPhone app's core both use
 * it, handing in how a note starts and stops.
 *
 *   start(id, midi)  sound a note under this id
 *   stop(id)         silence it, even while the switch is on
 *   again(ids)       strike these notes again (the sound has a new shape)
 *   held()           the ids of the notes held down now
 *   level()          how loud the output is now, 0 to 1 (null: not known)
 */
export const STEADY_ID = 'steady';
export const STEADY_NOTE = 48; // c3, until something has been played

const SETTLE_MS = 350;      // an edit is heard once the typing pauses
const QUIET = 0.001;        // -60 dB: a pluck that has died away
const QUIET_MS = 400;
const SHORTEST_MS = 1000;   // never struck again sooner than this

// Read when a note starts, so a change to its number needs a new strike.
// Every other number moves the sounding note by itself.
const READ_AT_START = /^(attack|decay|sustain|hold|voices|partials|harmonics|start|strum)\b/;
// Not part of what the steady note sounds like
const NOT_THE_SOUND = /^(loop|song|pattern|name|color|colour)\b/;

/**
 * What a sounding note can't follow by itself: the text without its
 * comments, its score, and the numbers that move live.
 */
export function soundShape(text) {
  const out = [];
  let skipping = false;
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.replace(/(^|\s)#(\s.*)?$/, '').trimEnd();
    if (!line.trim()) continue;
    const top = !/^\s/.test(line);
    const words = line.trim();
    if (top) skipping = NOT_THE_SOUND.test(words);
    if (skipping || NOT_THE_SOUND.test(words)) continue;
    out.push(READ_AT_START.test(words) ? words : words.replace(/(^|[\s=(,])-?\d+(\.\d+)?/g, '$10'));
  }
  return out.join('\n');
}

export function createSteadyNote({ start, stop, again, held, level = () => null, now = () => Date.now(), changed = () => {} }) {
  let on = false;
  let last = STEADY_NOTE;
  const down = new Set(); // keys physically held
  const kept = new Set(); // notes the switch keeps sounding
  let shape = null;       // of the sound last struck
  let errors = 0;
  let dirtyAt = null;     // when the text last changed what a note is made of
  let latest = { shape: null, errors: 0 };
  let struckAt = 0;
  let heard = false;
  let quietSince = null;

  function struck() {
    shape = latest.shape;
    errors = latest.errors;
    dirtyAt = null;
    struckAt = now();
    heard = false;
    quietSince = null;
  }

  function strikeAgain() {
    struck();
    again([...kept]);
  }

  function clear() {
    if (!on) return;
    on = false;
    down.clear();
    kept.clear();
    dirtyAt = null;
    changed(false);
  }

  return {
    get on() { return on; },

    /** On: keep what is held, or sound the last note played. Off: let go. */
    toggle() {
      if (on) {
        const letGo = [...kept].filter(id => !down.has(id));
        clear();
        for (const id of letGo) stop(id);
        return false;
      }
      on = true;
      for (const id of held()) {
        down.add(id);
        kept.add(id);
      }
      struck();
      if (!kept.size) {
        start(STEADY_ID, last);
        down.delete(STEADY_ID);
        // (audio that couldn't start leaves nothing to keep)
        if (!kept.size) { on = false; return false; }
      }
      changed(true);
      return true;
    },

    /** A key goes down: the notes it replaces are silenced here */
    press(id, midi) {
      last = midi;
      if (!on) return;
      if (!down.size) {
        for (const old of [...kept]) {
          if (old === id) continue;
          kept.delete(old);
          stop(old);
        }
      }
      down.add(id);
      kept.add(id);
      struck();
    },

    /** A key comes up: whether its note sounds on */
    release(id) {
      down.delete(id);
      return on && kept.has(id);
    },

    /** The text was read again */
    edited(text, errorCount = 0) {
      const next = soundShape(text);
      if (next === latest.shape && errorCount === latest.errors) return;
      latest = { shape: next, errors: errorCount };
      dirtyAt = next === shape ? null : now();
    },

    /** Called several times a second */
    tick() {
      if (!on || !kept.size) return;
      const t = now();
      // Half a line typed isn't a sound to hear yet
      if (dirtyAt !== null && t - dirtyAt >= SETTLE_MS && latest.errors <= errors) {
        strikeAgain();
        return;
      }
      const loud = level();
      if (loud === null) return;
      if (loud > QUIET) {
        heard = true;
        quietSince = null;
      } else {
        quietSince ??= t;
        if (heard && !down.size && t - quietSince >= QUIET_MS && t - struckAt >= SHORTEST_MS) strikeAgain();
      }
    },

    /** Everything was stopped: the switch goes off with it */
    clear,

    /** Another instrument opens: the ids to carry over to it... */
    notes: () => (on ? [...kept] : []),
    /** ...and their pitches, sounding on it */
    carry(midiNotes) {
      if (!midiNotes.length) return;
      on = true;
      midiNotes.forEach((midi, i) => start(`${STEADY_ID}-${i}`, midi));
      down.clear();
      changed(true);
    },
  };
}

/** How loud a node's output is now: its peak over the last few hundredths of a second */
export function levelMeter(context, node) {
  let analyser = null;
  let frame = null;
  return () => {
    if (context.state !== 'running' || typeof context.createAnalyser !== 'function') return null;
    if (!analyser) {
      analyser = context.createAnalyser();
      analyser.fftSize = 4096;
      frame = new Float32Array(analyser.fftSize);
      node.connect(analyser);
      return null;
    }
    analyser.getFloatTimeDomainData(frame);
    let peak = 0;
    for (const v of frame) peak = Math.max(peak, Math.abs(v));
    return peak;
  };
}
