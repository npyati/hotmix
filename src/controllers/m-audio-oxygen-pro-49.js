/**
 * M-Audio Oxygen Pro 49, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: M-Audio's Oxygen Pro Series User Guide v1.1,
 * https://cdn.inmusicbrands.com/m-audio/maudio_documentation/Oxygen%20Pro%20Series%20-%20User%20Guide%20-%20v1.1.pdf
 *   Oxygen Pro 49, Top Panel (p. 14):
 *     Pitch Bend Wheel. Modulation Wheel: "MIDI CC #01 (modulation), by
 *       default".
 *     Octave buttons: the "default octave range and transposition" is
 *       "C2–C6 on the keybed"; "up to four octaves or lowered down to three".
 *   Sustain Pedal input; sustain is cc 64 in the MIDI standard.
 *   Dimensions: 800.1 × 264.2 × 83.8 mm.
 *
 * The keys: "C2" isn't tied to a MIDI number in that section, and makers
 * count octaves differently. It is read as note 36 (C4 is middle C), because
 * three octaves down from 36 lands on note 0, the lowest there is, and four
 * up from note 48 would run off the top. If yours plays an octave off, use
 * the octave buttons.
 *
 * Left out: the nine faders and their buttons, the eight knobs, the sixteen
 * pads and the transport. The guide says how to edit a preset but doesn't
 * list what the factory presets send. Click one and move it, and HOT MIX
 * learns the number.
 *
 * The guide doesn't give the port name; the model's name is used.
 *
 * Layout measured from Thomann's top-down photo
 * (https://www.thomann.co.uk/m_audio_oxygen_pro_49.htm, read 2026-12-29), scaled
 * to the maker's size, and matching the guide's top view.
 */
export default {
  id: 'm-audio-oxygen-pro-49',
  name: 'Oxygen Pro 49',
  maker: 'M-Audio',
  match: ['oxygen pro 49'],
  width: 800,
  height: 264,
  controls: [
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, x: 20, y: 60, w: 40, h: 8 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 17, y: 140, w: 18, h: 60 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 52, y: 140, w: 18, h: 60 },
    { id: 'keys', kind: 'keys', from: 36, to: 84, x: 90, y: 110, w: 690, h: 140 },
  ],
};
