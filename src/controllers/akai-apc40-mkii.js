/**
 * Akai Professional APC40 mkII, as it leaves the factory.
 * The format is described in src/controllers/README.md.
 *
 * Source: Akai's "APC40 Mk2 Communications Protocol" v1.2,
 * https://cdn.inmusicbrands.com/akai/attachments/apc40II/APC40Mk2_Communications_Protocol_v1.2.pdf
 *   "The unit defaults to Mode 0 on startup": Generic Mode, drawn here.
 *   Note numbers (pp. 31-34): Clip Launch 1-40 0x00-0x27; Record Arm 0x30,
 *     Solo 0x31, Activator 0x32, Clip Stop 0x34 and Crossfader A/B 0x42,
 *     "MIDI Channel 0 to 7 to indicate Tracks 1-8"; Device Left, Right 0x3A,
 *     0x3B; Bank Left, Right 0x3C, 0x3D; Device On/Off 0x3E, Lock 0x3F;
 *     Clip/Device View 0x40, Detail View 0x41; Stop All Clips 0x51; Scene
 *     Launch 1-5 0x52-0x56; Pan 0x57, Sends 0x58, User 0x59, Metronome
 *     0x5A, Play 0x5B, Record 0x5D, Up 0x5E, Down 0x5F, Right 0x60, Left
 *     0x61, Shift 0x62, Tap Tempo 0x63, Nudge - 0x64, Nudge + 0x65, Session
 *     Record 0x66, Bank Lock 0x67.
 *   Controller numbers (pp. 34-37): track faders cc 7 on channels 1-8;
 *     master fader 0x0E; crossfader 0x0F; device knobs 0x10-0x17; track
 *     knobs 0x30-0x37; footswitch 0x40.
 *   The device knobs and the eight buttons under them "will output on a
 *     different MIDI channel based on the current Track Selection", so they
 *     take any channel here.
 *
 * The protocol numbers the clip buttons but doesn't say which corner is
 * number 1. That comes from the APC40 MkII script that ships with Ableton
 * Live (published copy:
 * https://github.com/gluon/AbletonLive12_MIDIRemoteScripts, APC40_MkII.py),
 * where the top scene is notes 32-39 and each scene below is eight less: so
 * note 0 is at the bottom left, as on the APC mini mk2. Each clip button
 * names its place in the document: pad 1 is the bottom left, pad 40 the top
 * right.
 *
 * Left out: the Track Selection buttons and Master ("will NOT send out MIDI
 * in generic mode"), the Cue Level and Tempo knobs (they send relative
 * steps, not a position), and Stop (0x5C, listed, but the panel has no Stop
 * button).
 *
 * Size: 424 × 254 mm, as dealers list it (Adorama and B&H: "424 x 254 x 46
 * mm"). Layout measured from the maker's top-down photo at Andertons
 * (https://www.andertons.co.uk/akai-apc40-mkii-ableton-performance-controller/,
 * read 2026-12-29), whose outline has those proportions.
 */
const COL = 32.4;                         // one track to the next
const tracks = Array.from({ length: 8 }, (_, i) => i);

const trackKnobs = tracks.map(i => ({
  id: `track-knob-${i + 1}`, kind: 'knob', label: String(i + 1), cc: 0x30 + i,
  x: 10.1 + i * COL, y: 11, w: 19, h: 19,
}));

const clips = [];
for (let row = 0; row < 5; row++) {       // row 0 is the top row
  for (const col of tracks) {
    const note = (4 - row) * 8 + col;
    clips.push({
      id: `clip-${note + 1}`, kind: 'pad', label: String(note + 1), note, pad: note + 1,
      x: 5.4 + col * COL, y: 41 + row * 15.5, w: 28.7, h: 11.5,
    });
  }
}

const scenes = Array.from({ length: 5 }, (_, i) => ({
  id: `scene-${i + 1}`, kind: 'button', label: `s${i + 1}`, note: 0x52 + i,
  x: 265.3, y: 41 + i * 15.5, w: 17.6, h: 11.5,
}));

const perTrack = tracks.flatMap(i => {
  const at = { kind: 'button', channel: i + 1 };
  const x = 5.4 + i * COL;
  return [
    { ...at, id: `clip-stop-${i + 1}`, label: 'stop', note: 0x34, x: x + 5.4, y: 120.5, w: 18, h: 12 },
    { ...at, id: `activator-${i + 1}`, label: String(i + 1), note: 0x32, x, y: 154.6, w: 12.3, h: 10.7 },
    { ...at, id: `crossfade-${i + 1}`, label: 'a|b', note: 0x42, x: x + 16.5, y: 154.6, w: 12.3, h: 10.7 },
    { ...at, id: `solo-${i + 1}`, label: 'solo', note: 0x31, x, y: 168.8, w: 12.3, h: 10.7 },
    { ...at, id: `arm-${i + 1}`, label: 'arm', note: 0x30, x: x + 16.5, y: 168.8, w: 12.3, h: 10.7 },
  ];
});

const faders = tracks.map(i => ({
  id: `fader-${i + 1}`, kind: 'fader', label: String(i + 1), cc: 7, channel: i + 1,
  x: 11.9 + i * COL, y: 185.7, w: 16, h: 62.6,
}));

const deviceKnobs = tracks.map(i => ({
  id: `device-knob-${i + 1}`, kind: 'knob', label: String(i + 1), cc: 0x10 + i,
  x: 296.3 + (i % 4) * COL, y: i < 4 ? 94.7 : 127, w: 17, h: 17,
}));

const deviceButtons = [
  ['device-left', '◂ dev'], ['device-right', 'dev ▸'], ['bank-left', '◂ bank'], ['bank-right', 'bank ▸'],
  ['device-on-off', 'on'], ['device-lock', 'lock'], ['clip-device-view', 'clip/dev'], ['detail-view', 'detail'],
].map(([id, label], i) => ({
  id, kind: 'button', label, note: 0x3a + i,
  x: 298.3 + (i % 4) * COL, y: i < 4 ? 156.5 : 174.5, w: 14, h: 6.3,
}));

const button = (id, label, note, x, y, w = 13.8, h = 6.3) => ({ id, kind: 'button', label, note, x, y, w, h });

export default {
  id: 'akai-apc40-mkii',
  name: 'APC40 mkII',
  maker: 'Akai Professional',
  match: ['apc40 mkii', 'apc40 mk2', 'apc40 mk ii'],
  width: 424,
  height: 254,
  controls: [
    ...trackKnobs,
    ...clips,
    ...scenes,
    button('stop-all', 'stop all', 0x51, 265.3, 120.5, 17.6, 12),
    ...perTrack,
    ...faders,
    { id: 'master', kind: 'fader', label: 'master', cc: 14, x: 266.5, y: 185.7, w: 16, h: 62.6 },
    button('pan', 'pan', 0x57, 298.3, 35.3),
    button('sends', 'sends', 0x58, 298.3, 54.1),
    button('user', 'user', 0x59, 298.3, 71.7),
    button('play', 'play', 0x5b, 330.5, 30.3, 13.8, 10.7),
    button('record', 'rec', 0x5d, 362.7, 30.3, 13.8, 10.7),
    button('session', 'session', 0x66, 394.9, 30.3, 13.8, 10.7),
    button('metronome', 'metro', 0x5a, 330.5, 54.4),
    button('tap', 'tap', 0x63, 362.7, 54.4),
    button('nudge-down', 'nudge-', 0x64, 330.5, 72.5),
    button('nudge-up', 'nudge+', 0x65, 362.7, 72.5),
    ...deviceKnobs,
    ...deviceButtons,
    button('shift', 'shift', 0x62, 362.7, 192.9),
    button('bank-lock', 'bank', 0x67, 394.9, 192.9),
    button('up', '▴', 0x5e, 310.5, 194, 10, 7.6),
    button('down', '▾', 0x5f, 310.5, 210.2, 10, 7.6),
    button('left', '◂', 0x61, 299.8, 202, 8.5, 8),
    button('right', '▸', 0x60, 322.7, 202, 8.5, 8),
    { id: 'crossfader', kind: 'fader', label: 'a / b', cc: 15, x: 343.8, y: 225.5, w: 55.6, h: 20 },
    { id: 'footswitch', kind: 'pedal', label: 'foot', cc: 64, x: 340, y: 1, w: 30, h: 6 },
  ],
};
