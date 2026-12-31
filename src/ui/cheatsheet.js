/**
 * Syntax cheatsheet — generated from the schemas, so it can never drift
 * from what the parser actually accepts. It also lists the playing keys and
 * shortcuts, which the About dialog (help.js) links here for.
 */
import { holdFocus } from './dialog.js';
import { closeHelp } from './help.js';
import { COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, BUILT_IN_SOURCES, EXTERNAL_SOURCES, modulationHelp, textRange } from '../dsl/schemas.js';

const GENERAL = [
  ['name my bells', 'the instrument\'s name, at the top: save, files, share links and the community all take it from this line'],
  ['variable name = 50', 'reusable value'],
  ['variable cutoff = 2000 [200, 8000]', 'variable with a range (slider + CC target)'],
  ['variable pattern = up [up, updown, down]', 'a variable of choices: words, or three or more numbers as presets (a dropdown; a knob steps through them)'],
  ['attribute value', 'set an attribute (2-space indent)'],
  ['attribute variable_name', 'bind an attribute to a variable'],
  ['rate vibrato_rate + 2', 'math expressions (+ - * / parentheses)'],
  ['variable fast = rate * 2', 'a variable made from others follows them as they move'],
  ['attack 1.5s', 'units: ms or s for times, hz, khz or k for frequencies, st or cents for pitch, % and db; a bare number is in the unit the attribute lists'],
  ['frequency c5', 'a note name where a frequency goes (c5 is 523.25 Hz)'],
  ['depth -1200', 'the text may go past the slider (negative depths, lfo rates up to audio rate); the panel stretches to show it'],
  ['    modulation vibrato', 'modulate the attribute above (4-space indent) with an lfo, envelope or noise'],
  ['    modulation vibrato * 0.5', 'modulation at half depth'],
  ['    modulation vibrato * wobble', 'the amount can be a variable or an expression'],
  ['    modulation vibrato\n    modulation drop', 'several modulation lines under one number are all heard, summed'],
  ['    modulation velocity', 'how hard the key was struck (0 to 1)'],
  ['    modulation key * 0.5', 'which note: octaves from middle C, so higher notes go further'],
  ['    modulation bend', 'the pitch wheel or strip (-1 to 1)'],
  ['    modulation pressure', 'aftertouch: how hard a held key is pressed down (0 to 1)'],
  ['    modulation tilt', 'a phone tipped side to side (-1 left to 1 right); lean is toward you (-1) or away (1). Both are 0 on a computer, so nothing changes there'],
  ['variable cutoff = 800\n  modulation sweep', 'a modulated variable moves everything that uses it'],
  ['oscillator lead\n  filter tone', 'its own filter (a lowpass, highpass, bandpass or notch by name), one per note'],
  ['oscillator\n  lowpass 800', 'the short form: a component without a name is given one (shown faintly); written under an oscillator or master, a filter or effect is used there, its main setting on the same line'],
  ['oscillator\n  lowpass tone 800\n\nscene open\n  tone.resonance 8', 'a name before the main setting, so a scene or pattern step can reach it; under master too: reverb hall 3s'],
  ['master\n  delay 1/8\n  reverb', 'a delay or reverb under master is one of its effects, in order; on the header a fraction is a length in bars'],
  ['bandpass voice\n  low 300\n  high 3000', 'a bandpass or notch by its edges; or frequency (its centre) and width in octaves, which a modulation on frequency sweeps whole'],
  ['oscillator lead\n  release 2000', "attack, decay, sustain and release are master's unless set here"],
  ['sample bell\n  file bell.wav #3f9a2c1e\n  root c4\n  repeat on', 'a sound file as an instrument: drop the file on the page to add it; c4 (its root) plays it as recorded, other keys faster or slower; kept in this browser, not in links'],
  ['note c2\n  sample kick\n    file kick.wav #3f9a2c1e\n    root c2\n    attack 0', 'one sound of a kit, on its own note: drop a zip or folder of sounds on the page, then tick some in Samples (press /) and add them as a kit'],
  ['oscillator lead\n  unison 5\n  spread 30', 'five copies, 30 cents from lowest to highest, across the stereo field (width 0 keeps them centred)'],
  ['master\n  voices mono\n  glide 120', 'one note at a time; a new key slides there over 120 ms, and played legato the note carries on'],
  ['master\n  velocity soft', 'velocity curve: soft makes light playing louder, hard needs a firmer touch, full plays every note at full'],
  ['delay echo\n  time 1/8 bar', 'in bars or beats a delay time or lfo rate follows master tempo (1/4d bar dotted, 1/8t bar triplet, rate 1 beat)'],
  ['key 1\n  chord 0 4 7', 'a chord by name (major, minor7...) or by semitones above the root'],
  ['note c\n  chord minor', 'every C in any octave, with its components and variables; note c4 is that one note'],
  ['note c4\n  first\n  chord minor', 'which section wins: a held key or pad, then note c4, then note c, then the document; first puts a section ahead'],
  ['key 1\n  chord minor\nkey 2\n  chord dominant7', 'hold both for one chord (minor7); let go and the added notes stop, while the note you hold sounds on; latch on keeps it'],
  ['key c1\n  chord minor', 'a MIDI keyboard key, by its note, held as a chord key'],
  ['master\n  key d minor\n  chords on', 'every note you play, on the computer or a controller, plays the chord of the key built on it: in d minor, d plays d minor, e plays e diminished. Each chord takes the inversion nearest the last (leading off stops that). A note outside the key plays alone; snap on moves it into the key. A held pad with a chord type (chord sus4) or adds 7 still changes it'],
  ['master\n  key d minor\n\npad 1\n  chord I\npad 2\n  chord IV\npad 3\n  chord V7', 'pads that play chords by themselves: a step of the key in Roman numerals, always capitals, I to VII, or V7 (the key decides major or minor). Works on a pad, key, or cc button; change the key and they follow. This is what "put the chords of the key on my pads" means; chord minor on a pad instead changes the notes you play while you hold it'],
  ['pad 1\n  key c minor\n  latch on\npad 2\n  key f major\n  latch on', 'pads that choose the key: press pad 1 and everything is in c minor, press pad 2 and it is in f major; the same pad again goes back to master\'s key. Without latch on, only while held'],
  ['variable brightness = 2000 [200, 8000]\n\nknob 1\n  controls brightness', 'knob 1 is the first knob of any controller, slider 1 its first fader, wheel its mod wheel: the drawing knows which cc each is, and one nobody has drawn learns them once (Controller, learn knobs). cc 74 still names a raw number'],
  ['variable motion = 50 [0, 100]\n\nknob 1\n  controls motion\n\nlfo wobble\n  rate motion / 10\n  depth motion', 'one knob moving two things: it moves a variable, and both settings read it, each scaled its own way'],
  ['cc 20\n  chord minor7', 'a controller button (a CC) held as a chord key'],
  ['device pads = launchpad', 'names the MIDI device whose name contains "launchpad"'],
  ['pad 1\n  from pads\n  chord minor', 'from: only that device\'s pad 1 (or key, or cc); without from, any device'],
  ['device drums = ep-133\n  clock in', 'follow its MIDI clock: its tempo goes into master tempo, its start and stop play the loop'],
  ['device fm = fm-1\n  clock out\n  sends cc 74 cutoff', 'send it clock and start/stop while a loop plays; send cc 74 the value of cutoff (0-127 across its range) whenever it changes'],
  ['pad 1\n  variable vibrato_depth = 40', 'held, a pad or key sets the variable for everything sounding; let go, it goes back'],
  ['pad 1\n  octave 1\npad 2\n  voicing open\npad 3\n  adds 7 9', 'held, a pad or key moves the notes an octave, spaces the chord another way (voicing, register), or adds tones to the chord held (adds 7, adds sus4)'],
  ['oscillator lead\n  volume 60\n    modulation pad3\n  pitch 0\n    modulation knob1 * 0.2', 'a knob (knob1, or by its number cc74), a slider (slider1), the mod wheel (wheel) and a pad\'s pressure (pad3) are modulation sources, 0 to 1'],
  ['arp\n  sync off', 'arpeggios and bass lines step together on the beat of master tempo, from the next step; sync off starts them at the key press'],
  ['bass\n  mode walk', 'a walking bass through the chord, each fourth step a semitone into the root'],
  ['oscillator lead\n  send echo 30\n  into bus', 'send a share to an effect or mix; go into a mix instead of straight to master'],
  ['mix bus\n  filter warm\n  feedback 30', 'a mix: filters and effects on everything in it; feedback back into itself (or a mix upstream), at most 95'],
  ['master\n  instrument lead\ninstrument bass\n  range c1 b2\n  channel 2', 'a named instrument plays from the keyboard, a range of keys, a MIDI channel, a held key or pad, or a note section'],
  ['display\n  front pink\n  slices colors', "Terrain's colours: the front slice's fill, and a palette colour for each slice (or name them: slices pink blue)"],
  ['module tape-echo\n  input\n  setting time = 300 [20, 2000]\n  setting amount = 40 [0, 100]\n  delay echo\n    time time\n    mix amount\n\noscillator lead\n  wave sawtooth\n  tape-echo\n    time 500', 'a module: a named block with settings, written once and used like a built-in under an oscillator or master, its settings on the lines below (each use gets its own)'],
  ['module stutter\n  input\n  setting amount = 4 [2, 8]\n  every 4th time\n    speed amount\n\npattern drums\n  steps 8\n  1 c2\n  5 c3\n\npattern groove\n  play drums\n    stutter\n      amount 8\n\nloop a\n  track kit\n    pattern groove', 'a module can hold a pattern\'s lines instead. Under play it changes that pattern; at the pattern\'s own level, everything above it. Its settings can be numbers, notes or pattern names (setting note = c2)'],
  ['list kit = low mid high\n\nfor each drum in kit numbered spot from c2\n  note spot\n    oscillator drum\n      wave sine\n\npattern beat\n  repeat 4 as n from 1 by 4\n    n c2 accent\n  repeat 2 as n from 3 by 8\n    n d2\n\nloop a\n  track drums\n    pattern beat', 'list names some words; for each writes the lines under it once for each of them, and numbered counts as it goes (from 5, from c2, by 4). repeat 4 as n does the same with a number. The word stands for itself or a part of a name (drum-beat, drum_env, drum.wav)'],
  ['use nick/tape-echo 3f9a1c0b2e\nuse hotmix.studio/i/3f9a1c0b2e\nuse tape-echo.hot', 'use a module without pasting it in: one published on hotmix.studio (the editor writes in the version it found, so the sound stays the same), a published text by its address, or an instrument saved in this browser. Search (in the commands) finds them'],
  ['oscillator lead\n  locked\n  wave sawtooth\n  volume 70', 'locked, under any section: its lines can\'t be edited until you remove the word'],
  ['# comment', 'ignored, on its own line or after a value'],
];

// The sequencer (loop, track, phrase, song): each block is a whole document
export const LOOPS = [
  ['loop dusk\n  step 1/8\n  note c4\n  rest', 'one loop per document; master tempo sets the speed'],
  ['loop glow\n  track air\n    volume 25\n    note g4 for 16\n  track pulse\n    step 1/16\n    note g3 for 2\n    rest', 'up to eight tracks, each repeating after its own last step (at most 1024); track volume 0 to 100'],
  ['song\n  1 bar air\n  2 bars air pulse\n  2 beats pulse\n\nloop glow\n  track air\n    note g4 for 16\n  track pulse\n    note g3', 'each row: how long, then the tracks to hear; the song plays once'],
  ['song\n  2 bars verse: bass\n  2 bars bass.lift\n\nloop dawn\n  track bass\n    phrase verse\n      note a2 for 4\n    phrase lift\n      note c3 for 4', 'a label picks the phrase of that name on each track; track.phrase picks one for one track'],
  ['loop evening\n  track keys\n    instrument felt\n    note c4 for 2\n\ninstrument felt\n  oscillator soft\n    wave triangle\n    volume 20', 'a track can play its own instrument, defined at the left margin with at least one oscillator'],
  ['loop evening\n  track keys\n    send echo 40\n    into bus\n    note c4 for 2\n\ndelay echo\n  mix 100\n\nmix bus\n\noscillator soft\n  wave triangle', 'a track sends a share of itself to an effect or mix, and can go into a mix'],
  ['loop a\n  note c4 chord major7 for 4', 'a named chord for four steps'],
  ['loop a\n  note c2 chord 0 7 for 2\n  note e2 chord power', 'a chord by semitones above the root, in a loop or a pattern step too; power is a root, fifth and octave'],
  ['loop a\n  note g3\n    chord sus4 for 2\n    chord dominant7 for 2', 'hold the shared notes through a chord change; the lengths add up'],
  ['loop a\n  rest for 2', 'two silent steps; notes, chords and rests last one step unless given a length'],
  ['loop a\n  step 1/8\n  swing 60\n  seed 7\n  note c4\n  note g4', 'swing 60 delays every second step (50 is straight, 67 a triplet shuffle, up to 75), on a loop, a track or a pattern; swing 60 on 1/8 says which steps. step 1/8 triplet is three steps in the time of two. seed 7, on a loop or track, makes chance fall the same way on every play'],
  ['loop a\n  quantize 50\n  length 2 bars\n  note c4 at 5 late 0.2 for 1.5 velocity 90', 'timing as played: at a step (notes can overlap), a little late or early, part of a step long, how hard; quantize 0 to 100 pulls it onto the grid'],
  ['variable cutoff = 2000 [200, 8000]\n\noscillator lead\n  wave sawtooth\n  filter tone\n\nlowpass tone\n  frequency cutoff\n\npattern acid\n  steps 16\n  step 1/16\n  1 c2 accent\n  4 d#2 slide\n  5 c3\n  7 g2 chance 50 cutoff 6000\n  9 c2 length 2\n  11 c3 tone.resonance 8\n\nloop groove\n  track bass\n    pattern acid acid', 'a pattern is a step sequencer: numbered steps (16 unless it says), each a note, unwritten ones rests; accent, slide into the next step, chance to play, length in steps, and a variable or setting of its own for that step\'s note. A track plays patterns in a row'],
  ['variable cutoff = 2000 [200, 8000]\n\noscillator lead\n  filter tone\n\nlowpass tone\n  frequency cutoff\n\nscene verse\n  cutoff 6000\n  tone.resonance 4\n\npad 3\n  scene verse', 'a scene sets many values at once; a pad, key or button with scene writes them all into the text when tapped'],
  ['oscillator a\n\ndelay echo\n\nmaster\n  effect echo\n\nsong\n  2 bars verse: bass\n  2 bars chorus: bass\n\nloop groove\n  track bass\n    note c2\n\npad 1\n  latch\n  starts bass\n\npad 2\n  turns echo on\n\npad 3\n  goes to chorus\n\npad 4\n  stops', 'pads that do anything: latch (press on, press off), starts and stops a track (stops alone stops the loop), goes to a song row on the next beat, turns an effect on (or off) while held'],
  ['pattern kick\n  1 c2\n  9 c2\n\npattern hats\n  steps 4\n  1 c5\n  3 c5\n\npattern fill\n  steps 8\n  1 g2\n  5 g2\n\npattern groove\n  play kick\n  play hats\n    speed 2x\n    chance 80\n  every 4th time\n    play fill\n      up 1 octave\n\npattern verse\n  play groove\n  then fill\n    reverse\n\nloop a\n  track drums\n    pattern verse', 'patterns made from patterns: play adds one at the same time, then adds one after what came before. Lines indented under it change that pattern only; at the level of the pattern itself they change everything above: speed 2x, reverse, up 7 semitones, down 1 octave, late by half a step, early by 0.25 steps, start from step 4, chance 80, swing 60. every 4th time and sometimes 30% apply the lines under them on those times only'],
  ['variable cutoff = 1200 [200, 8000]\n\noscillator bass\n  wave sawtooth\n  filter tone\n\nlowpass tone\n  frequency cutoff\n\npattern opening\n  steps 6\n  1 cutoff 400\n  4 cutoff 3000\n\npattern groove\n  spread c2 5 times over 8 steps\n  play opening\n\nloop a\n  track low\n    pattern groove', 'spread adds a note as evenly as the steps allow. A step with a setting and no note (1 cutoff 400) holds that value until the next one, for the notes that start meanwhile in this pattern or the one that plays it; it can run at its own length against them'],
  ['oscillator pluck\n\nmaster\n  key d minor\n\nlfo drift\n  rate 7 beats\n\nlfo swell\n  rate 9 beats\n\npattern wander\n  spread d3 5 times over 8 steps\n  follow drift in pitch by 1 octave\n  follow swell in velocity from 40 to 120\n  follow swell in length from 0.5 to 2 steps\n\nloop a\n  track bells\n    pattern wander', 'follow reads an lfo as each note starts, so a loop keeps changing by itself: pitch goes as far as this above and below the written note, in master\'s key if it has one (else in semitones); velocity and length go from the first number at the bottom of the wave to the second at the top. The lfo\'s depth isn\'t used'],
  ['variable bank = one [one, two]\n\npattern one\n  1 c2\n\npattern two\n  1 g2\n\nloop a\n  track bass\n    pattern bank\n  track keys\n    note c4\n\nkey 1\n  sets bank two\n\nkey 2\n  starts bass only\n  stops keys', 'a track\'s pattern line can name a variable whose value is a pattern: a key that sets it switches the pattern. starts bass only stops the other tracks; a second tap on starts stops that track; stops takes several tracks'],
  ['device fm = fm-1\n\nloop a\n  track bass\n    output midi fm channel 2\n    note c2 for 4', 'a track plays a MIDI device instead of the synth (output synth midi fm: both); an instrument can have the same output line'],
];

// One way of writing keys throughout (Cmd on a Mac, Ctrl elsewhere)
export const KEYS = [
  ['Z X C … P', 'notes, chromatic from C3 on Z (click the keyboard strip first)'],
  ['1 2 3 … 0', 'more notes, or chords where a key section gives them one (1-8 in the Full tour starter); with master key set, 1-8 play the key\'s chords'],
  ['- =', 'on the keyboard: every key down or up an octave (or ‹ › on the strip)'],
  ['Esc', 'from the keyboard back to the text; closes a dialog'],
  ['/', 'command palette, on an empty line'],
  ['Cmd/Ctrl + P', 'command palette, anywhere'],
  ['Cmd/Ctrl + ↑ / ↓', 'nudge the number under the cursor (add Shift for ×10)'],
  ['Cmd/Ctrl + K', 'focus the playing keyboard'],
  ['Space', 'play or stop the loop or song, with the keyboard focused'],
  ['Cmd/Ctrl + S', 'save to a .hot file'],
  ['Cmd/Ctrl + O', 'open a .hot file'],
  ['Cmd/Ctrl + \\', 'spread: the whole document in columns by type (Esc closes)'],
  ['Cmd/Ctrl + /', 'comment a line in or out'],
  ['Cmd/Ctrl-click, F12', "go to a variable's definition"],
  ['Shift + Alt + F', 'format document: tidy indents and spacing (lines it does not know stay put)'],
  ['Cmd/Ctrl + = / −', 'text size'],
  ['Cmd/Ctrl + ] / [', 'line spacing'],
  ['Cmd/Ctrl + J', 'Claude panel (when running on your computer)'],
];

function exampleFor(type, schema, name) {
  if (type === 'instrument') return 'instrument felt\n  attack 15\n  oscillator soft\n    wave triangle';
  const lines = [`${type}${name ? ' ' + name : ''}`];
  const attrs = Object.entries(schema.attributes || {}).slice(0, 3);
  for (const [attrName, attrSchema] of attrs) {
    if (attrSchema.default !== undefined && attrSchema.default !== null) {
      lines.push(`  ${attrName} ${attrSchema.default}`);
    }
  }
  return lines.join('\n');
}

function buildContent() {
  const root = document.createElement('div');

  const addGroup = (title, entries) => {
    const h = document.createElement('h3');
    h.textContent = title;
    root.appendChild(h);
    const dl = document.createElement('div');
    dl.className = 'cheat-group';
    for (const [code, desc] of entries) {
      const row = document.createElement('div');
      row.className = 'cheat-row';
      const pre = document.createElement('pre');
      pre.textContent = code;
      const span = document.createElement('span');
      span.textContent = desc;
      row.appendChild(pre);
      row.appendChild(span);
      dl.appendChild(row);
    }
    root.appendChild(dl);
  };

  addGroup('basics', GENERAL);
  addGroup('loops and songs', LOOPS);

  addGroup('components', Object.entries(COMPONENT_SCHEMAS).map(([type, schema]) =>
    [exampleFor(type, schema, 'name'), schema.description || type]
  ));

  addGroup('sections', Object.entries(TRIGGER_SCHEMAS).map(([type, schema]) => {
    const name = { instrument: 'felt', note: 'c4', key: 'f', pad: '1', cc: '74', knob: '1', slider: '1' }[type];
    return [exampleFor(type, schema, name), schema.description || type];
  }));

  addGroup('keys', KEYS);

  return root;
}

// The Basics of the markdown reference: each block is a whole document
// that parses clean, so an instrument written in its style plays as written
const BASICS = [
  ['module tape-echo\n  input\n  setting time = 300 [20, 2000]\n  setting amount = 40 [0, 100]\n  delay echo\n    time time\n    mix amount\n\noscillator lead\n  wave sawtooth\n  tape-echo\n    time 500', 'a module: a named block with input and setting lines, then components; used by its name under an oscillator or master like any effect, its settings on the lines below. Each use gets its own copy. A `use` line at the top pulls one in without pasting it: `use nick/tape-echo 3f9a1c0b2e` (published on hotmix.studio, pinned to that version), `use hotmix.studio/i/<id>`, or `use tape-echo.hot` (an instrument saved in this browser)'],
  ['module stutter\n  input\n  setting amount = 4 [2, 8]\n  every 4th time\n    speed amount\n\npattern drums\n  steps 8\n  1 c2\n  5 c3\n\npattern groove\n  play drums\n    stutter\n      amount 8\n\nloop a\n  track kit\n    pattern groove', 'a module of pattern lines (every, speed, reverse, play, spread, steps...) is used inside a pattern: under play it changes that pattern, at the pattern\'s own level everything above it. Its settings are numbers, notes or pattern names, written into its lines as they stand; don\'t name one after a word those lines use, such as step, time or chance'],
  ['list kit = low mid high\n\nfor each drum in kit numbered spot from c2\n  note spot\n    oscillator drum\n      wave sine\n\npattern beat\n  repeat 4 as n from 1 by 4\n    n c2 accent\n  repeat 2 as n from 3 by 8\n    n d2\n\nloop a\n  track drums\n    pattern beat', 'list names some words; for each writes the lines under it once for each of them, and numbered counts as it goes (from 5, from c2, by 4). repeat 4 as n does the same with a number. The word stands for itself or a part of a name (drum-beat, drum_env, drum.wav). They are written out before the document is read, so they work anywhere: at the margin, in a pattern, a loop, a song or a module. The word can\'t be one the language uses, such as note or step. In a setting a number can be part of a sum (time n * 100); in a pattern\'s lines use from and by instead. A list can be written in the line itself: for each drum in kick snare'],
  ['oscillator lead\n  locked\n  wave sawtooth\n  volume 70', 'locked, under any section, makes its lines read-only in the editor until the word is removed; it changes nothing in the sound'],
  ['variable brightness = 2400 [300, 9000]\n\noscillator\n  wave sawtooth\n  lowpass brightness\n    resonance 4\n\nmaster\n  delay 1/8\n  reverb 2s', 'the short form: a component without a name is given one from the name pool; written under an oscillator or master, a filter or effect is defined and used there in one go, with its main setting (or a variable) on the header line. The same as lowpass tone at the margin with filter tone under the oscillator'],
  ['variable level = 50', 'reusable value'],
  ['variable cutoff = 2000 [200, 8000]', 'variable with a range (slider + CC target)'],
  ['variable pattern = up [up, updown, down]\n\narp\n  direction pattern\n\npad 1\n  cycles pattern\n\npad 2\n  sets pattern down', "a variable of choices (words, or three or more numbers); a setting that takes words can use it. A pad, key or button that cycles it steps to the next choice on each tap, wrapping round; one that sets it gives one value that stays. Both rewrite the variable's line"],
  ['oscillator lead\n  volume 50', 'set an attribute (2-space indent)'],
  ['variable level = 50\n\noscillator lead\n  volume level', 'bind an attribute to a variable'],
  ['variable vibrato_rate = 4\n\nlfo vibrato\n  rate vibrato_rate + 2', 'math expressions (+ - * / parentheses)'],
  ['oscillator lead\n  pitch 0\n    modulation vibrato\n\nlfo vibrato\n  rate 5', 'modulate the attribute above (4-space indent)'],
  ['oscillator lead\n  pitch 0\n    modulation vibrato * 0.5\n\nlfo vibrato\n  rate 5', 'modulation at half depth'],
  ['variable wobble = 0.5 [0, 1]\n\noscillator lead\n  pitch 0\n    modulation vibrato * wobble\n\nlfo vibrato\n  rate 5', 'the amount can be a variable (or an expression of them)'],
  ['oscillator lead\n  wave sawtooth\n  filter tone\n  attack 300\n    modulation velocity * -0.5\n\nlowpass tone\n  frequency 800\n    modulation key * 0.5', 'built-in sources: velocity (0 to 1), key (octaves from middle C), bend (-1 to 1); they count as depth 100'],
  ['variable cutoff = 800 [200, 4000]\n  modulation sweep\n\nlfo sweep\n  rate 0.2\n  depth 30\n\nlowpass tone\n  frequency cutoff\n\nmaster\n  filter tone', 'a modulation under a variable moves every attribute that uses it'],
  ['oscillator lead\n  wave sawtooth\n  filter tone\n\nlowpass tone\n  frequency 600\n    modulation sweep\n\nenvelope sweep\n  attack 10\n  decay 300\n  sustain 20', "an oscillator's own filter: each note gets one, so an envelope on it sweeps every key press"],
  ['master\n  attack 10\n  release 800\n\noscillator lead\n  release 2000\n\noscillator pad\n  wave triangle', "an oscillator's attack, decay, sustain and release are master's unless it sets its own (lead keeps master's attack, pad all four)"],
  ['key 1\n  chord 0 4 7 11', 'a chord by semitones above the root, where a chord name would go'],
  ['note c\n  chord minor', 'a note section without an octave sets the chord of every C; note c4 is that one note'],
  ['variable level = 50\n\noscillator lead\n  volume level\n\nnote c\n  variable level = 20\n  oscillator low\n    octave -1', 'components and variables in note c sound on every C; note c4 can set its own'],
  ['oscillator reed\n  wave pulse\n  duty 30\n    modulation pwm\n\nlfo pwm\n  rate 0.5\n  depth 15', 'a pulse is high for duty percent of each cycle (50 is a square); an lfo on duty sweeps its width'],
  ['oscillator organ\n  wave harmonics 1 0.5 0.33\n\noscillator glass\n  wave shape sin(x) + 0.3 * sin(3 * x)', 'waves of your own: harmonic strengths (the fundamental first), or one cycle as a formula of x from 0 to 2 pi (sin, cos, abs, pow, pi)'],
  ['oscillator hat\n  wave noise\n  decay 60\n  sustain 0\n\noscillator breath\n  wave noise pink\n  volume 10', 'noise you can hear: white, or pink (softer highs); it has no pitch, and takes an envelope and filter like any oscillator'],
  ['oscillator carrier\n  pitch 0\n    modulation op2 * 3\n\noscillator op2\n  volume 0\n  pitch 1200', 'an oscillator under pitch is FM (the amount is the index: 1 mellow, 5 bright); volume 0 keeps the modulator silent. Itself is feedback'],
  ['oscillator bell\n  volume 50\n    modulation ringer\n\noscillator ringer\n  volume 0\n  pitch 1655', 'an oscillator under volume is ring modulation (amount 1); less keeps some of the carrier, which is AM'],
  ['oscillator lead\n  wave sawtooth\n  sync base\n  pitch 700\n\noscillator base\n  volume 0', 'sync: lead starts its cycle again each time base does (hard sync); sweep its pitch for the sync sound'],
  ['oscillator lead\n  wave sawtooth\n  effect grit\n\noscillator sub\n  octave -1\n\ndistortion grit\n  amount 60', "an oscillator's own effects, after its filter, in order: lead is distorted, sub stays clean; a delay or reverb there is shared by its notes"],
  ['oscillator lead\n  wave sawtooth\n  unison 5\n  spread 30\n  width 80', 'unison: copies of the oscillator, spread cents from the lowest to the highest and width across the stereo field'],
  ['oscillator lead\n  wave sawtooth\n\nmaster\n  voices mono\n  glide 120\n  velocity soft', 'voices mono plays one note at a time (held legato, the note moves without starting again); glide slides each new note from the last; velocity sets the touch curve'],
  ['lfo pulse\n  rate 1 beat\n\ndelay echo\n  time 1/4d bar\n\nmaster\n  tempo 120\n  effect echo', 'a delay time or lfo rate in bars or beats follows master tempo: 1/8 bar, 2 bars, 1 beat, d for dotted, t for triplet'],
  ['oscillator lead\n  wave sawtooth\n  volume 50\n    modulation pressure', 'pressure is aftertouch on a MIDI keyboard, 0 to 1: the channel\'s pressure plus the key\'s own'],
  ['oscillator lead\n\nlowpass haze\n  frequency 500\n    modulation sweep\n\nenvelope sweep\n  decay 400\n  sustain 10\n\nmaster\n  filter haze', 'an envelope on master starts again with a note played after silence (not on a legato one) and releases with the last note'],
  ['key 1\n  chord minor\n\nkey 2\n  chord dominant7', 'hold two chord keys for one chord: minor and dominant7 make minor7. Let go and the added notes stop, while the note you hold sounds on. latch on keeps the chord until the next press'],
  ['key c1\n  chord minor\n\ncc 20\n  chord minor7', 'a MIDI key by its note, or a controller button that sends a CC, held as a chord key'],
  ['variable brightness = 2000 [200, 8000]\nvariable motion = 50 [0, 100]\n\nknob 1\n  controls brightness\n\nknob 2\n  controls motion\n\nlfo wobble\n  rate motion / 10\n  depth motion', 'knob 1, slider 1 and wheel name a controller\'s parts by their place, so a shared instrument works on any controller: its drawing says which cc each is, and one nobody has drawn learns them once (Controller, learn knobs). One knob moves two things through a variable that both settings read'],
  ['variable cutoff = 2000 [200, 8000]\nvariable space = 30 [0, 100]\n\ndevice pads = launchpad\ndevice knobs = minilab\n\ncc 74\n  from pads\n  controls cutoff\n\ncc 74\n  from knobs\n  controls space', 'device names a MIDI device by a piece of its port name; from limits a pad, MIDI key or cc section to it, so two devices can each have their own cc 74. Without from, any device'],
  ['variable cutoff = 64 [0, 127]\n\ndevice drums = ep-133\n  clock in\n\ndevice fm = fm-1\n  clock out\n  sends cc 74 cutoff\n  sends cc 20 3 channel 2', 'clock in follows a device\'s MIDI clock (tempo into master tempo, its start, continue and stop play the loop); clock out sends one clock and start/stop while a loop plays; sends cc sends a number or a variable (scaled from its range to 0-127) whenever it changes'],
  ['arp\n  sync off\n\nbass\n  mode walk\n  rhythm 1/4', 'arpeggio and bass steps fall on one beat of master tempo, starting on the next step; sync off starts them at the key press. A walk steps through the chord into the root'],
  ['arp\n  rate 1/8\n    modulation speed\n\nlfo speed\n  rate 0.1\n  depth 50', 'note-time numbers (arpeggio, strum, envelope times) are read as each note or step starts'],
  ['variable rate = 4\nvariable fast = rate * 2\n\nlfo vibrato\n  rate fast', 'a variable made from others: it follows them as they move (a knob, a held pad)'],
  ['oscillator lead\n  attack 1.5s\n  pitch 7st\n\nlowpass tone\n  frequency c5\n  resonance 2\n\nmaster\n  filter tone', 'units on numbers: ms or s, hz, khz or k, st or cents, % and db; a note name where a frequency goes'],
  ['oscillator kick\n  wave sine\n  octave -2\n  pitch 0\n    modulation drop\n    modulation wobble * 0.2\n\nenvelope drop\n  attack 0\n  decay 120\n  sustain 0\n  depth -2400\n\nlfo wobble\n  rate 6', 'several modulations on one number are summed; a negative depth moves the other way (a pitch drop for a kick)'],
  ['note c4\n  first\n  chord minor\n\nkey 1\n  chord major', 'a held key or pad wins over note c4, which wins over note c; a section that says first goes ahead of the others'],
  ['oscillator lead\n  part chord\n\noscillator low\n  part bass\n\nbass\n  mode root', 'part picks which part an oscillator sounds in: chord, bass or both (written plays before)'],
  ['oscillator lead\n  send echo 30\n\ndelay echo\n  mix 100', 'send: a share of a sound (an oscillator, instrument, mix or track), in percent, also goes to an effect or a mix; the effect then joins master\'s chain'],
  ['oscillator kick\n  into drums\n\noscillator snap\n  wave square\n  into drums\n\nmix drums\n  filter warm\n  volume 80\n\nlowpass warm\n  frequency 900', 'a mix: what goes into it is heard together through its own compressor, filters and effects, then master (or into another mix); two mixes side by side are parallel'],
  ['oscillator drone\n  into loop\n\nmix loop\n  feedback 40', 'feedback under a mix: its output back into itself, or into a mix upstream (feedback pre 40); at most 95 and softly limited, so it never runs away'],
  ['instrument lead\n  oscillator saw\n    wave sawtooth\n\ninstrument bass\n  range c1 b2\n  channel 2\n  oscillator sub\n\nmaster\n  instrument lead', 'a named instrument plays from anywhere: master (the keyboard), a key or pad held, a note, a range of keys or a MIDI channel, a track; the left-margin oscillators are the unnamed one'],
  ['# a comment on its own line\noscillator lead\n  volume 50   # or after a value', 'comments are ignored by the parser'],
];

// The setting each component's header line can carry (the short form)
function mainSettings() {
  return Object.entries(COMPONENT_SCHEMAS).filter(([, s]) => s.main)
    .map(([type, s]) => `\`${type} <${s.main}>\``).join(', ');
}

// Sections that use a component by name (master's filter, effect,
// compressor): component type -> [{ section, attribute }]
function componentSlots() {
  const slots = new Map();
  for (const [section, schema] of Object.entries(TRIGGER_SCHEMAS)) {
    for (const [attribute, attr] of Object.entries(schema.attributes || {})) {
      if (attr.notASlot) continue; // into and send name a destination
      for (const type of attr.acceptsComponents || []) {
        if (!slots.has(type)) slots.set(type, []);
        slots.get(type).push({ section, attribute });
      }
    }
  }
  return slots;
}

/**
 * An example value for every attribute, and the lines the block needs
 * above it for that value to mean something (a component or variable it
 * names)
 */
function exampleValue(attrName, attr) {
  if (attr.example) return { value: attr.example, needs: attr.exampleNeeds || [] };
  if (attr.type === 'component_ref') {
    const name = `my_${attrName}`;
    return { value: name, needs: [`${attr.acceptsComponents[0]} ${name}`, ''] };
  }
  if (attr.needsChoices || attr.withValue) {
    return { value: attr.withValue ? 'pattern down' : 'pattern', needs: ['variable pattern = up [up, updown, down]', ''] };
  }
  if (attr.type === 'variable_ref') {
    return { value: 'cutoff', needs: ['variable cutoff = 2000 [200, 8000]', ''] };
  }
  if (attr.default !== undefined && attr.default !== null) return { value: String(attr.default), needs: [] };
  if (attr.unset !== undefined) return { value: String(attr.unset), needs: [] };
  if (attr.values) return { value: attr.values.find(v => v !== 'none') ?? attr.values[0], needs: [] };
  return { value: String(attr.min ?? 0), needs: [] };
}

/**
 * The same schema-generated reference as markdown — handed to the Claude
 * panel's CLI turns as SYNTAX.md so the assistant only writes syntax the
 * parser actually accepts. Descriptions sit on their own comment lines
 * and every attribute has an example value, so each block parses clean.
 */
export function syntaxMarkdown() {
  const lines = [
    '# HOT MIX syntax reference',
    '',
    'A HOT MIX document is an indented plain-text instrument definition.',
    'Components, sections and variables start at the left margin.',
    'Attributes are indented 2 spaces under their component/section;',
    'modulation lines are indented 4 spaces under the attribute they modulate.',
    'Each block below is a complete document that parses without errors.',
    '',
    '## Basics',
    '',
  ];
  for (const [code, desc] of BASICS) {
    lines.push(desc, '', '```', code, '```', '');
  }

  lines.push('## Loops and songs', '', 'Inside a loop, `note` starts a timed event; a `note` section at the left margin sets up that key.', '');
  for (const [code, desc] of LOOPS) lines.push(desc, '', '```', code, '```', '');

  const slots = componentSlots();
  const emit = (title, entries) => {
    lines.push(`## ${title}`, '');
    for (const [type, schema, name] of entries) {
      const needs = [];
      const body = [`${type}${name ? ' ' + name : ''}`];
      for (const [attrName, attrSchema] of Object.entries(schema.attributes || {})) {
        let comment = attrSchema.description || '';
        if (attrSchema.acceptsComponents) comment += ` (the name of a ${attrSchema.acceptsComponents.join(', ')})`;
        else if (attrSchema.values?.length) comment += ` (one of: ${attrSchema.values.join(', ')}${attrSchema.allowCustom ? ', ...' : ''})`;
        else if (attrSchema.min !== undefined && attrSchema.max !== undefined) {
          // The slider's range, and how far the text may go past it
          const { min, max } = textRange(attrSchema);
          const wider = min !== attrSchema.min || max !== attrSchema.max
            ? `; written, ${Number.isFinite(min) ? min : 'any'}..${Number.isFinite(max) ? max : 'any'}` : '';
          comment += ` (${attrSchema.min}..${attrSchema.max}${attrSchema.unit ? ' ' + attrSchema.unit : ''}${wider})`;
        }
        const wiring = modulationHelp(attrSchema);
        if (wiring) comment += `. Modulation: ${wiring}`;
        const example = exampleValue(attrName, attrSchema);
        // (each needed line once: a section may name the same variable twice)
        for (let i = 0; i < example.needs.length; i += 2) {
          if (!needs.includes(example.needs[i])) needs.push(...example.needs.slice(i, i + 2));
        }
        if (comment) body.push(`  # ${comment.trim()}`);
        body.push(`  ${attrName} ${example.value}`);
      }
      // An instrument needs an oscillator to make a sound
      if (type === 'instrument') body.push('  oscillator soft', '    wave triangle');
      // A mix sounds once something goes into it
      if (type === 'mix') body.push('', '# it sounds once something goes into it', 'oscillator tone', `  into ${name}`);
      // A component a section uses by name sounds only once it is named
      const uses = name && slots.get(type);
      if (uses) {
        const { section, attribute } = uses[0];
        body.push('', `# it sounds once ${section} names it`, section, `  ${attribute} ${name}`);
      }
      lines.push(`### ${type} — ${schema.description || ''}`, '', '```', ...needs, ...body, '```', '');
    }
  };

  emit('Components (audio building blocks; globally unique names)',
    Object.entries(COMPONENT_SCHEMAS).map(([t, s]) => [t, s, 'name']));
  emit('Sections',
    Object.entries(TRIGGER_SCHEMAS).map(([t, s]) => [t, s, { instrument: 'felt', note: 'c4', key: 'c1', pad: '1', cc: '74', knob: '1', slider: '1' }[t] || '']));

  lines.push(
    '## Wiring notes',
    '',
    '- `master` `filter` / `compressor` / `effect` attributes take a component NAME (e.g. `effect echo`); `filter` and `effect` take several, heard in order, on one line (`effect grit echo room`) or one line each; a filter or effect nothing names does nothing.',
    '- An oscillator\'s own `filter <name>` gives each of its notes a copy of that filter.',
    `- The short form: a component header without a name (\`oscillator\`, \`lowpass 800\`) is given one from the name pool. Indented under an oscillator or \`master\` without a name, a filter or effect is defined and used there: it goes into the first of its setting lines that takes it (an oscillator's \`filter\`, then \`effect\`; master's \`filter\` or \`effect\`). Its main setting can follow the type on the header line (${mainSettings()}); a fraction there is a length in bars (\`delay 1/8\`). A name can go before the main setting (\`lowpass tone 800\`, \`reverb hall 3s\` under master) so scenes and pattern steps reach it as \`tone.resonance\`; under an oscillator \`lowpass tone\` alone does the same. Otherwise a component with a name of its own means what it always did.`,
    '- Elements inherit unless set expressly: an oscillator without `attack`, `decay`, `sustain` or `release` uses master\'s.',
    '- Every number can carry `    modulation <source>` (4-space indent), optionally scaled: `modulation vibrato * 0.5`, or by a variable: `modulation vibrato * wobble`. Each attribute above says how its depth reads and whether it moves while sounding or is read as each note starts.',
    `- Sources: an lfo, envelope, noise, random or steps by name, or built in: ${Object.entries(BUILT_IN_SOURCES).map(([k, v]) => `\`${k}\` (${v})`).join(', ')}; or a controller read directly: ${Object.values(EXTERNAL_SOURCES).map(s => s.says).join('; ')}. Built-in sources and controllers count as depth 100.`,
    '- `steps` plays its `values` in order, one each `rate` (a fraction of a bar), at depth 100 in the unit of what it modulates (`values 0 700 1200` on a pitch: root, fifth, octave). `random` holds a new value each step of its `rate`. Every modulator takes `slew` (ms to reach a new value).',
    '- An envelope modulator takes `delay`, `hold`, `curve` (-100..100) and `repeat on` (not `loop`, which starts a loop block); an lfo takes `wave down` or `wave random`, `phase` (degrees) and `retrigger off` (free-running, every note joins it where it is).',
    '- `delay` and `reverb` take `freeze on`: nothing new goes in and the tail holds as it is.',
    '- A `variable` line can carry a modulation too: it moves every attribute that uses the variable, as if written under each.',
    '- An lfo, envelope or noise can be modulated itself (`rate`, `depth`), but not in a loop.',
    '- Components declared inside a `note`/`key` section apply per-voice (e.g. a per-note filter). A `note c` section (no octave) applies to every C; `note c4` adds to it and wins where both set a variable.',
    '- `delay` `time` and `lfo` `rate` can be written in bars or beats (`time 1/8 bar`, `rate 1 beat`, `1/4d bar` dotted, `1/8t bar` triplet) to follow master `tempo`; a plain number is ms or Hz as before.',
    '- Variables: `variable name = value` or with a range `variable cutoff = 2000 [200, 8000]`; reference them by bare name in attribute values and math expressions (`rate vibrato_rate + 2`).',
    '- Numbers are written alone, without units (`attack 100`, not `attack 100ms`); values outside an attribute\'s range are clamped, with a warning (a variable that puts an attribute outside its range is clamped while playing).',
    '- `# comment` lines are ignored, and so is anything after ` # ` on a line.',
    ''
  );
  return lines.join('\n');
}

let panel = null;

let release = null;
let onKey = null;

export function closeCheatsheet({ restore = true } = {}) {
  if (!panel) return;
  panel.remove();
  panel = null;
  document.removeEventListener('keydown', onKey);
  release?.({ restore });
  release = null;
}

export function toggleCheatsheet() {
  if (panel) {
    closeCheatsheet();
    return;
  }

  // One dialog at a time: help and the cheatsheet never stack
  closeHelp();

  panel = document.createElement('div');
  panel.id = 'cheatsheet';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Syntax cheatsheet');

  const header = document.createElement('div');
  header.className = 'cheat-header';
  header.textContent = 'HOT MIX syntax';
  const close = document.createElement('button');
  close.className = 'cheat-close';
  close.textContent = '✕';
  close.setAttribute('aria-label', 'Close cheatsheet');
  close.addEventListener('click', () => closeCheatsheet());
  header.appendChild(close);

  const body = document.createElement('div');
  body.className = 'cheat-body';
  body.appendChild(buildContent());

  panel.appendChild(header);
  panel.appendChild(body);
  document.body.appendChild(panel);

  onKey = (e) => {
    if (e.key === 'Escape') closeCheatsheet();
  };
  document.addEventListener('keydown', onKey);
  release = holdFocus(panel, () => closeCheatsheet({ restore: false }));
}
