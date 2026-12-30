# HOT MIX

A synth you write. The instrument is a few lines of indented text: each
line becomes sound, every number gets a control in the panel beside it, and
a keyboard runs along the bottom. Play it with your computer keys, a MIDI
controller or a touch screen.

- **https://play.hotmix.studio/**: the instrument.
- **https://hotmix.studio/**: the homepage.
- **https://hotmix.studio/i/**: Instruments, where people publish what they
  write, and play and copy each other's.
- **https://play.hotmix.studio/docs/**: the guide to the language and every
  command.

## An instrument

```hotmix
variable brightness = 2400 [300, 9000]

oscillator
  wave sawtooth
  lowpass brightness
    resonance 4

master
  delay 1/8
  reverb 2s

knob 1
  controls brightness
```

A sawtooth through a lowpass filter, with a delay and a reverb on
everything. `brightness` is a variable with a range; the filter reads it,
and the first knob of whatever controller is plugged in moves it. Drag a
slider in the panel and the number in the text changes with it: the text is
always the instrument.

This is the short form. A component without a name gets one, and a filter
or effect written under an oscillator or `master` is defined and used there
in one line. Larger instruments name their parts (`lowpass tone`) and share
them.

## What it can say

- Oscillators, filters and effects, wired however you like: `send`, `mix`,
  `into`, `feedback`, and FM, ring and sync between oscillators.
- Movement: `lfo`, `envelope`, `random`, `steps`, and `velocity`, `key`,
  `bend` and `pressure` as sources. Almost any number takes a `modulation`.
- Chords on keys and pads, with strums, arpeggios and a bass line, voicing
  and voice leading.
- Loops, tracks, phrases and songs, written in the document; `pattern` step
  sequences and `scene`s.
- Keys and scales: `key d minor` with `chords on` turns every note into the
  chord built on it, and a pad can play a step of the key (`chord IV`).
- Samples and kits, from your own sounds.
- Modules, lists and repeating lines, so a part can be written once and
  used again, or brought in from someone else's instrument with `use`.
- Variables with ranges or choices, and math between them.

An instrument saves as a `.hot` file, which is its text. *Save with Sounds*
makes a `.hotz`: the same text with the sound files it uses.

## Controllers

`knob 1`, `slider 1` and `wheel` name a controller's parts by their place,
so a shared instrument works on any controller. Nearly fifty controllers are drawn
in `src/controllers/`, so the app knows which cc each knob sends; one that
isn't drawn learns them once (Controller, learn knobs). `pad 3` and
`key c1` make chord keys and buttons. `device fm = fm-1` names a device, so
two controllers can each have their own bindings with `from`. MIDI goes out
too (`output midi fm`), and `clock in` and `clock out` follow or send MIDI
clock. Everything the document binds also shows above the keyboard to click
or touch, so an instrument plays with no hardware.

## The sound

Notes play in a synth written in Rust (`dsp/`), compiled to WebAssembly and
run in an AudioWorklet. Notes it can't play yet fall back to the browser's
own audio nodes. [ENGINES.md](ENGINES.md) explains the engines and how to
add one.

## Running it

You need Node.js 22 or later.

```sh
npm ci          # install
npm run dev     # start at http://localhost:5173
npm test        # run the tests
npm run build   # build the site into dist/
```

The compiled synth is committed (`src/engine/dsp/kernel.wasm.js`), so the
site builds without Rust. After changing anything in `dsp/`, run
`npm run build:dsp`, which needs Rust from rustup with the
`wasm32-unknown-unknown` target.

Pushing to `main` releases both sites through Cloudflare: the root
`wrangler.jsonc` is play.hotmix.studio, `home/` is hotmix.studio and
Instruments (see [home/README.md](home/README.md)). GitHub runs the tests on
every push.

Run locally, the *claude* button (Cmd/Ctrl+J) opens a chat with a code
agent that edits the instrument as you watch. It uses
[Claude Code](https://claude.com/claude-code) unless you choose another.

### Wire your code agent

The `HOTMIX_AGENT` variable picks the agent when you start the dev server.
Install the agent's command and sign in to it once in a terminal first.
The agent works in its own folder under `.claude-live/`, one per chat,
and can change only the instrument there.

**Claude Code** (the default). Install it, run `claude` once to sign in,
then `npm run dev`. The panel's menu picks Haiku, Sonnet or Opus.

**Codex.** Install the [Codex CLI](https://developers.openai.com/codex/cli)
(`npm i -g @openai/codex`), run `codex` once to sign in, then start
HOT MIX with `HOTMIX_AGENT=codex npm run dev`. It runs `codex exec` in
its workspace-write sandbox, so it writes only in the chat's folder.

**Gemini.** Install the [Gemini CLI](https://github.com/google-gemini/gemini-cli)
(`npm i -g @google/gemini-cli`), run `gemini` once to sign in, then start
HOT MIX with `HOTMIX_AGENT=gemini npm run dev`. It may edit files
without asking; shell commands are refused.

For Codex and Gemini, `HOTMIX_AGENT_MODEL` sets the model, for example
`HOTMIX_AGENT_MODEL=gemini-2.5-flash`. Without it they use their own default.

**Anything else.** Give a command line:
`HOTMIX_AGENT=custom HOTMIX_AGENT_COMMAND='my-agent --headless' npm run dev`.
It runs through `/bin/sh` in the chat's folder, which holds
`instrument.mix` (the instrument it edits) and `SYNTAX.md` (the language).
The message arrives on stdin. HOT MIX's instructions for the agent are in
`$HOTMIX_SYSTEM_NOTE`. The other variables are `HOTMIX_DOC` (the
instrument's path), `HOTMIX_WORKSPACE`, `HOTMIX_UPLOADS` (pasted images)
and `HOTMIX_SESSION_ID` (empty on a new chat). Each line it prints shows
as its reply. To be resumed next turn, print
`{"type":"system","subtype":"init","session_id":"<a uuid>"}`. HOT MIX does
not sandbox a custom command, so keep it to the folder yourself.

The docs' search asks the same agent: open `localhost:5173/docs/`, press
`/`, type a question and choose *Ask*. It answers from the docs, with
links, and cannot change anything. (A custom command gets the question on
stdin with `HOTMIX_DOC` empty.)

If the panel says it is not connected, the dev server could not find the
command. Check that it runs in the same terminal, then restart `npm run dev`.

## How it is built

[ARCHITECTURE.md](ARCHITECTURE.md) walks through the modules and how a line
of text becomes sound. Controller drawings are data files anyone can add:
see [src/controllers/README.md](src/controllers/README.md).

The sequencer, its notation and the First Light starters are by Corey
(dasbeardo). Built in 2026 by Nick Pyati.
