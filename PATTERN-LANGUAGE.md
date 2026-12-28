# A broader pattern language

A design, not built. The aim is broad functionality: patterns made from other
patterns, patterns that move settings, reusable pieces people can share, and
light logic. It stops short of a general programming language.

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
    speed 2
    chance 80
  play bassline
    semitones 12
    late 0.5
  every 4
    reverse
```

Read aloud: play the kick; play the hats at twice the speed, dropping some;
play the bassline an octave up and half a step late; every fourth time,
reverse it all.

| Line | What it does |
| --- | --- |
| `play <pattern>` | Adds a pattern, at the same time as the others |
| `then <pattern>` | Adds a pattern after what came before |
| `speed 2`, `speed 0.5` | Twice as fast, or half |
| `reverse` | Backwards |
| `semitones 7`, `octave -1` | Moves the pitch |
| `late 0.5` | Later, in steps; a minus sign for earlier |
| `rotate 3` | Starts 3 steps in and wraps round |
| `swing 60` | Delays every second step; 50 is straight |
| `chance 80` | Each note plays about 80% of the time |
| `every 4` | The lines under it apply every fourth time round |
| `sometimes 30` | The lines under it apply about 30% of the times round |
| `hits 3 of 8 c2` | 3 notes spread as evenly as possible over 8 steps |

Two smaller changes go with these: `step 1/8 triplet`, and `seed 7`, which
makes chance fall the same way on every play. Without `seed` it differs each
time, as now.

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

## 3. Pieces you write and share

Modules already have settings and versions, and can be published. Let one
hold pattern lines and take a pattern as its `input`:

```
module stutter
  input
  setting amount = 4 [2, 16]
  every 4
    speed amount

pattern groove
  play drums
    stutter
      amount 8
```

Nothing new to learn: it's used as `tape-echo` is, and found the same way.

## 4. Light logic

- **Lists:** `list kit = kick snare hat`
- **Repeating lines:** `for each sound in kit`, `repeat 8 as n`
- **Choosing:** `if density > 50`, with `otherwise`
- **Math:** `min`, `max`, `mod`, `round` and `random` join `sin` and `abs`

`for each` and `repeat` write out the lines under them before the document is
read, as modules do. This is what would make a 16-sound kit short.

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

Existing patterns must play exactly as they do now.

## Order

1. `swing`, `step 1/8 triplet`, `seed`. Small, and useful by themselves.
2. Patterns as questions, with no visible change. Tests compare every starter
   before and after.
3. `play`, `then` and the changes in the table.
4. `hits`, then patterns that move settings.
5. Pattern modules.
6. Lists, repeats and `if`.

Sample packs (`SAMPLE-PACKS.md`) don't depend on this. Kits get shorter once
step 6 lands, so a special `kit` block may never be needed.

## To test before building

Show the `groove` example to a few people who don't code and ask what it does.
The words most likely to fail are `late`, `rotate` and `hits 3 of 8`. Also
`play`, which already names the section for strums and arpeggios.
