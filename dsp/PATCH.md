# The synth's patch

A patch is one sound, as the Rust synth (`dsp/src/synth`) plays it. The
host resolves it from the document first: every variable, inheritance
(an oscillator's envelope from master or its instrument), key-section
override and note-time modulation is already settled into plain numbers.
The synth never sees the language.

The JavaScript wrapper (`Synth.setPatch` in `src/engine/dsp/kernel.js`)
takes it as a plain object and encodes it as a flat list of numbers for
the C function `synth_set_patch`. Native hosts write the flat list
directly.

## As an object

```js
{
  drift: 3,          // cents: each oscillator of each note is tuned up to this far off
  bendRange: 200,    // cents the bend wheel moves every oscillator at full throw
  oscillators: [{
    wave: 'sawtooth',      // sine | square | sawtooth | triangle | pulse | noise
    color: 'white',        // with wave noise: white | pink
    duty: 50,              // a pulse's width, percent (1..99)
    octave: 0,             // whole octaves
    detune: 0,             // cents (the voice's detune + pitch + key pitch)
    volume: 100,           // percent (the oscillator's volume x the key's volume)
    unison: 1,             // copies, 1..8
    spread: 20,            // cents from the lowest copy to the highest
    width: 100,            // percent: how far the copies spread left and right
    filter: null,          // or { mode: 'lowpass' | 'highpass' | 'bandpass' | 'notch', cutoff: Hz, resonance }
    envelope: { attack: 0.01, decay: 0.1, sustain: 0.8, release: 0.3 },  // seconds; sustain 0..1
    sample: null,          // or { slot: 0..63 | null, loop: false }: play a recording, not the wave
    effects: [             // its own effects, in order, after the envelope and before the volume (at most 3; 4 a note)
      { kind: 'distortion', amount: 60, mix: 1 },          // drive.rs's curve; mix 0..1, linear
      { kind: 'pan', position: -0.5 },                     // -1..1, as a StereoPannerNode
      { kind: 'filter', mode: 'lowpass', cutoff: 800, resonance: 0.7 },  // a band arrives as centre and Q
      { kind: 'crush', bits: 8, rate: 0.5, mix: 1 },       // crush.rs
      // These take their settings as the language writes them (percent, dB, ms):
      { kind: 'chorus', rate: 0.8, depth: 30, mix: 50 },   // and flanger, phaser: Hz, percent, percent
      { kind: 'eq', low: 0, mid: 0, high: 0, tilt: 0 },    // dB
      { kind: 'tape', wobble: 20, flutter: 10, hiss: 5, saturation: 30 },
      { kind: 'shift', pitch: 1200, mix: 50 },             // cents
      { kind: 'compressor', threshold: -20, ratio: 12, knee: 30, attack: 3, release: 250 },
    ],
  }],
  modulators: [
    { kind: 'lfo', wave: 'sine', rate: 5, depth: 10 },
    { kind: 'noise', rate: 2, depth: 25 },
    { kind: 'envelope', attack: 0.1, decay: 0.1, sustain: 0.5, release: 0.2, depth: 100 },
    { kind: 'velocity' }, { kind: 'key' }, { kind: 'bend' }, { kind: 'pressure' },
    // The modulator extension (below):
    { kind: 'random', rate: 4, depth: 10 },                   // a new value each step, held
    { kind: 'steps', rate: 4, depth: 100, values: [0, 700, 1200] }, // rate: steps a second
    { kind: 'control', source: 'cc74' },                      // a knob (cc0..cc127), pad (pad1..pad64), knob1..knob64, slider1..slider64 or wheel, 0..1; tilt or lean, -1..1
    // and on any modulator: slew (seconds); on an lfo: wave 'down' or
    // 'random', phase (cycles), free (runs freely); on an envelope: delay,
    // hold (seconds), curve (-100..100), repeat
  ],
  routes: [
    // source: a modulator's index; target: an oscillator's detune, volume,
    // cutoff, resonance or duty, or a modulator's rate or depth
    { source: 0, target: { oscillator: 0, param: 'detune' }, unit: 'cents', amount: 1 },
    { source: 2, target: { modulator: 0, param: 'depth' }, unit: 'absolute', amount: 1 },
    // from: 'oscillator': source is an oscillator's index, read every sample
    // (FM into detune, ring into volume, hard sync into sync); see below
    { source: 1, from: 'oscillator', target: { oscillator: 0, param: 'detune' }, amount: 3 },
  ],
}
```

A modulator's value is its shape times its depth, as in
`src/engine/modulation.js`: an lfo -1..1, noise -1..1, random -1..1, steps
value/100, an envelope 0..1, a control 0..1 (as depth 100);
velocity (0..127 → 0..1), key ((midi − 60) / 12), bend (−1..1) and
pressure (0..1) count as depth 100. A route adds
`deltaFor(unit, value × amount, base)` to its target, where base is the
target's own value (1 for volume, which scales the oscillator's level as
voice.js's tremolo gain does).

Units: `absolute` and `cents` add the value; `percentage` adds value/100 of
the base; `frequency` adds value/100 of the base (440 when the base is 0);
`steps` adds value/100.

## Flat form

All numbers are 32-bit floats. Indices and enums are whole numbers.

| Part | Count | Fields |
| --- | --- | --- |
| Header | 8 | version (1), oscillators, modulators, routes, drift, bendRange, modulator extension (1 when it follows the routes, else 0), effects extension (1 when it follows, else 0) |
| Oscillator | 16 each | wave (0 sine, 1 square, 2 sawtooth, 3 triangle, 4 pulse, 5 white noise, 6 pink noise), octave, detune, volume, unison, spread, width, filter mode (0 lowpass, 1 highpass, 2 bandpass, 3 notch, −1 none), cutoff, resonance, attack, decay, sustain, release, field 14 (a sample: its slot + 1, 0 none; a wave: a pulse's duty in percent, 0 reads as 50), sample flags (0 a wave; 1 a sample, +2 looped) |
| Modulator | 8 each | kind (0 lfo, 1 noise, 2 envelope, 3 velocity, 4 key, 5 bend, 6 pressure, 7 random, 8 steps, 9 control), lfo wave (0 sine, 1 square, 2 sawtooth, 3 triangle, 4 down, 5 random) or a control's index (cc 0..127 at its number, pad n at 127 + n, knob n at 191 + n, slider n at 255 + n, wheel 320, tilt 321, lean 322), rate (steps: steps a second), depth, attack, decay, sustain, release |
| Route | 8 each | source, target kind (0 oscillator, 1 modulator), target index, param (oscillator: 0 detune, 1 volume, 2 cutoff, 3 resonance, 6 duty, 7 sync; modulator: 0 rate, 1 depth), unit (0 absolute, 1 cents, 2 percentage, 3 frequency, 4 steps), amount, source kind (0 a modulator, 1 an oscillator: see below), 0 |

When the header's field 6 is 1, the modulator extension follows all the routes (after the oscillator routes, the last of them):

| Part | Count | Fields |
| --- | --- | --- |
| Modulator extension | 8 each modulator | slew (seconds), phase (an lfo's, in cycles), retrigger (1, or 0 for an lfo that runs freely), delay, hold (an envelope's, seconds), curve (−100..100), repeat (1 on), steps (a steps modulator's number of values, 1..64) |
| Step values | each steps modulator's, in order | its values, as written (read /100 x depth) |

When the header's field 7 is 1, the effects extension follows (after the modulator extension, if there is one):

| Part | Count | Fields |
| --- | --- | --- |
| Effects | each oscillator, in order | its number of effects (0..3), then for each its kind and values. Kinds 0 to 3 take 4 numbers: kind (0 distortion, 1 pan, 2 filter, 3 crush), then distortion: amount, mix, 0; pan: position, 0, 0; filter: mode (as an oscillator's), cutoff, resonance; crush: bits, rate, mix. Kinds 4 to 10 take 6: kind (4 chorus, 5 flanger, 6 phaser, 7 eq, 8 tape, 9 shift, 10 compressor), then chorus, flanger, phaser: rate (Hz), depth, mix (percent), 0, 0; eq: low, mid, high, tilt (dB), 0; tape: wobble, flutter, hiss, saturation (percent), 0; shift: pitch (cents), mix (percent), 0, 0, 0; compressor: threshold (dB), ratio, knee (dB), attack, release (ms) |

A mono oscillator (one copy) stays mono through a distortion, filter or
crush, and through a phaser, eq, tape or shift. It becomes stereo at a pan,
as a StereoPannerNode makes it, and at a chorus, flanger or compressor. A
voice holds 4 effects' state in all; the host never sends a note more.

Kinds 4 to 10 (`dsp/src/synth/effects.rs`) sound as the browser's nodes make
them in `component-factory.js`; `scripts/own-effects-reference.mjs` renders
those in a real browser for `test/synth-own-effects.test.js` to compare. Their
sweeps start at 0 with the note. They hold the sound for a moment, so a note
ends once its envelope has and that moment has passed (at most 60 ms for each
effect, and a 5 ms fade); tape hiss lasts as long as the note is held.

The memory they hold the sound in is allocated by `Synth::set_patch`, for the
effects a patch names. A native host swaps patches on its audio thread, where
nothing may allocate, so `NativeEngine::new` reserves it all at the start
(`Synth::reserve_effects`: about 7.5 MB at 48 kHz).

A steps modulator without the extension is refused. A free-running lfo's
phase counts from the synth's clock (`synth_set_frame`); a knob or pad is
set with `synth_set_control(index, value)`, 0..1.

Limits: 8 oscillators, 8 unison copies, 16 modulators, 32 routes, 80
notes at once. A patch past them, or with a route to a part that isn't
there, is refused (`synth_set_patch` returns 0).

## Oscillators driving oscillators

A route whose field 6 is 1 has an oscillator as its source (Dec 23,
`dsp/src/synth/audio.rs`). The synth reads it every sample, not every
control step. Its target is an oscillator, and its param says what it
does:

- 0 (detune): FM, as phase modulation, as the DX7 does it. The target's
  phase moves by `amount × signal` radians, so the amount is the index.
- 1 (volume): ring modulation. The target's level is multiplied by
  `(1 − amount) + amount × signal`: amount 1 is the two multiplied, less
  keeps some of the target itself (AM).
- 7 (sync): hard sync. The target starts its cycle again each time the
  source does (its first unison copy), to the fraction of a sample.

The source's signal is its sound (its wave or recording through its own
filter, times its envelope and tremolo) without its volume, so a
modulator at volume 0 is silent and drives as hard. An oscillator may
drive itself (feedback: the average of its last two samples, as the DX7
does) or one that drives it (one sample late). Otherwise each source
plays before what it drives. These routes come after every modulator's
route (a patch with one before is refused), so their live amounts
(`synth_set_param` kind 2) are numbered after the modulators' routes.
They count towards the 32 routes.

Noise (wave 5 white, 6 pink) has no pitch: detune, octave and FM don't
move it, and sync doesn't start it again. Each unison copy is its own
noise.

## Samples

A sample oscillator plays a recording instead of its wave. The host loads
recordings into the synth's 64 sample slots with `synth_set_sample(slot,
data, len, rate)` (mono floats at their own rate; copied, so the host can
free its buffer) and names a slot in the oscillator's last two fields. A
recording plays at its own speed when the oscillator's frequency is c4
(261.63 Hz: the note's frequency times its octave and detune); other
notes speed it up or slow it down, which moves its length with its pitch,
as tape does. The host folds the sample's root note into detune (100 cents
per semitone the root is below c4) and cuts start and end into the data it
loads. Past the end it is silent, unless looped (from the end back to the
start). A sample oscillator whose slot is empty, or not loaded, is silent.

## Changing a patch while notes sound

Send the whole patch again. Notes already sounding keep what was read
when they started (waves, octaves, envelope times, unison count, filter
mode, lfo waves). The live values (detune, volume, cutoff, resonance,
spread, width, duty, rates, depths, amounts) glide to the new ones over about
20 ms, as a typed number does in the JS engine, when the new patch has the
same number of oscillators, modulators and routes; otherwise they jump.
`synth_set_param` moves one live value the same way.
