// Chord definitions
const CHORD_DEFINITIONS = [
  {
    "name": "major",
    "semitones": [0, 4, 7]
  },
  {
    "name": "power",
    "semitones": [0, 7, 12]
  },
  {
    "name": "minor",
    "semitones": [0, 3, 7]
  },
  {
    "name": "diminished",
    "semitones": [0, 3, 6]
  },
  {
    "name": "augmented",
    "semitones": [0, 4, 8]
  },
  {
    "name": "sus2",
    "semitones": [0, 2, 7]
  },
  {
    "name": "sus4",
    "semitones": [0, 5, 7]
  },
  {
    "name": "major7",
    "semitones": [0, 4, 7, 11]
  },
  {
    "name": "minor7",
    "semitones": [0, 3, 7, 10]
  },
  {
    "name": "dominant7",
    "semitones": [0, 4, 7, 10]
  },
  {
    "name": "minor7b5",
    "semitones": [0, 3, 6, 10]
  },
  {
    "name": "diminished7",
    "semitones": [0, 3, 6, 9]
  },
  {
    "name": "major6",
    "semitones": [0, 4, 7, 9]
  },
  {
    "name": "minor6",
    "semitones": [0, 3, 7, 9]
  },
  {
    "name": "add9",
    "semitones": [0, 4, 7, 14]
  },
  {
    "name": "minor9",
    "semitones": [0, 3, 7, 10, 14]
  },
  {
    "name": "major9",
    "semitones": [0, 4, 7, 11, 14]
  }
];

// A chord written as semitones above the root (`chord 0 7`, `chord 0 3 10`)
// rather than by name: whole numbers from -24 to 36, at most 8
const SEMITONE = /^-?\d+$/;
function semitoneChord(words) {
  if (!words.length || words.length > 8 || !words.every(w => SEMITONE.test(w))) return null;
  const intervals = words.map(Number);
  return intervals.every(n => n >= -24 && n <= 36) ? intervals : null;
}

export { CHORD_DEFINITIONS, SEMITONE, semitoneChord };
