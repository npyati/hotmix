/**
 * Behringer Swing, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Behringer's SWING Quick Start Guide,
 * https://r2.gear4music.com/media/72/726772/download_726772.pdf
 *   Controls (pp. 14-15): "32 compact-sized keys"; a PITCH BEND strip that
 *     "returns to the center position when released (like a pitch wheel)";
 *     a MODULATION strip, "like a mod wheel". Its number isn't given; the
 *     MIDI standard's modulation, cc 1, is drawn.
 *   "make sure its MIDI input is set to SWING": the port name.
 *   Dimensions: "52 x 489 x 149 mm".
 *
 * Left out: the arpeggiator and sequencer buttons and knobs (they run the
 * Swing itself), and the footswitch (Behringer's app sets it to hold,
 * sustain or both, and the guide doesn't say which it starts as).
 *
 * The keys: the panel shows F to C, but the guide doesn't give the note of
 * the lowest key. They are drawn as F2 to C5 (41-72), so that middle C is
 * among them; that octave is a convention, not Behringer's word. If yours
 * plays an octave off, use the OCT buttons.
 *
 * Layout measured from Thomann's top-down photo
 * (https://www.thomann.co.uk/behringer_swing.htm, read 2026-12-29), scaled
 * to the maker's size, and matching the guide's own top view (p. 14).
 */
export default {
  id: 'behringer-swing',
  name: 'Swing',
  maker: 'Behringer',
  match: ['swing'],
  width: 489,
  height: 149,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 11.3, y: 82, w: 18.5, h: 57 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 38, y: 82, w: 18.5, h: 57 },
    { id: 'keys', kind: 'keys', from: 41, to: 72, x: 72, y: 50, w: 401, h: 91 },
  ],
};
