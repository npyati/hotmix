/**
 * Where a track's or instrument's notes go (CL-63): `output` names the
 * synth, MIDI, or both, and for MIDI a device and a channel.
 *
 *   output synth                   the synth (the same as no output line)
 *   output midi                    every MIDI output, channel 1, not the synth
 *   output midi fm channel 2       the device named fm (`device fm = fm-1`), channel 2
 *   output synth midi fm           the synth and the device, both
 *
 * Pure: the parser checks the words, the players read the result.
 */
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SHAPE = 'synth, midi or both (synth midi); after midi, a device and a channel, like "midi fm channel 2"';

/** { synth, midi, device, channel } or { error } */
export function parseOutput(text) {
  const words = String(text ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { error: SHAPE };
  const out = { synth: false, midi: false, device: null, channel: 1 };
  let channelSet = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'synth' && !out.synth) out.synth = true;
    else if (w === 'midi' && !out.midi) {
      out.midi = true;
      const next = words[i + 1];
      if (next && next !== 'channel' && next !== 'synth' && NAME.test(next)) {
        out.device = next;
        i++;
      }
    } else if (w === 'channel' && out.midi && !channelSet) {
      const n = Number(words[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 16) return { error: 'a MIDI channel from 1 to 16' };
      out.channel = n;
      channelSet = true;
    } else {
      return { error: SHAPE };
    }
  }
  return out;
}

/** The schema's rule: null when the words are fine, otherwise what was expected */
export function outputRule(text) {
  return parseOutput(text).error ?? null;
}

/** The output a track plays to: its own line, else its instrument's, else null (the synth) */
export function outputOf(track, store) {
  if (track?.output) return track.output;
  if (!track?.instrument || !store) return null;
  const raw = store.getTriggerAttribute(`instrument_${track.instrument}`, 'output');
  const text = raw && typeof raw === 'object' ? raw.value : raw;
  if (!text) return null;
  const out = parseOutput(text);
  return out.error ? null : out;
}

/** An instrument's output by name, or null */
export function instrumentOutput(name, store) {
  return name ? outputOf({ instrument: name }, store) : null;
}
