/**
 * M-VAVE SMK-37 PRO, as it leaves the factory (preset 1).
 * The format is described in src/controllers/README.md.
 *
 * Source: M-VAVE's SMK-37 PRO user manual,
 * https://manualf.oss-cn-hongkong.aliyuncs.com/manual/MIDI-KEYBOARD/SMK-37PRO.pdf
 * (linked from https://www.m-vave.com/product?id=smk-37-pro)
 *   Panel Introduction 2: "Pitch Wheel: Scroll the pitch wheel up and down to
 *       control the pitch bend".
 *   Globe Menu, factory settings: "Preset-1", "Key Chn-1", "Pad Chn-10".
 *   Making The Connection: it appears as "SMK-37 Pro" (USB) and
 *       "SMK-37 Pro_BLE" (Bluetooth MIDI).
 *
 * Left out: the 8 knobs, 4 faders and 16 pads. The manual says only that
 * they are set in M-VAVE's MIDI Suite app and gives no factory numbers;
 * the mod wheel "send[s] continuous Midi CC message" without saying which.
 * Move one and HOT MIX learns its cc.
 *
 * The manual doesn't give the keys' note numbers; they are drawn at the
 * centre octave, C3 to C6 (48-84). A photo can't show note numbers, so
 * this stays a convention.
 *
 * Size: 458 × 181 mm (maker's spec). Layout measured from the product photo
 * on https://www.m-vave.com/product?id=smk-37-pro (read 2026-12-24),
 * scaled to the maker's width: the pitch and mod wheels sit top left, above
 * the keys, beside the screen; the 37 keys run the full width.
 */
export default {
  id: 'm-vave-smk-37-pro',
  name: 'SMK-37 PRO',
  maker: 'M-VAVE',
  match: ['smk-37 pro', 'smk37 pro', 'smk-37pro', 'smk37pro'],
  width: 458,
  height: 181,
  controls: [
    { id: 'pitch', kind: 'strip', label: 'pitch', bend: true, x: 9, y: 25, w: 18, h: 46 },
    { id: 'keys', kind: 'keys', from: 48, to: 84, x: 5, y: 92, w: 447, h: 86 },
  ],
};
