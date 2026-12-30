/**
 * Alesis Vortex Wireless 2 (a keytar), as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Alesis's Vortex Wireless 2 User Guide v1.3,
 * https://www.alesis.com/rscdn/1856/documents/Vortex%20Wireless%202%20-%20User%20Guide%20-%20v1.3.pdf
 *   Keys: a "37-note keyboard".
 *   Pitch Bend Wheel: "Move this wheel to send MIDI pitch bend information".
 *   Volume Slider: "set to volume (CC #7) by default".
 *   Sustain: "Press and hold this button to sustain any notes that are
 *     playing"; sustain is cc 64 in the MIDI standard (the guide doesn't
 *     give the number).
 *   Dimensions: 89.4 × 25.4 × 7.4 cm.
 *
 * Left out, because the guide leaves their numbers to its editor and lists
 * no defaults: the eight pads, the eight faders, the ribbon and the tilt
 * sensor. Click one and move it, and HOT MIX learns the number.
 *
 * The keys: the guide doesn't give the note of the lowest key with the
 * octave at zero. They are drawn as C3 to C6 (48-84), the usual 37-key
 * default; if yours plays an octave off, use the octave buttons. The guide
 * doesn't give the port name either; the model's name is used.
 *
 * Layout measured from Alesis's own photo
 * (https://www.alesis.com/rscdn/1856/images/VortexWireless2_Ortho_Black_web.png,
 * read 2026-12-29), scaled to the maker's size. That photo faces the
 * audience; this is turned round, as the player sees it, neck to the left
 * and the low keys beside it. The wheel and the volume slider sit on the
 * neck's edge nearest the player.
 */
export default {
  id: 'alesis-vortex-wireless-2',
  name: 'Vortex Wireless 2',
  maker: 'Alesis',
  match: ['vortex wireless 2'],
  width: 894,
  height: 254,
  controls: [
    { id: 'sustain', kind: 'button', label: 'sustain', cc: 64, x: 31, y: 196, w: 53, h: 14 },
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 102, y: 238, w: 49, h: 14 },
    { id: 'volume', kind: 'fader', label: 'volume', cc: 7, x: 206, y: 240, w: 30, h: 12 },
    { id: 'keys', kind: 'keys', from: 48, to: 84, x: 294, y: 107, w: 515, h: 133 },
  ],
};
