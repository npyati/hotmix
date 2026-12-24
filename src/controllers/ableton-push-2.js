/**
 * Ableton Push 2, on its User port, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Ableton's "Push 2 MIDI and Display Interface Manual",
 * https://github.com/Ableton/push-interface (doc/AbletonPush2MIDIDisplayInterface.asc)
 *   MIDI ports: on macOS the two ports are "Ableton Push 2 Live Port" and
 *       "Ableton Push 2 User Port"; Live takes the first, other software the
 *       second.
 *   Pads: "Pad Pressed: 10010000 0nnnnnnn" (note on, channel 1); examples:
 *       note 36 is the "left bottom pad", 43 the "right bottom pad", 99 the
 *       "right top pad", so each row of eight counts up from the bottom.
 *   Touch Strip Configuration: by default "Values Sent As: Pitch Bend", with
 *       autoreturn to the centre.
 *
 * The pads send channel 1, notes 36-99, so each names its place in the
 * document: pad 1 is the bottom-left pad, pad 64 the top right.
 *
 * Left out: the encoders, which send relative steps ("the amount of
 * accumulated movement since the last message") rather than a position, so
 * they can't stand for a knob's value; and the buttons, which Live owns.
 * The pads also send pressure; HOT MIX reads the note.
 *
 * Size: 378 × 293 mm (Ableton's spec). The pads and touch strip are placed
 * across from a product photo (zZounds' listing, read 2026-12-24, through
 * Bing Images); the photo is taken at an angle, so front-to-back positions
 * are worked out from the pads being square.
 */
const pads = [];
for (let row = 0; row < 8; row++) {          // row 0 is the top row
  for (let col = 0; col < 8; col++) {
    const n = (7 - row) * 8 + col;
    pads.push({
      id: `pad-${n + 1}`,
      kind: 'pad',
      label: String(n + 1),
      note: 36 + n,
      pad: n + 1,
      channel: 1,
      x: 69 + col * 28.6,
      y: 64 + row * 28.2,
      w: 24.5,
      h: 24.5,
    });
  }
}

export default {
  id: 'ableton-push-2',
  name: 'Push 2',
  maker: 'Ableton',
  match: ['push 2 user port', 'ableton push 2'],
  width: 378,
  height: 293,
  controls: [
    { id: 'strip', kind: 'strip', label: 'pitch', bend: true, channel: 1, x: 40, y: 64, w: 14, h: 222 },
    ...pads,
  ],
};
