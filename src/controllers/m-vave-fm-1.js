/**
 * M-VAVE FM-1 (pocket FM synthesizer), as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: M-VAVE's FM-1 Detailed User Manual,
 * https://manualf.oss-cn-hongkong.aliyuncs.com/manual/MIDI-KEYBOARD/FM-1-manual.pdf
 * (linked from https://www.m-vave.com/product?id=fm-1)
 *   4.1 Piano Keys (27 Keys): "The actual MIDI note number is calculated as:
 *       key position + 53 + (octave × 12) + transpose"; "The default range
 *       (octave 0, transpose 0) covers roughly F3 – G5", so 53-79.
 *   5 MIDI Connectivity: "What the FM-1 sends via MIDI: Note On/Off with
 *       velocity from keyboard, arpeggiator, or sequencer". Nothing else.
 *
 * M-VAVE's "FM-1 MIDI CC Control Parameter Guide" (m-vave.com/download.html,
 * "MIDI CONTROL EN", FM-1 MIDI EN.docx) lists only what the FM-1 receives:
 * CC 1 mod wheel and CC 64 sustain on the note channel, effect parameters on
 * CC 0-23 on the effect channel (ch 2). Firmware V16 (release note,
 * 2026-10-20) moved those effects to CC 70-93. Its knobs and encoders send
 * nothing, so only the keys are drawn.
 *
 * Size: 161.5 × 96.5 mm (maker's spec). Parts are placed by eye.
 */
export default {
  id: 'm-vave-fm-1',
  name: 'FM-1',
  maker: 'M-VAVE',
  match: ['fm-1', 'fm1'],
  width: 161.5,
  height: 96.5,
  controls: [
    { id: 'keys', kind: 'keys', from: 53, to: 79, x: 6, y: 58, w: 149.5, h: 34 },
  ],
};
