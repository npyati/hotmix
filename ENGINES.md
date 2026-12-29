# Engines

An engine is what turns HOT MIX's notes into sound. Everything above it is
shared and stays HOT MIX's: the document, chords and voicing, envelopes,
modulation, the sequencer, the bend wheel and pressure. An engine is a
component: it adds itself to the registry in `src/engine/dsp/next.js`, and
the app and `?engine=<name>` read the registry. There is no switch or
preference (Nick, Dec 24): the document never names an engine; the same document plays on any of them.

## The registry

```js
import { registerEngine, chooseEngine } from './src/engine/dsp/next.js';

const remove = registerEngine({
  name: 'acme',                          // lowercase; ?engine=acme chooses it
  description: 'one line for people',
  processors: 'browser',                 // 'hotmix' | 'browser': master and section filters, reverb, drive
  module: 'https://example.com/acme.js', // an AudioWorklet module to load first (or 'builtin', or { text })
  notes: { processor: 'acme-synth' },    // where notes go (below); null = a graph of nodes per note
});
chooseEngine('acme');
```

In the running app the same calls are on `window.hotmixEngines`
(`register`, `choose`, `list`, `chosen`), for trying an engine from the
console. A choice lasts for the visit and is never saved; an engine named
in the address but not registered yet plays the default until it registers.

The built-in engines:

| Name | processors | notes | module |
| --- | --- | --- | --- |
| `synth` (default) | `hotmix` | the Rust synth in one `hotmix-synth` node | `builtin` |
| `new` | `hotmix` | `null`: `voice.js`, browser nodes per note | `builtin` |
| `classic` | `browser` | `null` | none |

Until an engine's module (and, for `hotmix` processors, the built-in
worklet) has loaded into the AudioContext, and wherever AudioWorklet is
missing, the classic engine plays. Switching engines changes notes
started after the switch; notes already sounding ring out on the engine
that started them, which is then let go.

## The contract: a note engine

An engine with `notes` is driven by the synth host
(`src/engine/synth-host.js`). The host resolves the document into
patches, keeps which sound is in which patch slot, batches commands and
reaps notes. The engine only has to play.

`notes` is either `{ processor }`, an AudioWorklet processor name the host
builds a node for (no inputs, one stereo output, into the master chain), or
a function `(ctx, destination) => transport` for anything else (the
iPhone app's native synth). A transport (`src/engine/synth-transport.js`):

| Member | |
| --- | --- |
| `post(commands)` | Send a list of commands, in order. With `{ processor }`, they arrive as the node port's message. |
| `onmessage` | Set by the host. Call it with what the engine reports: `{ ended: [ids] }` when notes have finished sounding (required: the host frees slots and the engine counts voices by it), `{ refused: slot }` when a patch couldn't be read. |
| `dispose()` | Stop sounding and let go. |
| `node` | Optional: the AudioNode it plays through. |
| `kind` | Optional: `'worklet'`, or `'native'` for a synth outside the page. |
| `frameOf(when)` | Optional: the engine's sample frame for an AudioContext time, when its clock isn't the context's (`when × sampleRate`). |

### Commands

Each command is an array; a message is a list of them. Frames are sample
frames on the engine's clock (in a worklet, `currentFrame`), so notes start
on their sample. Ids are the host's, unique per note.

| Command | Meaning |
| --- | --- |
| `['patch', slot, data]` | The sound in slot `slot` (0..31) is `data`, a `Float32Array` in the flat patch format of `dsp/PATCH.md`. Sounding notes in that slot glide to it. Refuse what you can't read with `{ refused: slot }`. |
| `['on', id, slot, frequency, gain, velocity, midi, frame, overrides]` | Start note `id` with slot's sound at `frequency` Hz, at `frame`. `gain` is velocity and chord balance already applied (0..1); `velocity` 0..127 and `midi` (fractional) are for modulators; `overrides` is null or a `Float32Array` of the note's own values, six per oscillator: octave, attack, decay, sustain, release, unison, NaN where the patch's own applies (`encodeOverrides` in `src/engine/dsp/patch-format.js`). |
| `['off', id, frame, maxRelease]` | Release note `id` at `frame`; its release lasts at most `maxRelease` seconds (`Infinity`/absent: the patch's own). |
| `['stop', id, frame]` | Stop note `id` at `frame` with a short fade (voice stealing); report it ended. |
| `['glide', id, frequency, frame, seconds]` | Move note `id` to `frequency`, starting at `frame`, over `seconds` (0: at once). |
| `['unschedule', id, mask]` | Take back what is booked for note `id` that hasn't happened: bit 1 its start, 2 its release, 4 its stop, 8 its glide (15: all). |
| `['bend', position]` | The bend wheel, −1..1, for every note (the patch's `bendRange` says how far). |
| `['pressure', value]` | Channel aftertouch, 0..1. |
| `['notePressure', id, value]` | One note's aftertouch, 0..1. |
| `['control', index, value]` | A knob or pad read directly by modulators (`cc74`, `pad3`), 0..1: cc 0..127 at its number, pad n at 127 + n. |
| `['sample', slot, data, rate]` | A recording in sample slot `slot` (0..63): mono `Float32Array` at `rate` Hz. |
| `['clearSample', slot]` | Forget a recording. |
| `['dispose']` | The host is done: free everything. |

An engine ignores commands it doesn't know, so the host can add some
without breaking older engines.

`src/engine/dsp/synth-commands.js` runs these against HOT MIX's Rust synth
and is the reference; `src/engine/dsp/worklet.js` (`hotmix-synth`) is a
complete engine in about forty lines around it.

## What the Rust synth plays

`buildPatch` (`src/engine/synth-patch.js`) returns null for a note the
synth can't play, and `voice.js` plays that note instead. A note whose
oscillators go different ways (into different mixes, different sends), or
with an oscillator's own delay or reverb, is split
(`src/engine/synth-split.js`): one synth for each way, each playing only
its oscillators, and an oscillator's own delay or reverb is a chain shared
by its notes, as on browser voices. A start that lands a block late in one
of them catches its oscillators' phase up, so the parts stay together.

An oscillator's own distortion, pan, filters and crush run inside the
synth (`dsp/PATCH.md`, the effects extension). These still play on
`voice.js`: an oscillator's own chorus, flanger, phaser, eq, tape, shift or
compressor; an own effect whose setting is modulated; more than 3 own
effects on an oscillator, or 4 on a note; an oscillator heard on one way
driving one on another (FM, ring, sync), or a random, noise or random lfo
modulator read on two ways; harmonics, drawn shapes, and unison above 8;
a key's or note's own effects.

## A processor-only engine

An engine with `notes: null` plays notes as `voice.js` graphs and differs
only in its processors: `processors: 'hotmix'` builds HOT MIX's own
filters, reverb and drive (`hotmix-filter`, `hotmix-reverb`, `hotmix-drive`
in `src/engine/dsp/worklet.js`), `'browser'` the browser's own nodes.

## Checking an engine

`test/engine-parity.test.js` plays a set of documents through the browser
voices and through the Rust synth (offline, with `synth-commands.js`) and
compares what they play: the pitches, the oscillator count, and the
envelope's shape. A new engine can be added to it by giving it a way to
render offline. Differences it finds are bugs, or listed there as known.
