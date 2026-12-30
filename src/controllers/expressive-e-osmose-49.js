/**
 * Expressive E Osmose 49, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Expressive E's Osmose user manual (model "Osmose 49"), a dealer's
 * copy of the maker's PDF,
 * https://media-01.imu.nl/storage/muziekbundel.nl/25319/expressive-e-osmose-handleiding.pdf
 *   External MIDI mode sends MPE by default: each note on a channel of its
 *     own, so the keys take any channel; "MIDI channel 1 is reserved for"
 *     global messages.
 *   Sliders: "a spring-centered pitch bend slider controls the global pitch
 *     bend", so it is drawn on channel 1 (bending a single key sends pitch
 *     bend too, on that note's channel); "CC1 (modulation slider)".
 *   "Pedal 1 is assigned to Sustain by default"; sustain is cc 64 in the
 *     MIDI standard (the manual doesn't give the number).
 *   Two ports: "Osmose Play/Port 1" for playing and "Osmose Haken/Port 2" on
 *     macOS; "Osmose" and "MIDIIN2 (Osmose)" on Windows. Play the first.
 *
 * Left out: Pedal 2 (it "will always control" what the modulation slider
 * does), the knobs, screen and buttons (they set up the instrument).
 *
 * The keys: the manual doesn't give the note of the lowest key. They are
 * drawn as C2 to C6 (36-84), the usual 49-key default; if yours plays an
 * octave off, use the - and + buttons.
 *
 * Size: 895 × 310 mm, as zZounds lists it for the 49 (Thomann says 300 mm
 * deep for the CE version). Layout measured from Thomann's top-down photo
 * (https://www.thomannmusic.com/expressive_e_osmose.htm, read 2026-12-29).
 */
export default {
  id: 'expressive-e-osmose-49',
  name: 'Osmose 49',
  maker: 'Expressive E',
  match: ['osmose'],
  width: 895,
  height: 310,
  controls: [
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, x: 180, y: 6, w: 40, h: 8 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, channel: 1, x: 32, y: 198, w: 20, h: 56 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 56, y: 198, w: 20, h: 56 },
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 177, y: 35, w: 691, h: 246 },
  ],
};
