/**
 * Korg microKEY-25 (the current model, with the joystick; the same panel as
 * the microKEY2-25 and microKEY2 Air-25), as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Korg's "microKEY2/microKEY Air-25 and New microKEY-25 Owner's
 * Manual" (2024.07.29), https://www.korg.com/us/support/download/manual/0/531/2597/
 *   "microKEY Air/microKEY Controls", 6. Joystick and joystick button:
 *        "Move the Joystick along the X-axis to transmit pitch bend
 *        messages. From the factory, the +Y axis is assigned to transmit
 *        MIDI CC 1 (modulation), and the -Y axis is assigned to transmit
 *        MIDI CC 2. Pressing the Joystick Button will transmit a MIDI CC 67
 *        message."
 *   5. SUSTAIN/TAP (ARP) button: "Pressing this button transmits a sustain
 *        message" (sustain is cc 64 in the MIDI standard; the manual names
 *        the message, not the number).
 *   3. OCTAVE DOWN and UP, 4. ARPEGGIATOR: change the keyboard and send
 *        nothing themselves, so they aren't drawn.
 * Everything sends on one MIDI channel, which the editor can change, so
 * any channel is accepted.
 *
 * The joystick is one part on the hardware but sends four things, so it is
 * drawn as four small parts: up (cc 1), across (pitch bend), down (cc 2),
 * and its push (cc 67) beside it. With the arpeggiator on the joystick
 * drives the arpeggiator instead.
 *
 * The keys: Korg's manual doesn't give the note of the lowest key at
 * octave ±0 (the octave buttons unlit). They are drawn as C3 to C5
 * (48-72), the usual 25-key default; if yours plays an octave off, use the
 * octave buttons.
 *
 * Size: 395 × 131 mm (maker's spec: "395×131×52 mm"). Layout measured from
 * Sweetwater's top-down product photo (item microKEY25, read 2026-12-24),
 * scaled to the maker's width: the joystick and four buttons sit left of
 * the keys, and the keys start below a strip carrying the KORG and microKEY
 * lettering, so they are shorter than the face. A photo can't show note
 * numbers, so the key range stays a convention.
 */
export default {
  id: 'korg-microkey-25',
  name: 'microKEY-25',
  maker: 'Korg',
  match: ['microkey-25', 'microkey 25', 'microkey25', 'microkey2-25', 'microkey2 25', 'microkey2 air 25', 'microkey2-25air', 'microkey air 25', 'microkey air-25'],
  width: 395,
  height: 131,
  controls: [
    { id: 'joystick-up', kind: 'strip', label: 'mod', cc: 1, x: 16, y: 40, w: 23, h: 7 },
    { id: 'joystick-across', kind: 'strip', label: 'pitch', bend: true, x: 16, y: 49, w: 23, h: 10 },
    { id: 'joystick-down', kind: 'strip', label: 'cc 2', cc: 2, x: 16, y: 61, w: 23, h: 7 },
    { id: 'joystick-push', kind: 'button', label: 'push', cc: 67, x: 42, y: 49, w: 9, h: 10 },
    { id: 'sustain', kind: 'button', label: 'sustain', cc: 64, x: 40, y: 81, w: 8, h: 8 },
    { id: 'keys', kind: 'keys', from: 48, to: 72, x: 64, y: 37, w: 309, h: 84 },
  ],
};
