/**
 * What a pad's or key's starts, stops and goes to do on a press (and, for
 * one with `latch`, on the press that lets it go), as a list of steps for
 * the sequencer: { op: 'launch' | 'halt' | 'goTo', name }.
 *
 * CL-91 (Dec 24): a tap on `starts bass` starts the track and the next tap
 * stops it, latched or not, as a device's track buttons do; `starts bass
 * only` stops every other track (a pattern bank's buttons) and stays on
 * when tapped again. `stops` takes several tracks, or none for the loop.
 * A latched section undoes what it did when it is let go.
 */
export function transportSteps({ starts, only = false, stops, goes }, { down, latch = false, playing = () => false, tracks = [] }) {
  const steps = [];
  if (!down && !latch) return steps;
  const stopping = stops === 'all' ? ['all'] : stops ?? [];
  if (down) {
    if (starts) {
      if (only) for (const name of tracks) if (name !== starts) steps.push({ op: 'halt', name });
      const toggleOff = !latch && !only && playing(starts);
      steps.push({ op: toggleOff ? 'halt' : 'launch', name: starts });
    }
    for (const name of stopping) steps.push({ op: 'halt', name });
    if (goes) steps.push({ op: 'goTo', name: goes });
  } else {
    // a latched section let go: undo it
    if (starts) steps.push({ op: 'halt', name: starts });
    for (const name of stopping) if (name !== 'all') steps.push({ op: 'launch', name });
  }
  return steps;
}
