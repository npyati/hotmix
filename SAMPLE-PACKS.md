# Sample packs

Loading packs (stage 1) and sending an instrument with its sounds (stage 2)
are built. Publishing packs on hotmix.studio is out of scope for now.

## Before stage 1

Drop one sound file on the page and it becomes a `sample`
(`src/engine/samples.js`). The text holds its name and a fingerprint
(`file bell.wav #3f9a2c1e`); the recording stays in this browser. Only the
first file of a drop is read, and there is no way to browse what is kept.
Links and `.hot` files carry the text only.

## Stage 1: load a pack (built)

Built as below, with these differences:

- A kit sound also says `attack 0` and `release <its length>`. Without them a
  drum fades in over master's 100 ms attack and a tap cuts it short.
- In a document with oscillators, a sound inside a `note` plays on top of
  them. There each kit sound is an `instrument` that its `note` names.
- Loops now play a note with the instrument its section names, as the
  keyboard did.
- A kit skips notes the document already has sections for.
- Opening a document takes any sound it's missing from the packs here.
- Several sounds dropped together are kept as a pack.


**What you do.** Drop a zip or a folder on the page, or choose one from the
command palette. It's kept as a pack, named after the zip or folder. A
Samples dialog, built like Modules, lists packs with their folders and a
search field. Each sound has:

- **play**: hear it without changing the document.
- **add**: write it as a `sample`, as dropping the file does now.

Tick several sounds and **add as kit** puts one on each note from `c2` up,
which is pads 1 to 16 on most controllers. A pack can be renamed or removed.

**What it writes.** Nothing new in the language. A kit is `note` sections,
which already parse with a `sample` inside:

```hotmix
note c2
  sample kick
    file kick.wav #3f9a2c1e
    root c2

note c#2
  sample snare
    file snare.wav #81d2f0aa
    root c#2
```

`root` matches the note, so each sound plays as recorded.

**Where sounds are kept.** In a new IndexedDB database, `hotmix-packs`: one
row per pack (name, and each sound's path, size and fingerprint) and one per
sound, so two packs with the same sound keep it once. Adding a sound to a
document copies it into the existing `hotmix-samples`. Two reasons:

- `restoreSamples()` decodes everything in `hotmix-samples` when the page
  opens. Decoded sound takes 192 KB a second, so 500 two-second sounds would
  take 192 MB. Pack sounds are decoded only when played or added.
- Archived releases (`/v/<n>/`) share the browser's storage and open
  `hotmix-samples` at version 1. Raising its version would stop them
  finding any sound.

**Reading zips.** The browser's `DecompressionStream('deflate-raw')` does the
unpacking, so a small reader of our own is enough, with no new dependency.
Skip `__MACOSX`, dotfiles and anything that isn't sound, and say how many were
skipped. Refuse encrypted zips with a message. Check sizes while unpacking,
not from the zip's own claims.

**Fix first.** `missingSamples()` and `usesSamples()` only see a `sample` at
the left margin. One inside a `note`, `pad` or `instrument` is missed, so
opening a shared kit wouldn't say its sounds are absent. This is a bug today,
and every kit would hit it.

**Limits to respect.**

- The synth holds 64 recordings and 32 patches. Each kit note needs its own
  patch, so **add as kit** stops at 16 sounds.
- Past 64 recordings the synth reuses the oldest slot, even if it's still
  sounding.
- Browsers can clear storage when space runs low. Ask for
  `navigator.storage.persist()` on the first pack, and if a pack doesn't fit,
  say so and keep none of it.

**Done when**

- A zip and a folder both load, survive a reload and play offline.
- Opening the page decodes no pack sounds.
- A 16-sound kit plays from the pads in the synth and classic engines.
- Removing a pack leaves documents that use its sounds playing.
- A shared kit says which sounds are missing, and dropping the pack supplies
  them all.
- Tests cover the zip reader (stored, deflated, damaged, encrypted), the
  kit text and the indented-sample fix. `docs/oscillators.html`, the
  cheatsheet and `ARCHITECTURE.md` are updated.

## Stage 2: send an instrument with its sounds (built)

Built as below, with these differences: when a sound is missing, it saves the
rest and says which are left out, with no question first; and a zip or folder
is known as an instrument by the one `.hot` file at its top, not by its name.

**Save with sounds** writes one zip, `my kit.hotz`: the `.hot` text, plus a
`samples/` folder with the original files the document uses, not the whole
pack. Opening it adds the sounds to `hotmix-samples` and opens the text the
way a `.hot` file opens, release stamp included. Each sound is checked against
its fingerprint. If any are missing in this browser, saving says which and
offers to go on without them.

Unzipped, it's still a plain `.hot` file and ordinary sound files. Share links
stay text only: audio doesn't fit in a URL.

**Done when** a kit saved in one browser opens in a clean one and plays with
nothing else to drop.

## Later: packs on hotmix.studio

This would let people publish a pack under a handle and pull it in by name, as
modules are. It needs file storage (R2), upload limits, a licence for audio
and a way to handle takedowns. Stages 1 and 2 don't depend on any of it.

## To decide

1. **Kit text.** Sixteen `note` sections run to about 80 lines. Suggested:
   ship that, and add a shorter `kit` block only if it proves tiresome.
2. **Stereo.** Recordings are mixed to mono today. Suggested: leave it, since
   stereo means changing the Rust synth.
3. **Choke.** An open hat isn't cut off by a closed one. Suggested: leave it
   out of stage 1; it's a language feature of its own.
4. **The extension.** `.hotz`: Safari unpacks a `.zip` as it downloads. Files
   are known by what's in them, so another name can replace it at any time.
