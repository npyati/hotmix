# A broader pattern language

A design; all of it is built except `if` and the extra math. The aim is broad
functionality: patterns made from other patterns, patterns that move settings,
reusable pieces people can share, and light logic. It stops short of a general
programming language.

Decided: **words on lines**. HOT MIX is for a broad audience, so a stranger
should be able to read an instrument and say roughly what it does.

## Rules for the wording

1. One idea per line. What belongs to a line is indented under it.
2. Plain words, and the ones already in use: `chance`, `late`, `octave`.
3. Read top to bottom: each line acts on the result of those above it.
4. Units and ranges are the ones used elsewhere: percent, steps, bars.
5. No symbols to learn. A shorthand may come later, but only for something
   that can also be written in words.

## 1. Patterns made from patterns

`play` puts another pattern in this one. Lines indented under it change that
pattern only; lines at the pattern's own level change everything above them.

```
pattern groove
  play kick
  play hats
    speed 2x
    chance 80
  play bassline
    up 1 octave
    late by half a step
  every 4th time
    reverse
```

Read aloud: play the kick; play the hats at twice the speed, dropping some;
play the bassline an octave up and half a step late; every fourth time,
reverse it all.

| Line | What it does |
| --- | --- |
| `play <pattern>` | Adds a pattern, at the same time as the others |
| `then <pattern>` | Adds a pattern after what came before |
| `speed 2x`, `speed 0.5x` | Twice as fast, or half |
| `reverse` | Backwards |
| `up 7 semitones`, `down 1 octave` | Moves the pitch |
| `late by half a step`, `early by 0.25 steps` | Moves it in time |
| `start from step 4` | Starts there and wraps round |
| `swing 60` | Delays every second step; 50 is straight |
| `chance 80` | Each note plays about 80% of the time |
| `every 4th time` | The lines under it apply every fourth time round |
| `sometimes 30%` | The lines under it apply about 30% of the times round |
| `spread c2 3 times over 8 steps` | A note spread as evenly as possible |
| `follow drift in pitch by 1 octave` | Each note reads an lfo as it starts; also `in velocity from 40 to 120`, `in length from 0.5 to 3 steps` |

Short forms (`speed 2`, `every 4`) are read too, and Format Document writes
them out in full. `play` can mean this because the old `play` section, for
strums and arpeggios, is now `arp` and `strum`.

Decided while building:

- A pattern lasts as long as the longest one it plays, whatever speed that
  plays at. `steps` sets the length instead. Shorter ones repeat at their own
  length.
- A pattern's own steps go above these lines.
- `every` counts the times that pattern has played, not the loop's repeats.
- A `play` under `every` or `sometimes` adds a pattern on those times only.
- A slide goes to the next note of its own layer.
- `follow` reads the wave where the note falls in the music, counted since
  playing began, so two patterns following one lfo agree and an edit doesn't
  start it again. Pitch stays in master's key, or moves in semitones.
  The lfo's `depth` isn't used: the line has its own range.

- `spread` names the note first. `spread 3 c2` read as step 3, which is what
  `3 c2` means on any other line.

All of the table is built. Built before it: `swing` on loops, tracks and patterns, `step 1/8 triplet`, and
`seed 7`, which makes chance fall the same way on every play. Without `seed`
it differs each time.

## 2. Patterns that move settings

A step can already set a value for its own note. A pattern should also be able
to hold values and no notes, and run at its own length against the notes:

```
pattern opening
  steps 6
  1 cutoff 400
  4 cutoff 3000

pattern groove
  play bassline
  play opening
```

Built. A value holds until the next step that sets the same thing. Each note
takes what is held as it starts; one already sounding doesn't change. The
values reach every note of the pattern that plays them and go no further.
Smooth movement between values isn't built: it needs its own words.

## 3. Pieces you write and share

Modules already had settings and versions, and could be published. Now one
can hold pattern lines and change what is above it, its `input`:

```
module stutter
  input
  setting amount = 4 [2, 8]
  every 4th time
    speed amount

pattern groove
  play drums
    stutter
      amount 8
```

Nothing new to learn: it's used as `tape-echo` is, and found the same way.

Built. Decided while building:

- Settings are written into the lines as they stand, so one can be a number, a
  note or a pattern's name (`play fill`, with `setting fill = kick`).
- A setting can't be named after a word the lines use (`step`, `time`), as
  `over steps steps` can't be read.
- A module with notes of its own goes at the pattern's own level, as `play`
  does.

## 4. Light logic

- **Lists:** `list kit = kick snare hat`
- **Repeating lines:** `for each sound in kit`, `repeat 8 as n`
- **Choosing:** `if density > 50`, with `otherwise`
- **Math:** `min`, `max`, `mod`, `round` and `random` join `sin` and `abs`

`for each` and `repeat` write out the lines under them before the document is
read, as modules do. This is what makes a 16-sound kit short.

Lists and repeats are built (`src/dsl/repeats.js`); `if` and the extra math
aren't. Decided while building:

- `repeat 4 as n from 1 by 4` counts 1, 5, 9, 13, so steps need no sums.
- `for each drum in kit numbered spot from c2` counts along with a list, in
  notes here. That is what puts a kit on the keys.
- The word also stands for a part of a name: `drum-beat`, `drum.wav`.
- It can't be a word that already means something.
- What they write is edited in the text only. A line belongs to every copy.

## What stays out

Network and page access, unlimited loops, and values that quietly change as it
runs. So a shared instrument is safe to open, can't hang the page, and every
sound still traces back to a line of text. Nesting, repeats and the notes made
in one time round all have limits, with an error that names the line.

## What has to change in the code

- **Patterns become questions.** `patternEvents()` returns a fixed list,
  copied into the track as the text is read (`src/dsl/loop.js`). `every` needs
  "which notes this time round?" instead. The player knows which repeat it's
  on: `chance` already rolls per repeat (`roll()`, `src/engine/loop-player.js`).
- **Slides, length and songs** assume one fixed list per phrase. This is the
  riskiest part.
- **The parser** refuses nested lines in a pattern.
- **The step row** shows written steps. It needs a second, read-only view of
  what will play, where clicking a note goes to the line that made it.
- **The panel** gives the numbers on these lines sliders, like any other.

There are few users yet, so the better behaviour wins over keeping old
patterns the same. Say so when a change alters how something plays.

## Order

1. `swing`, `step 1/8 triplet`, `seed`. Done.
2. Patterns as questions, with no visible change. Done (`src/dsl/pattern-turns.js`).
3. `play`, `then` and the changes in the table. Done. Sliders
   in the panel for the numbers on these lines are still to do.
4. `spread`, then patterns that move settings. Done.
5. Pattern modules. Done.
6. Lists and repeats. Done. Then `if` and the extra math.

Sample packs (`SAMPLE-PACKS.md`) don't depend on this. A kit is now a
list and one `for each`, so a special `kit` block may never be needed.

## To test before building

Show the `groove` example to a few people who don't code and ask what it does.
The line most likely to fail is `spread c2 3 times over 8 steps`; `spread` is also
an oscillator's setting for how far apart its unison voices are.
