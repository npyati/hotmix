/**
 * M-Audio Oxygen Pro 61, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: M-Audio's Oxygen Pro Series User Guide v1.1,
 * https://cdn.inmusicbrands.com/m-audio/maudio_documentation/Oxygen%20Pro%20Series%20-%20User%20Guide%20-%20v1.1.pdf
 *   Oxygen Pro 61, Top Panel (p. 18):
 *     Pitch Bend Wheel. Modulation Wheel: "MIDI CC #01 (modulation), by
 *       default".
 *     Octave buttons: the "default octave range and transposition" is
 *       "C2–C7 on the keybed"; "up to four octaves or lowered down to three".
 *   Sustain Pedal input; sustain is cc 64 in the MIDI standard.
 *   Dimensions: 965.2 × 264.2 × 83.8 mm.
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
 * (https://www.thomann.co.uk/m_audio_oxygen_pro_61.htm, read 2026-12-29), scaled
 * to the maker's size, and matching the guide's top view.
 */
export default {
  id: 'm-audio-oxygen-pro-61',
  name: 'Oxygen Pro 61',
  maker: 'M-Audio',
  match: ['oxygen pro 61'],
  width: 965,
  height: 264,
  controls: [
    { id: 'sustain', kind: 'pedal', label: 'pedal', cc: 64, x: 20, y: 60, w: 40, h: 8 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 17, y: 144, w: 20, h: 57 },
    { id: 'mod', kind: 'strip', label: 'mod', cc: 1, x: 52, y: 144, w: 20, h: 57 },
    { id: 'keys', kind: 'keys', from: 36, to: 96, x: 89, y: 111, w: 855, h: 143 },
  ],
};
