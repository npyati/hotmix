# How HOT MIX is built

HOT MIX is a static site: Vite, vanilla JavaScript, CodeMirror 6 for the
editor and the Web Audio API for sound. There is no backend. The one
server-side piece, the Claude panel's endpoint, exists only on the
development server.

The rule the code is built around: **the text is the instrument.** Every
edit re-parses the whole document into a fresh instance store, and
everything else (the sound, the panel, the editor's colours and
diagnostics) is drawn from that store. A panel control never holds a value
of its own; it edits the number in the text, and the text is parsed again.

## Data flow

```
                 schemas.js  (what exists, its ranges, units, defaults)
                     |
document text ---> parser ---> instance store ---> engine  (sound)
   ^   (CodeMirror)  |               |
   |                 |               +-----------> panel   (controls)
   |                 +--> source map, errors, warnings
   |                          |
   |                          +--> editor: diagnostics, section colours,
   |                                       cursor -> panel focus
   |
   +---- write-back: a slider, MIDI knob or Claude edit changes the text
```

1. **Edit.** `src/editor/editor.js` reports every change. `src/app.js`
   waits 60 ms for typing to settle (`scheduleSync`), then parses.
2. **Parse.** `parser.parse(text)` (`src/dsl/parser.js`) empties the store
   and rebuilds it. Pass 1 reads every line; pass 2 resolves names, since a
   name may be used above the line that declares it, then checks
   modulations, `arp` and `strum` references and unused components. It returns
   `{ success, errors, warnings, sourceMap }`.
3. **Apply.** `engine.applySnapshot()` (`src/engine/engine.js`) brings the
   running audio graph up to date: values change in place, and if the
   master chain's structure changed (a filter added, an effect renamed) a
   new chain is built and crossfaded in. Held notes follow the new values.
4. **Draw.** The panel (`src/ui/panel.js`) is regenerated for the section
   under the cursor, or for everything matching the panel filter. Errors
   and warnings become underlines in the editor
   (`src/editor/diagnostics.js`) and a line under it.
5. **Write back.** Moving a control calls
   `window.updateTextFromUIChange(type, name, attribute, value)` in
   `app.js`. The source map finds the line, `src/ui/write-back.js` works out
   the smallest change (only the value; comments, indentation and a
   variable's range stay), and the edit is dispatched with
   `uiEditAnnotation`. Annotated edits re-parse and update the sound at
   once but don't rebuild the panel, so a slider survives its own drag.
   MIDI knobs (`cc` sections) take the same path, batched to one write per
   frame and kept out of undo.

## Schemas: the single source

`src/dsl/schemas.js` declares every component (`oscillator`, `lfo`,
`lowpass`, `delay`...) and section (`master`, `arp`, `strum`, `bass`, `note`,
`key`, `pad`, `cc`) with its attributes: type, range, step, default, unit,
description, and how it takes modulation (`modulationUnit`,
`modulationTiming`, or `noModulation` with a reason). A loop at the bottom
gives every number `acceptsModulation`, and every section a `color`.

Everything else reads the schemas rather than repeating them:

- the parser validates and clamps against them;
- the panel picks a control for each attribute;
- the palette generates its *New ...* commands from the defaults;
- the editor's highlighting (`src/editor/language.js`) takes its keywords
  from them;
- Cmd/Ctrl+Up/Down (`src/editor/increment.js`) steps by their step and
  stops at their range;
- the component factory picks node builders by `role`;
- the syntax cheatsheet and the reference given to Claude
  (`src/ui/cheatsheet.js`, `syntaxMarkdown()`) are generated from them, and
  a test parses every block of that reference.

A number's `min` and `max` are where the panel's slider runs; `hardMin`
and `hardMax` (read through `textRange()`) say how far the text may go
past it, and the parser, the engine's clamps and the panel all read that.

An oscillator's `attack`, `decay`, `sustain` and `release` carry
`inherits: 'master'` and no default: unset, the voice uses master's.
Elements inherit unless set expressly.

## Modules

### `src/dsl/` — the language

| File | What it does |
| --- | --- |
| `schemas.js` | Components, sections, attributes, modulation rules. |
| `parser.js` | Text to store, in two passes; errors and warnings with line numbers and "did you mean"; trailing `#` comments; the source map. |
| `instance-store.js` | The parsed instrument: components by scope (global, or inside a `note`/`key`/`pad` section), section attributes, variables with ranges and per-section overrides, and a registry that keeps names unique. One shared `instanceStore`. |
| `expression.js` | Safe arithmetic over numbers and variable names (`rate vibrato_rate * 2`). |
| `chords.js` | Chord names and their intervals. |
| `tempo-sync.js` | Delay times and lfo rates written in bars or beats (`1/8 bar`), which follow master tempo. |
| `name-pool.js` | Words for naming what the palette inserts. |
| `loop.js`, `song.js` | The `loop` block (tracks, phrases, steps) and the `song` block that arranges it, parsed apart from the store. |
| `pattern-lines.js` | The lines that make a pattern from others (`play`, `then`, `speed 2x`, `every 4th time`), read and written out in full. |
| `pattern-turns.js` | What a pattern plays each time round: every line wraps the turn above it. A part whose patterns vary asks for each repeat's notes as it plays (`eventsAt`). |
| `follow.js` | Notes that follow an lfo (`follow drift in pitch by 1 octave`): the wave's height where a note falls, and what it does to the note. |
| `modules.js` | Modules and `use` lines, written out as text before anything is read. In a pattern, a module's settings go into its lines as they stand; elsewhere each becomes a variable. |
| `repeats.js` | `list`, `for each` and `repeat`: what each time round stands for. `modules.js` writes the lines out. What either writes is marked `made`, or listed in the store's `generated`, as it has no line of its own to edit. |
| `timing.js` | What a step can be (plain or triplet) and how it is written; where a swung step falls, and back. Scores hold plain-grid positions only: swing is applied as notes are booked. |
| `output.js` | `output midi fm channel 2` on a track or instrument: where its notes go (the synth, MIDI or both). |

A `device pads = launchpad` line names a MIDI device by a piece of its
port name; the lines under it (`clock in`, `clock out`, `sends cc 74
cutoff`) go into the store's `devices`. A `pad`, `cc` or MIDI `key`
section with `from pads` has its own scope, `cc_74 from pads`, so each
device can have its own section of the same number.

The source map is `Map<line, node>`, where a node is a section, component,
variable, attribute or modulation line, and an attribute's node points to
its owner. The app uses it to focus the panel on the cursor's section, to
find the line a control writes to, and to place diagnostics.

### `src/engine/` — the sound

| File | What it does |
| --- | --- |
| `engine.js` | `AudioEngine`: the master chain, notes and voices. `noteOn` works out the chord (held key or pad, then `note c4`, then `note c`, then master), voices it, and returns a handle holding every voice it started, so `noteOff` never recomputes anything. Arpeggios, strums and the bass line are scheduled here. Voice stealing past 64 voices. Glide and one note at a time (`voices mono`, legato moves the sounding voices), the velocity curve, aftertouch, and master's envelopes, which start again with a note after silence. |
| `voice.js` | One sounding tone: oscillator, its own filter (one per note), envelope, volume, velocity and chord balance, section effects. Re-reads the store on `refresh()`, so a held note follows edits. |
| `packs.js`, `zip.js` | Sample packs: a zip (read by our own small reader) or folder of sounds, kept in a database of its own, `hotmix-packs`. Pack sounds are decoded only when heard or added; one a document uses is copied into the samples (`samples.js`). `src/kit.js` writes several as a kit and `src/ui/samples-dialog.js` lists them. `src/instrument-zip.js` saves and opens an instrument with its sounds (`.hotz`). |
| `component-factory.js` | Builds Web Audio nodes for components by role: processors (filters, effects, compressor) and modulators (lfo, noise, envelope, random, steps, and the built-in velocity, key, bend, pressure and a controller's `cc74` or `pad3`), each through a lowpass when it has a `slew`. Chorus, flanger, phaser, eq and tape are the browser's own nodes; crush and shift are HOT MIX's processors whichever engine is chosen. The master limiter. |
| `lfo-wave.js` | An lfo started at a phase, falling (`wave down`) or free-running (`retrigger off`), drawn as a PeriodicWave from its harmonics. |
| `modulation.js` | One reading of modulation for every attribute: its own line plus any on the variables it uses. `live` modulations connect a node to an AudioParam; `note` ones (envelope times, octave, arpeggio rate) are computed as each note or step starts. |
| `envelopes.js` | ADSR scheduling that records breakpoints, so a release starts from the exact current level without clicks. The envelope modulator's whole shape (delay, hold, curve, repeat), scheduled (`scheduleEnvelope`) and read at a moment (`envelopeAt`) from one drawing. |
| `voicing.js` | Chord voicing as pure functions: close, open, drop2, spread, register, voice leading. |
| `transport.js` | Lookahead scheduler for arpeggio and bass steps; times are absolute, so the engine's `when` arguments work for scheduled and live notes alike. |
| `loop-player.js`, `track-player.js` | Play a loop's tracks, phrases and song sections on the transport, through the engine's voices. A track can name an `instrument`. |
| `resolve.js` | Turns a stored value (number, variable, expression, a length in bars) into a number for a given scope, kept inside the attribute's range. |
| `param.js`, `noise.js` | Smooth AudioParam changes; the shared noise buffer, and the held-value buffers `random`, `steps` and an lfo's `wave random` play. |
| `dsp/` | The Rust crate that holds HOT MIX's own signal processing: a zero-delay-feedback state-variable filter with soft saturation, an 8-line feedback-delay-network reverb, the distortion curve at 4x oversampling, a bit crusher, a pitch shifter, band-limited oscillators (PolyBLEP, levelled to match the browser's), and `tone`, one oscillator of a note with its filter, envelope and level. One source for every platform: it builds to WebAssembly for the web and to a static library for native apps, through the C functions in `dsp/src/ffi.rs`. |
| `src/engine/dsp/kernel.wasm.js` | The crate built to WebAssembly, as base64, with a hash of the Rust sources. Generated by `npm run build:dsp` (needs Rust) and committed, so the site builds without Rust; a test fails when the Rust has changed since. |
| `src/engine/dsp/kernel.js` | Loads the WebAssembly synchronously (it needs no imports, and an AudioWorklet can't fetch) and wraps the Rust processors as JavaScript classes that own memory inside the module and free it. |
| `src/engine/dsp/worklet.js` | The AudioWorklet processors (`hotmix-filter`, `hotmix-reverb`, `hotmix-drive`, `hotmix-crush`, `hotmix-shift`) running the Rust processors on the audio thread. Bundled with its imports into one script: by Vite (`?worker&url`) for the site, by esbuild for the iPhone app. |
| `src/engine/dsp/next.js` | The engine registry and switch. Engines add themselves (`registerEngine`): `synth` (the default: every note in the Rust synth), `new` (the processors above, notes as browser nodes), `classic` (the browser's own nodes), and any other, such as a worklet loaded from a URL. The choice is saved, `?engine=...` sets it for a visit, and until what an engine needs has loaded, or where AudioWorklet is missing, the classic processors are built. The contract is in `ENGINES.md`. |
| `src/engine/dsp/synth-commands.js` | The synth's commands (`patch`, `on`, `off`, `stop`, `glide`, `bend`...) run against the Rust synth: the `hotmix-synth` worklet uses it, and so do the tests that render offline. |
| `dsp/src/synth/` | The Rust synth: a fixed pool of voices (oscillators with unison, filters, envelopes) and their modulators (lfo, noise, envelope, random, steps, velocity, key, bend, pressure, and knobs and pads read directly) routed in the units of `modulation.js`, rendering every note of up to 32 sounds in one pass. Allocates nothing while rendering. `audio.rs` is oscillators driving oscillators every sample (FM, ring, hard sync) and noise you can hear; only this engine plays them. Its patch format is in `dsp/PATCH.md`. |
| `src/engine/dsp/patch-format.js` | The synth's patch and a note's own note-time values in their flat form, in plain JavaScript, so the page describes sounds without loading the WebAssembly. |
| `routing.js` | Sends, mixes and feedback (CL-60): where each oscillator goes (its own `into` and `send`, else its instrument's, else its track's), and the graph of mixes, send returns and limited feedback loops built with master's chain. A routed note plays on a synth of its own for its route, whose output goes into the mix and to the sends (CL-91); one whose oscillators go different ways plays as browser Voices. |
| `src/engine/synth-patch.js` | Reads the document as `voice.js` does (oscillators, filters, inherited envelopes, modulation routes) and builds the patch for each sound. |
| `src/engine/synth-transport.js` | Where a synth host's commands go: a worklet node running a named processor, or a transport an engine brings (the iPhone app's native synth). |
| `src/engine/synth-host.js` | The engine interface, and the page side of the synth engine: one `hotmix-synth` node, which sound sits in which patch slot, patches resent when the document changes (held notes glide), commands batched, notes reaped when the synth reports them ended. |
| `src/engine/synth-voice.js` | A note the synth plays, shaped like a `voice.js` Voice for the engine and the players; each call becomes a command to the synth. Notes with effects in their own note or key section still play as Voices. |

The master chain is
`voices -> bus -> [compressor] -> [filter] -> [effect] -> [volume modulation] -> [limiter] -> master gain -> output`.
Mixes and send returns (`routing.js`) play into the head of that chain, so
master still finishes everything; a voice routed into a mix or a send
reaches it through a permanent input the engine keeps for each name.

### Three engines

Everything above the processors (notes, chords, voicing, envelopes,
modulation, the transport and the sequencer) is one engine. Only the
processors differ: the component factory builds HOT MIX's own (filters,
reverb, distortion; the delay's repeats darken, and each oscillator drifts
a few cents) when the new engine is chosen and loaded, and the browser's
built-in nodes otherwise. Their params are AudioParams either way, so
modulation, write-back and live edits don't know the difference. A
processor's signature names its engine, so switching rebuilds the master
chain; notes started after the switch use the new choice. There is no switch
on screen: `?engine=` in the address or `window.hotmixEngines` in the console
chooses one for a visit ([ENGINES.md](ENGINES.md)).
The visualizer and recorder tap the master gain.

In the browser, each AudioWorklet node carries a fixed cost that the
browser's own nodes don't: a bare node with no processing costs about as
much as an oscillator, a filter and two gains together. So one node per
oscillator (tried Dec 20: the crate's `tone`, a band-limited oscillator
with its filter, envelope and level) is no faster than the browser's
nodes, and the web app doesn't use it yet. The way to a faster engine is
one node that plays many notes at once: the `synth` engine (Dec 20), which
renders 32 notes with vibrato and a filter envelope in about 55% of the
browser nodes' time. It is now the default ([ENGINES.md](ENGINES.md)), and
the iPhone app runs the same synth natively, with no nodes at all.

### `src/editor/` — the text

| File | What it does |
| --- | --- |
| `editor.js` | The CodeMirror setup, and `uiEditAnnotation`, which marks edits that came from the panel. |
| `language.js` | Highlighting and `#` comment toggling. |
| `diagnostics.js` | Parse errors and warnings as underlines and gutter marks. |
| `palette.js` | The `/` and Cmd/Ctrl+P command palette. *New* commands come from the schemas; the app passes in the rest. |
| `hints.js`, `palette-context.js` | What can be written at the cursor, read from the text and the schemas, and the change each hint makes. The desktop palette, the phone's write bar and the iPhone app all offer these. `test/hints.test.js` takes every one and parses the result. |
| `format.js` | *Format Document*: rebuilds indentation from the nesting and tidies spacing and blank lines without changing meaning. |
| `increment.js` | Cmd/Ctrl+Up/Down nudges the number under the cursor. |
| `doc-merge.js` | Applies outside edits (Claude, Format) as small diffs, so the caret and undo behave. |
| `variable-links.js` | A variable's name links to its definition (Cmd/Ctrl-click or F12). |
| `section-colors.js`, `appearance.js` | Section colour dots; text size and line spacing. |
| `loop-edits.js` | Text edits the sequencer makes: add a loop, track, phrase or song, append and extend steps. |
| `palette-context.js`, `component-drop.js` | What the component palette (`src/ui/tray.js`) offers at the cursor, and where a dragged component lands. Pure functions of the text. |
| `auto-names.js` | Shows, faintly, the name the parser gave a component written without one. |
| `fold.js` | Folding by indentation. |
| `locked.js` | `locked` under a section keeps typing and the panel from changing it. |

### `src/ui/` — everything around the text

| File | What it does |
| --- | --- |
| `menus.js` | The top bar's file, view and help menus. |
| `status.js` | The instrument's name beside the wordmark, its unsaved dot, and short messages. |
| `search-dialog.js` | Search: instruments and modules, saved here, published or among the starters, to open, copy or use. |
| `tray.js`, `write-bar.js` | The component palette left of the text, and its counterpart on a phone, above the on-screen keyboard. |
| `play-mode.js`, `touch-controls.js` | Play mode, and the document's knobs, pads and keys as controls to click or touch. |
| `panel.js`, `panel-layout.js` | The instrument panel, generated from the store and schemas. |
| `write-back.js` | Pure functions for panel-to-text edits. |
| `filter.js` | The panel filter field. |
| `help.js`, `cheatsheet.js`, `dialog.js` | The About dialog, the schema-generated syntax cheatsheet, and the focus handling they share. Only one is open at a time. |
| `notice.js` | The one-line status under the editor ("Yours is kept as ..., go back"). |
| `readout.js` | What is playing, shown above the keyboard. |
| `visualizer.js`, `scope-displays.js`, `signal-analysis.js` | The live display: Terrain or Trace, a tap switches between them. |
| `sequencer.js`, `track-list.js`, `song-map.js` | The loop sequencer under the panes: play and stop, try and write, the tracks and the song map. |
| `section-colors.js` | A colour for every section, from `color` or picked automatically. |
| `themes.js`, `theme.js` | Design tokens: Ruled, the one look, by day or night. |
| `spread.js` | Spread: the document's top-level blocks (`topBlocks`) in columns by type (variables, sound, motion, filters, effects, sections, sorted by the schemas' roles), in place of the panes. Read-only; a click goes to the block. |
| `preferences.js` | The Preferences dialog, drawn from `preferenceSections()`, a plain description of every setting in `src/prefs.js`. |
| `claude-panel.js` | The Claude chat panel (see below). |
| `controller-view.js`, `controller-bind.js` | The controller drawing: any controller in `src/controllers/` drawn as lines, parts bound in the document in their section's colour, a click opens a picker that writes `cc`, `pad`, `note` or master `bend` into the text; moving a part lights it and teaches a knob its real cc. The text edits are pure functions in `controller-bind.js`. |

### `src/controllers/` — controller drawings

One data file per controller (`arturia-minilab-mk2.js`): its port-name
match, size in millimetres and every part with what it sends. `index.js`
lists them and builds the generic drawing for a controller nobody has drawn;
`spec.js` validates a file and lays out keys. The format, for contributors,
is in `src/controllers/README.md`.

### `src/` — the app

| File | What it does |
| --- | --- |
| `main.js` | Entry point: fonts, then `app.js`. |
| `app.js` | Wires it all together: the parse and apply pipeline, write-back, the computer keyboard and MIDI (notes, bend, sustain, pads, CC, each device's own sections, the clock in and out, `sends cc`), recording, the instrument library, share links, palette commands and layout. |
| `midi-devices.js` | Which document device a port is, and the section a message from it reaches (one `from` it, else one for any device); the values `sends cc` lines send. |
| `midi-out.js` | MIDI out: notes timed on the audio clock with their note-offs on the transport, so a stopped loop takes them back; clock out (24 ticks a beat, start, stop) and clock in (tempo over a beat, start, continue, stop). |
| `seed-document.js` | The instrument a first visit opens with. |
| `presets.js` | The starters, plain documents like the seed. |
| `first-light.js` | The First Light starters: a multi-track loop and its full song. |
| `track-instruments.js` | The sounds a track can choose, and new instrument definitions. |
| `instruments.js` | The named-instrument library in localStorage. Unnamed work about to be replaced is kept there as "untitled, <date>". |
| `prefs.js` | Every personal setting (night, engine, phone mode, editor text, layout, keyboard octave, autosave, MIDI inputs and learned pads) as one versioned object under `hotmix.prefs`. The first load moves the old one-key-per-setting storage in. Preferences never go in the document; moving them to an account means swapping the storage. |
| `instrument-file.js` | `.mix` files: the document as plain text, named after the instrument. |
| `share.js` | Share links: the document, deflate-compressed and base64url-encoded, in `#doc=`. Older uncompressed links still open. |
| `remix.js` | Taking a section from another instrument (a file, a link or a saved one, opened beside the document and listed in the component palette): with the components and variables it names, renamed where a name clashes, a one-of-a-kind section replacing the document's, and `# from <name>` at the top. Pure functions of the two texts. |
| `pwa.js` | Registers the service worker in a build and says "updated" when a newer release takes over an open page. |
| `release.js` | The release this build is (`releases.json`), the `# HOT MIX release <n>` line files and links carry, and where a document belongs: earlier releases are live at `v/<n>/` (see `RELEASES.md`). |
| `rewind.js` | Rewind: earlier states of the document kept in this browser across sessions, capped, for the **Rewind…** command. |
| `dx7.js` | DX7 patches (`.syx`, a single voice or a bank of 32) read and written out as documents: six oscillators, modulators at `volume 0` driving carriers' pitch. The approximation is in `docs/oscillators.html#dx7`. |

The working document autosaves to localStorage (`hotmix.doc`) on every
parse, unless autosave is off in Preferences.

## Installed and offline

`public/manifest.webmanifest` makes HOT MIX installable to the dock or
home screen. The build writes a service worker (`scripts/sw-plugin.mjs`
fills `scripts/sw-template.js` with the build's id and its app shell:
the page, every script and stylesheet, the worklet with the Rust synth,
the Latin fonts and the icons). Pages come from the network first, so a
release arrives whenever there is a connection; hashed files under
`assets/` come from the cache. Each build has its own cache: a new worker
takes over at once and deletes the older ones. The worker is served with
`Cache-Control: no-cache` (`public/_headers`). The dev server has no
service worker.

The line under "playing" (`src/ui/perf-line.js`) shows the latency the
browser reports (`baseLatency` plus `outputLatency`), the voices sounding
of the 64 allowed, and, in Chrome, the render load
(`AudioContext.renderCapacity`). `test/synth-budget.test.js` renders 32
heavy notes in the Rust synth and fails if it gets several times slower.

## The Claude panel

`claude-live-plugin.js` is Vite dev-server middleware. For each chat it
writes the document and a generated `SYNTAX.md` into its own folder under
`.claude-live/`, runs the local `claude` CLI headless with file tools
confined to that folder, and streams the reply back. Edits the CLI makes to
the document are pushed into the editor mid-turn through `doc-merge.js`.
The endpoint answers only requests from this machine (a loopback address,
a local Host, and no other site's Origin), since the CLI runs as you. A production build has no endpoint, and the
panel's button explains how to run HOT MIX locally instead.

## Tests

`npm test` runs Vitest in Node (`test/`). The engine tests use a fake
AudioContext (`test/helpers/fake-audio.js`). The seed document, every
starter and every block of the syntax reference must parse without errors
or warnings, so a language change that breaks one fails the build.
`e2e-driver.html` and `audio-render-test.html` are manual in-browser
harnesses for the dev server.

## Adding things

- **A new attribute:** add it to the schema. The parser, panel, palette,
  highlighting and cheatsheet pick it up. If it is a number the engine must
  hear, read it where the node is built (`component-factory.js` or
  `voice.js`).
- **A new component type:** a schema entry with a `role`, and a builder in
  `component-factory.js` if it makes a new kind of node.
- **A new section type:** a schema entry in `TRIGGER_SCHEMAS`, and the
  engine code that gives it meaning.
