import { CHORD_DEFINITIONS } from './chords.js';
import { SCALE_NAMES, isNumeral, keyRule } from './scales.js';
import { waveRule } from './wave-shape.js';
import { outputRule } from './output.js';
/**
 * ============================================================================
 * COMPONENT AND ATTRIBUTE SCHEMAS
 * ============================================================================
 *
 * This file defines the schema for all component types, triggers, and their
 * attributes. These schemas drive:
 * - Document parsing and validation
 * - UI generation
 * - Audio engine instantiation
 * - Modulation routing
 *
 * The schema system enables adding new component types and attributes without
 * modifying parser, UI, or audio engine code.
 */

/**
 * Attribute types define how values are stored, validated, and rendered
 */
const AttributeType = {
  // Numeric value with range
  NUMBER: 'number',
  // Integer value with range
  INTEGER: 'integer',
  // Percentage (0-100, stored as 0-1 internally)
  PERCENTAGE: 'percentage',
  // Time value in milliseconds
  TIME_MS: 'time_ms',
  // Time value in seconds
  TIME_SEC: 'time_sec',
  // Frequency in Hz
  FREQUENCY: 'frequency',
  // Enum (predefined set of values)
  ENUM: 'enum',
  // Reference to a variable
  VARIABLE_REF: 'variable_ref',
  // Reference to a component (for modulation)
  COMPONENT_REF: 'component_ref'
};

/**
 * Component roles define how components are used in the audio graph
 */
const ComponentRole = {
  // Generates audio signal (oscillator)
  SOURCE: 'source',
  // Modulates other parameters (lfo, envelope)
  MODULATOR: 'modulator',
  // Processes audio signal (filter, compressor)
  PROCESSOR: 'processor',
  // A named point sounds go into (`mix drums`), with processors of its own
  MIX: 'mix'
};

/**
 * Names and values the language checks. Each rule returns null when the
 * text is fine, otherwise a short reason for the editor diagnostic.
 */
// One rule for every name a document declares (components, variables,
// named plays): a word of letters, digits and _, not starting with a digit
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const identifierRule = (name) => (IDENTIFIER.test(name)
  ? null
  : 'a name is one word of letters, digits and _, not starting with a digit');

// The keys of the playing keyboard (chromatic from C3, see app.js keyToNote)
const PLAYING_KEYS = 'zxcvbnm,./asdfghjkl;qwertyuiop1234567890'.split('');
// Note sections are matched against played notes, named with sharps
const NOTE_NAME = /^(c|c#|d|d#|e|f|f#|g|g#|a|a#|b)(-1|[0-9])?$/;
const MIDI_KEY_NAME = /^(c|c#|d|d#|e|f|f#|g|g#|a|a#|b)(-1|[0-9])$/;
const integerIn = (min, max) => (text) => {
  const n = /^\d+$/.test(text) ? parseInt(text, 10) : NaN;
  return n >= min && n <= max ? null : `a number from ${min} to ${max}`;
};

const CUSTOM_CHORD = /^-?\d+(\s+-?\d+)*$/;
// On a pad, key or button, a chord may also be a step of the key (chord IV)
const heldChordRule = (value) => (isNumeral(value) || !chordRule(value) ? null
  : isNumeral(value.toUpperCase()) ? `capitals: "chord ${value.toUpperCase()}" (the key decides whether it is major or minor)`
  : `${chordRule(value)}, or a step of the key, I to VII or V7`);
const chordRule = (value) => (value === 'none' || CUSTOM_CHORD.test(value) ||
  CHORD_DEFINITIONS.some(c => c.name === value)
  ? null
  : `a chord name (${CHORD_DEFINITIONS.slice(0, 4).map(c => c.name).join(', ')}...) or semitones like "0 4 7"`);
// A name written after a word (scene verse, starts bass)
const nameRule = (what) => (value) => (/^[a-zA-Z_][\w-]*$/.test(value) ? null : what);

// What a pad can add to the chord held (adds 7 9): its semitones above
// the root; sus2 and sus4 take the third away (engine.js _addTones)
const ADDED_TONES = ['6', '7', 'maj7', '9', 'b9', '#9', '11', '#11', '13', 'sus2', 'sus4'];
const addsRule = (value) => (value.split(/\s+/).every(w => ADDED_TONES.includes(w))
  ? null
  : `tones from ${ADDED_TONES.join(', ')}, like "7" or "7 9"`);

const registerRule = (value) => (value === 'none' || /^[a-g][#b]?-?\d$/i.test(value)
  ? null
  : 'a note such as c4, or none');
// A steps modulator's row: numbers, one per step
const STEP_VALUE = /^-?(\d+(\.\d+)?|\.\d+)$/;
const stepValuesRule = (value) => {
  const words = String(value).trim().split(/[\s,]+/).filter(Boolean);
  if (!words.length || !words.every(w => STEP_VALUE.test(w))) return 'numbers in order, like 0 50 100 25';
  return words.length > 64 ? 'up to 64 values' : null;
};
/** A steps modulator's values as numbers (a row of up to 64) */
function stepValuesOf(value) {
  const words = String(value ?? '').trim().split(/[\s,]+/).filter(w => STEP_VALUE.test(w));
  return words.slice(0, 64).map(Number);
}

// The attributes the effects share
const FREEZE = (what) => ({
  type: AttributeType.ENUM,
  values: ['off', 'on'],
  default: undefined,
  unset: 'off',
  description: `on: ${what}; off lets it fade (off unless set)`,
  ui: { control: 'select' }
});
const fxPercent = (value, description) => ({
  type: AttributeType.PERCENTAGE,
  min: 0,
  max: 100,
  step: 1,
  default: value,
  description,
  ui: { control: 'slider' },
  canReference: [AttributeType.VARIABLE_REF]
});
const fxRate = (value, description) => ({
  hardMax: 100,
  type: AttributeType.NUMBER,
  min: 0.01,
  max: 10,
  step: 0.01,
  default: value,
  unit: 'Hz',
  description: `${description}, in Hz, or one sweep per length in bars or beats (1 bar, 1/2 bar)`,
  tempoSync: 'hz',
  ui: { control: 'slider' },
  canReference: [AttributeType.VARIABLE_REF],
  modulationUnit: 'percentage'
});
const eqGain = (description) => ({
  type: AttributeType.NUMBER,
  min: -24,
  max: 24,
  step: 0.5,
  default: 0,
  unit: 'dB',
  description,
  ui: { control: 'slider' },
  canReference: [AttributeType.VARIABLE_REF]
});

/** An oscillator's `arp sparkle` or `strum sparkle`: which section it follows */
const followedPlay = (type) => ({
  type: AttributeType.ENUM,
  values: ['main', 'off'], // plus the document's named sections (panel)
  default: undefined, // no template line: new oscillators play as the rest do
  example: 'sparkle',
  exampleNeeds: [`${type} sparkle`, ''],
  description: `The named ${type} section this oscillator follows (${type} sparkle); off: it holds the chord whatever the rest do`,
  ui: { control: 'select', options: type },
  allowCustom: true,
});

/**
 * Define all component type schemas
 */
const COMPONENT_SCHEMAS = {
  oscillator: {
    role: ComponentRole.SOURCE,
    description: 'Audio oscillator that generates waveforms',
    attributes: {
      wave: {
        type: AttributeType.ENUM,
        values: ['sine', 'square', 'sawtooth', 'triangle', 'pulse', 'noise'],
        default: 'sine',
        description: 'Waveform: sine, square, sawtooth, triangle, pulse (as wide as duty), noise (white, no pitch; noise pink is softer), harmonics 1 0.5 0.33 (strengths, the fundamental first), or shape <formula of x> (one cycle, x from 0 to 2 pi: shape sin(x) + 0.3 * sin(3 * x))',
        ui: { control: 'select' },
        allowCustom: true, // harmonics and shape lines
        validate: waveRule
      },
      // A pulse's width; an lfo on it is pulse-width modulation. No
      // template line, and not shown until written.
      duty: {
        type: AttributeType.PERCENTAGE,
        min: 1,
        max: 99,
        step: 1,
        default: undefined,
        unset: 50,
        description: 'With wave pulse: how much of each cycle is high (50 is a square; 50 unless set)',
        ui: { control: 'slider', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'absolute'
      },
      // Written `plays` until Dec 22; the parser still reads that, with a warning
      part: {
        type: AttributeType.ENUM,
        values: ['both', 'chord', 'bass'],
        default: 'both',
        description: 'Which part this oscillator sounds in: the chord, the bass section, or both',
        ui: { control: 'select' }
      },
      play: {
        type: AttributeType.ENUM,
        values: ['main'], // plus the document's named play sections (panel)
        default: undefined, // no template line: new oscillators use the main play
        description: 'Named play section this oscillator follows (e.g. play sparkle); main is the unnamed one',
        ui: { control: 'select', options: 'plays' },
        allowCustom: true
      },
      arp: followedPlay('arp'),
      strum: followedPlay('strum'),
      octave: {
        hardMin: -6,
        hardMax: 6,
        type: AttributeType.INTEGER,
        min: -2,
        max: 2,
        step: 1,
        default: 0,
        description: 'Octave offset',
        ui: { control: 'slider' },
        modulationUnit: 'steps',
        modulationTiming: 'note'
      },
      detune: {
        hardMin: -1200,
        hardMax: 1200,
        type: AttributeType.INTEGER,
        min: -100,
        max: 100,
        step: 1,
        default: 0,
        unit: 'cents',
        description: 'Fine pitch adjustment',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'cents'
      },
      volume: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: 50,
        description: 'Oscillator volume',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      pitch: {
        hardMin: -4800,
        hardMax: 4800,
        type: AttributeType.INTEGER,
        min: -1200,
        max: 1200,
        step: 1,
        default: 0,
        unit: 'cents',
        description: 'Pitch offset in cents (base detune before modulation)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'cents'
      },
      // Unison: copies of the oscillator, detuned apart and spread across
      // the stereo field. No template line, and not shown until written.
      unison: {
        hardMax: 16,
        type: AttributeType.INTEGER,
        min: 1,
        max: 8,
        step: 1,
        default: undefined,
        unset: 1,
        description: 'Copies of this oscillator sounding together, detuned apart by spread (1 unless set)',
        ui: { control: 'slider', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'steps',
        modulationTiming: 'note'
      },
      spread: {
        type: AttributeType.NUMBER,
        min: 0,
        max: 100,
        step: 1,
        default: undefined,
        unset: 20,
        unit: 'cents',
        description: 'With unison: cents from the lowest copy to the highest (20 unless set)',
        ui: { control: 'slider', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      width: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: undefined,
        unset: 100,
        description: 'With unison: how far the copies spread left and right; 0 keeps them centred (100 unless set)',
        ui: { control: 'slider', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      // Envelope lines are inherited: an oscillator without its own takes
      // master's (`inherits`), so no default and no template line here
      attack: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: undefined,
        inherits: 'master',
        description: "Attack time (master's unless set here)",
        ui: { control: 'slider', label: 'attack time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      decay: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: undefined,
        inherits: 'master',
        description: "Decay time (master's unless set here)",
        ui: { control: 'slider', label: 'decay time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      sustain: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: undefined,
        inherits: 'master',
        description: "Sustain level (master's unless set here)",
        ui: { control: 'slider', label: 'sustain level' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      release: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 5000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: undefined,
        inherits: 'master',
        description: "Release time (master's unless set here)",
        ui: { control: 'slider', label: 'release time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      filter: {
        type: AttributeType.COMPONENT_REF,
        acceptsComponents: ['lowpass', 'highpass', 'bandpass', 'notch'],
        default: undefined,
        description: 'A filter of its own: each note gets one, so an envelope on its frequency sweeps every key press'
      },
      // Hard sync to another oscillator (the synth engine plays it). No
      // template line, and not shown until written.
      sync: {
        type: AttributeType.COMPONENT_REF,
        acceptsComponents: ['oscillator'],
        default: undefined,
        description: 'Hard sync: this oscillator starts its cycle again each time the named oscillator does, so it sounds at that one\'s pitch with its own as a bright formant (sweep its pitch for the classic sync sound)'
      },
      // Effects of its own, after its filter, in the order they are heard.
      // Inherits nothing: an oscillator without the line has none.
      effect: {
        type: AttributeType.COMPONENT_REF,
        acceptsComponents: ['distortion', 'pan', 'lowpass', 'highpass', 'bandpass', 'notch', 'compressor', 'delay', 'reverb', 'chorus', 'flanger', 'phaser', 'crush', 'eq', 'tape', 'shift'],
        list: true,
        default: undefined,
        description: 'Effects on this oscillator alone, after its filter, in the order they are heard: several names on one line (effect grit wide), or one effect line each. Each note gets its own; a delay or reverb is shared by every note of the oscillator'
      }
    }
  },

  // A named point other things feed with `into <name>` (CL-60, Dec 23). It
  // takes filter, effect and compressor lines as master does, then goes on
  // to master, or into another mix. Its other lines (into, send, feedback)
  // are added with the routing words below.
  mix: {
    role: ComponentRole.MIX,
    description: 'A named point sounds go into (into name): heard together through its own filters and effects, then on to master or into another mix',
    attributes: {
      volume: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: undefined,
        unset: 100,
        description: 'Level of the mix on its way out (100 unless set)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
    }
  },

  lfo: {
    role: ComponentRole.MODULATOR,
    main: 'rate', // the setting a header can carry: `lfo <value>`
    description: 'Low frequency oscillator for modulation',
    attributes: {
      rate: {
        hardMax: 20000, // up to audio rate
        type: AttributeType.NUMBER,
        min: 0,
        max: 20,
        step: 0.1,
        default: 5,
        unit: 'Hz',
        description: 'LFO rate in Hz, or one cycle per length in bars or beats to follow master tempo (1 bar, 1/4 bar, 1/8t bar, 1 beat)',
        tempoSync: 'hz',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      depth: {
        hardMin: -100000,
        hardMax: 100000,
        type: AttributeType.NUMBER,
        min: 0,
        max: 100,
        step: 1,
        default: 10,
        unit: 'cents',
        description: 'Modulation depth, read in the unit of what it modulates (cents for pitch, % of the value for volume and filters; each attribute says)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      wave: {
        type: AttributeType.ENUM,
        values: ['sine', 'triangle', 'square', 'sawtooth', 'down', 'random'],
        default: 'sine',
        description: 'LFO waveform: sine, triangle, square, sawtooth (rising), down (a falling ramp), random (a new value each cycle, held)',
        ui: { control: 'select' }
      },
      // Where in its cycle it starts; no template line
      phase: {
        type: AttributeType.NUMBER,
        min: 0,
        max: 360,
        step: 1,
        default: undefined,
        unset: 0,
        unit: 'degrees',
        description: 'Where in its cycle it starts, in degrees: 90 starts a sine at its top (0 unless set)',
        ui: { control: 'slider', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      retrigger: {
        type: AttributeType.ENUM,
        values: ['on', 'off'],
        default: undefined,
        unset: 'on',
        description: 'on: each note starts the lfo at its phase; off: it runs freely and every note joins it where it is, so a chord moves together (on unless set)',
        ui: { control: 'select' }
      }
    }
  },

  noise: {
    role: ComponentRole.MODULATOR,
    main: 'rate', // the setting a header can carry: `noise <value>`
    description: 'Random noise modulation for organic drift',
    attributes: {
      rate: {
        hardMax: 1000,
        type: AttributeType.NUMBER,
        min: 0.01,
        max: 10,
        step: 0.01,
        default: 0.5,
        unit: 'Hz',
        description: 'Rate of random value changes (lower = slower drift)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      depth: {
        hardMin: -100000,
        hardMax: 100000,
        type: AttributeType.NUMBER,
        min: 0,
        max: 100,
        step: 1,
        default: 2,
        unit: 'cents',
        description: 'Maximum deviation, read in the unit of what it modulates (cents for pitch, % of the value for volume and filters; each attribute says)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      }
    }
  },

  // A new random value at each step of its rate, held until the next (a
  // sample and hold): `rate 1 beat` for a new value each beat
  random: {
    role: ComponentRole.MODULATOR,
    description: 'A new random value at each step of its rate, held until the next',
    attributes: {
      rate: {
        hardMax: 1000,
        type: AttributeType.NUMBER,
        min: 0.01,
        max: 20,
        step: 0.01,
        default: 4,
        unit: 'Hz',
        description: 'New values a second, or one per length in bars or beats to follow master tempo (1 beat, 1/8 bar)',
        tempoSync: 'hz',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      depth: {
        hardMin: -100000,
        hardMax: 100000,
        type: AttributeType.NUMBER,
        min: 0,
        max: 100,
        step: 1,
        default: 10,
        unit: 'cents',
        description: 'Furthest a value goes either way, read in the unit of what it modulates (cents for pitch, % of the value for volume and filters; each attribute says)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      }
    }
  },

  // A row of values played in order, one per step, round and round
  steps: {
    role: ComponentRole.MODULATOR,
    description: 'A row of values played in order, one each step, round and round',
    attributes: {
      values: {
        type: AttributeType.ENUM,
        values: ['0 50 100 50', '0 100', '100 75 50 25'],
        default: '0 50 100 50',
        description: 'The values in order (up to 64), in the unit of what it modulates at depth 100: values 0 700 1200 on a pitch plays a root, a fifth and an octave',
        ui: { control: 'select' },
        allowCustom: true,
        validate: stepValuesRule
      },
      rate: {
        hardMin: 0.001,
        hardMax: 16,
        type: AttributeType.NUMBER,
        min: 0.03125,
        max: 4,
        step: 0.03125,
        default: 0.125,
        description: 'How long each value lasts, in bars at master tempo (1/16, 1/8, 1/4... up to 4)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      depth: {
        hardMin: -100000,
        hardMax: 100000,
        type: AttributeType.NUMBER,
        min: 0,
        max: 400,
        step: 1,
        default: 100,
        description: 'How much of each value is heard: at 100 the values are read as written, in the unit of what it modulates',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      }
    }
  },

  delay: {
    role: ComponentRole.PROCESSOR,
    main: 'time', // the setting a header can carry: `delay <value>`
    description: 'Echo/delay effect',
    // Inside a note or key section it sits after the note's envelope and
    // the note lasts until its echoes have died away
    ringsOut: true,
    attributes: {
      time: {
        hardMax: 10000,
        type: AttributeType.TIME_MS,
        min: 1,
        max: 2000,
        step: 1,
        default: 300,
        description: 'Delay time in ms, or in bars or beats to follow master tempo (1/8 bar, 1/4d bar dotted, 1/8t bar triplet, 1 beat); up to 2000 ms',
        tempoSync: 'ms',
        ui: { control: 'slider', label: 'delay time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      feedback: {
        hardMax: 100, // past 95 only with master's limiter on (the parser checks)
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 95,
        step: 1,
        default: 35,
        description: 'Echo feedback amount',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      mix: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: 40,
        description: 'Wet/dry balance',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      freeze: FREEZE('the echoes repeat as they are, forever, and nothing new goes in')
    }
  },

  reverb: {
    role: ComponentRole.PROCESSOR,
    main: 'decay', // the setting a header can carry: `reverb <value>`
    description: 'Reverberation (generated impulse response)',
    ringsOut: true,
    attributes: {
      decay: {
        hardMax: 20000,
        type: AttributeType.TIME_MS,
        min: 100,
        max: 8000,
        step: 50,
        default: 1500,
        description: 'Reverb tail length',
        ui: { control: 'slider', label: 'decay time' },
        canReference: [AttributeType.VARIABLE_REF],
        noModulation: 'a new decay builds a new reverb, so it can\'t move while sounding; modulate mix instead'
      },
      mix: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: 30,
        description: 'Wet/dry balance',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      freeze: FREEZE('the room rings on as it is, forever, and nothing new goes in')
    }
  },

  distortion: {
    role: ComponentRole.PROCESSOR,
    main: 'amount', // the setting a header can carry: `distortion <value>`
    description: 'Waveshaping distortion',
    attributes: {
      amount: {
        type: AttributeType.INTEGER,
        min: 0,
        max: 100,
        step: 1,
        default: 25,
        description: 'Drive amount',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        // The curve is built for the written amount; modulation drives the
        // signal into it harder or softer
        modulationUnit: 'percentage',
        modulationNote: 'drives the signal harder into the curve'
      },
      mix: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: 100,
        description: 'Wet/dry balance',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      }
    }
  },

  pan: {
    role: ComponentRole.PROCESSOR,
    main: 'position', // the setting a header can carry: `pan <value>`
    description: 'Stereo position',
    attributes: {
      position: {
        type: AttributeType.INTEGER,
        min: -100,
        max: 100,
        step: 1,
        default: 0,
        description: 'Stereo position (-100 left, 100 right)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      }
    }
  },

  // Movement effects: a short delay or a row of allpass filters, swept by
  // an lfo of their own
  chorus: {
    role: ComponentRole.PROCESSOR,
    main: 'rate', // the setting a header can carry: `chorus <value>`
    description: 'Chorus: copies of the sound, slightly delayed and swaying, left and right',
    attributes: {
      rate: fxRate(0.8, 'How fast the copies sway'),
      depth: fxPercent(30, 'How far the copies sway in pitch'),
      mix: fxPercent(50, 'Wet/dry balance'),
    }
  },

  flanger: {
    role: ComponentRole.PROCESSOR,
    main: 'rate', // the setting a header can carry: `flanger <value>`
    description: 'Flanger: a very short delay swept up and down, the jet-plane whoosh',
    attributes: {
      rate: fxRate(0.25, 'How fast the sweep goes up and down'),
      depth: fxPercent(60, 'How far the sweep goes'),
      mix: fxPercent(50, 'Wet/dry balance'),
    }
  },

  phaser: {
    role: ComponentRole.PROCESSOR,
    main: 'rate', // the setting a header can carry: `phaser <value>`
    description: 'Phaser: notches swept up and down the spectrum',
    attributes: {
      rate: fxRate(0.4, 'How fast the notches sweep'),
      depth: fxPercent(60, 'How far the notches sweep'),
      mix: fxPercent(50, 'Wet/dry balance (50 makes the deepest notches)'),
    }
  },

  crush: {
    role: ComponentRole.PROCESSOR,
    main: 'bits', // the setting a header can carry: `crush <value>`
    description: 'Bit crusher: fewer bits and a lower sample rate, for a gritty, lo-fi sound',
    attributes: {
      bits: {
        type: AttributeType.NUMBER,
        min: 1,
        max: 16,
        step: 0.1,
        default: 8,
        unit: 'bits',
        description: 'How finely each sample is measured: 16 is clean, 4 is harsh, 1 is a buzz',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      rate: {
        type: AttributeType.FREQUENCY,
        min: 200,
        max: 48000,
        step: 10,
        default: 12000,
        unit: 'Hz',
        description: 'The sample rate it holds each sample to: lower is grainier',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'frequency'
      },
      mix: fxPercent(100, 'Wet/dry balance'),
    }
  },

  eq: {
    role: ComponentRole.PROCESSOR,
    description: 'Three-band equaliser: turn the lows, mids and highs up or down, or tilt the whole sound',
    attributes: {
      low: eqGain('Lows (below about 200 Hz), up or down'),
      mid: eqGain('Mids (around 1 kHz), up or down'),
      high: eqGain('Highs (above about 4 kHz), up or down'),
      tilt: {
        ...eqGain('Tilts the whole sound around 1 kHz: above 0 brighter (highs up, lows down), below 0 darker (0 unless set)'),
        min: -12,
        max: 12,
        default: undefined,
        unset: 0,
        ui: { control: 'slider', hideUnset: true },
      },
    }
  },

  tape: {
    role: ComponentRole.PROCESSOR,
    main: 'wobble', // the setting a header can carry: `tape <value>`
    description: 'Tape: the slow pitch wobble, fast flutter, hiss and warm saturation of a tape machine',
    attributes: {
      wobble: fxPercent(20, 'Slow drift of pitch, as a stretched tape'),
      flutter: fxPercent(10, 'Fast shimmer of pitch'),
      hiss: fxPercent(5, 'Tape noise underneath'),
      saturation: fxPercent(30, 'How hard the sound is driven into the tape: warmth, then grit'),
    }
  },

  shift: {
    role: ComponentRole.PROCESSOR,
    main: 'pitch', // the setting a header can carry: `shift <value>`
    description: 'Pitch shift: the sound moved up or down without changing its speed',
    attributes: {
      pitch: {
        hardMin: -4800,
        hardMax: 4800,
        type: AttributeType.NUMBER,
        min: -2400,
        max: 2400,
        step: 1,
        default: 1200,
        unit: 'cents',
        description: 'How far it moves, in cents: 1200 an octave up, -700 a fifth down',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'cents'
      },
      mix: fxPercent(50, 'Wet/dry balance: 50 plays the shifted sound with the original'),
    }
  },

  envelope: {
    role: ComponentRole.MODULATOR,
    description: 'Envelope (attack, decay, sustain, release) to modulate with',
    attributes: {
      attack: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: 100,
        description: 'Attack time',
        ui: { control: 'slider', label: 'attack time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      decay: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: 100,
        description: 'Decay time',
        ui: { control: 'slider', label: 'decay time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      sustain: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: 100,
        description: 'Sustain level',
        ui: { control: 'slider', label: 'sustain level' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      release: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 5000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 50,
        default: 500,
        description: 'Release time',
        ui: { control: 'slider', label: 'release time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      depth: {
        hardMin: -100000, // negative: a pitch drop (a kick) or a closing filter
        hardMax: 100000,
        type: AttributeType.NUMBER,
        min: 0,
        max: 400,
        step: 1,
        default: 100,
        description: 'Modulation depth at the envelope\'s peak, read in the unit of what it modulates (each attribute says); negative moves the other way, such as a pitch drop',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      // Shape beyond ADSR: none has a template line, all are unset until written
      delay: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true,
        step: 10,
        default: undefined,
        unset: 0,
        description: 'Time it waits after the key goes down before the attack starts (0 unless set)',
        ui: { control: 'slider', label: 'delay time', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      hold: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true,
        step: 10,
        default: undefined,
        unset: 0,
        description: 'Time it stays at the top after the attack, before the decay (0 unless set)',
        ui: { control: 'slider', label: 'hold time', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      curve: {
        type: AttributeType.NUMBER,
        min: -100,
        max: 100,
        step: 1,
        default: undefined,
        unset: 0,
        description: 'The bend of each stage: 0 is a straight line; above 0 moves fast at first and settles slowly (as analog envelopes do); below 0 starts slowly and speeds up (0 unless set)',
        ui: { control: 'slider', hideUnset: true },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      // (not `loop`: a line starting `loop` begins a loop)
      repeat: {
        type: AttributeType.ENUM,
        values: ['off', 'on'],
        default: undefined,
        unset: 'off',
        description: 'on: while the key is held the attack, hold and decay go round again, from the sustain level up to the top (off unless set)',
        ui: { control: 'select' }
      }
    }
  },

  lowpass: {
    role: ComponentRole.PROCESSOR,
    main: 'frequency', // the setting a header can carry: `lowpass <value>`
    description: 'Low-pass filter',
    attributes: {
      frequency: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: 20000,
        unit: 'Hz',
        description: 'Filter cutoff frequency',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'frequency'
      },
      resonance: {
        type: AttributeType.NUMBER,
        min: 0.0001,
        max: 20,
        step: 0.1,
        default: 1,
        description: 'Filter resonance (Q factor)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      }
    }
  },

  highpass: {
    role: ComponentRole.PROCESSOR,
    main: 'frequency', // the setting a header can carry: `highpass <value>`
    description: 'High-pass filter',
    attributes: {
      frequency: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: 20,
        unit: 'Hz',
        description: 'Filter cutoff frequency',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'frequency'
      },
      resonance: {
        type: AttributeType.NUMBER,
        min: 0.0001,
        max: 20,
        step: 0.1,
        default: 1,
        description: 'Filter resonance (Q factor)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      }
    }
  },

  bandpass: {
    role: ComponentRole.PROCESSOR,
    main: 'frequency', // the setting a header can carry: `bandpass <value>`
    description: 'Band-pass filter',
    attributes: {
      frequency: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: 2000,
        unit: 'Hz',
        description: 'Centre of the band',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'frequency'
      },
      width: {
        type: AttributeType.NUMBER,
        min: 0.1,
        max: 8,
        step: 0.1,
        default: undefined,
        unit: 'octaves',
        description: 'How wide the band is, in octaves around its frequency',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      low: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: undefined,
        unit: 'Hz',
        pairedWith: 'high',
        modulationUnit: 'frequency',
        description: 'Where the band starts (with high, in place of frequency and width)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      high: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: undefined,
        unit: 'Hz',
        pairedWith: 'low',
        modulationUnit: 'frequency',
        description: 'Where the band ends (with low, in place of frequency and width)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      resonance: {
        type: AttributeType.NUMBER,
        min: 0.0001,
        max: 20,
        step: 0.1,
        default: 1,
        description: 'How sharp the band is, as Q (width says it in octaves)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      }
    }
  },

  notch: {
    role: ComponentRole.PROCESSOR,
    main: 'frequency', // the setting a header can carry: `notch <value>`
    description: 'Notch filter (band-stop)',
    attributes: {
      frequency: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: 2000,
        unit: 'Hz',
        description: 'Centre of the notch',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'frequency'
      },
      width: {
        type: AttributeType.NUMBER,
        min: 0.1,
        max: 8,
        step: 0.1,
        default: undefined,
        unit: 'octaves',
        description: 'How wide the notch is, in octaves around its frequency',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      low: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: undefined,
        unit: 'Hz',
        pairedWith: 'high',
        modulationUnit: 'frequency',
        description: 'Where the notch starts (with high, in place of frequency and width)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      high: {
        type: AttributeType.FREQUENCY,
        min: 20,
        max: 20000,
        step: 1,
        default: undefined,
        unit: 'Hz',
        pairedWith: 'low',
        modulationUnit: 'frequency',
        description: 'Where the notch ends (with low, in place of frequency and width)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      resonance: {
        type: AttributeType.NUMBER,
        min: 0.0001,
        max: 20,
        step: 0.1,
        default: 1,
        description: 'How sharp the notch is, as Q (width says it in octaves)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      }
    }
  },

  compressor: {
    role: ComponentRole.PROCESSOR,
    main: 'threshold', // the setting a header can carry: `compressor <value>`
    description: 'Dynamic range compressor',
    attributes: {
      threshold: {
        type: AttributeType.NUMBER,
        min: -100,
        max: 0,
        step: 1,
        default: -20,
        unit: 'dB',
        description: 'Compression threshold',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      ratio: {
        type: AttributeType.NUMBER,
        min: 1,
        max: 20,
        step: 0.1,
        default: 12,
        description: 'Compression ratio',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      knee: {
        type: AttributeType.NUMBER,
        min: 0,
        max: 40,
        step: 1,
        default: 30,
        unit: 'dB',
        description: 'Knee width',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF]
      },
      // Milliseconds, like every other time (seconds until Dec 22: the
      // parser warns on a value that still looks like seconds)
      attack: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 1000,
        step: 1,
        default: 3,
        description: 'Attack time in ms',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      release: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 3000,
        step: 10,
        default: 250,
        description: 'Release time in ms',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      }
    }
  }
};

// A recording played as an instrument (src/engine/samples.js): an
// oscillator whose sound is a file dropped on the page, not a wave. Other
// keys play it faster or slower, so its pitch and length move together, as
// tape does. Stored with the oscillators, so it sounds wherever they do.
const SAMPLE_NOTE = /^[a-g][#b]?-?\d$/i;
const { wave: _wave, sync: _sync, ...OSCILLATOR_LINES } = COMPONENT_SCHEMAS.oscillator.attributes;
COMPONENT_SCHEMAS.sample = {
  role: ComponentRole.SOURCE,
  description: 'A sound file played as an instrument: drop a file on the page to add one',
  attributes: {
    file: {
      type: AttributeType.ENUM,
      values: [], // the sounds this browser keeps (panel)
      default: undefined,
      description: 'The sound: its file name and fingerprint, written when you drop the file on the page. The sound is kept in this browser; a shared link carries the name only',
      ui: { control: 'select', options: 'samples' },
      allowCustom: true,
      example: 'bell.wav #3f9a2c1e',
      validate: (value) => (value.trim() ? null : 'a sound file name'),
    },
    root: {
      type: AttributeType.ENUM,
      values: ['c3', 'c4', 'c5'],
      default: 'c4',
      description: 'The note that plays the sound as recorded; higher notes play it faster and shorter, lower ones slower and longer',
      ui: { control: 'select' },
      allowCustom: true,
      validate: (value) => (SAMPLE_NOTE.test(value) ? null : 'a note such as c4 or f#3'),
    },
    start: {
      type: AttributeType.TIME_MS,
      min: 0,
      max: 2000,
      openAbove: true,
      step: 10,
      default: undefined,
      unset: 0,
      description: 'Where in the file the sound starts (0 unless set)',
      ui: { control: 'slider', hideUnset: true },
      canReference: [AttributeType.VARIABLE_REF],
      noModulation: 'it is read as the sound is loaded',
    },
    end: {
      type: AttributeType.TIME_MS,
      min: 0,
      max: 10000,
      openAbove: true,
      step: 10,
      default: undefined,
      unset: 0,
      description: 'Where in the file the sound stops (the end of the file unless set, or 0)',
      ui: { control: 'slider', hideUnset: true },
      canReference: [AttributeType.VARIABLE_REF],
      noModulation: 'it is read as the sound is loaded',
    },
    // (not `loop`: a line starting `loop` begins a loop)
    repeat: {
      type: AttributeType.ENUM,
      values: ['off', 'on'],
      default: 'off',
      description: 'on: from the end back to the start for as long as the note is held',
      ui: { control: 'select' },
    },
    ...OSCILLATOR_LINES,
  },
};

/**
 * Define trigger schemas
 * Triggers create scopes and can contain components, attributes, and variable overrides
 */
// The six colours of the palette (style.css --spray-*), in order
const SECTION_COLORS = ['yellow', 'blue', 'green', 'red', 'pink', 'orange'];
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const sliceColorsRule = (value) => (value.split(/\s+/).every(w => SECTION_COLORS.includes(w) || HEX_COLOR.test(w))
  ? null
  : `plain, colors, or colours in order, like "pink blue yellow" (${SECTION_COLORS.join(', ')} or #hex)`);

const FIRST_ATTRIBUTE = {
  type: AttributeType.ENUM,
  values: ['on', 'off'],
  default: undefined,
  flag: true, // written on its own: `first`
  description: 'Written on its own, first: this section wins over the others that reach the same note. Without it a held key or pad wins, then the exact note (note c4), then the note in any octave (note c), then the document',
  ui: { control: 'select' },
};

// `arp sparkle`: a name an oscillator can follow. on, off and main already
// mean something there (`arp off`)
const playName = (name) => (['on', 'off', 'main'].includes(name) ? `a name other than "${name}"` : identifierRule(name));

/** `arp` or `strum` on a held key, pad or button */
const heldPlay = (what) => ({
  type: AttributeType.ENUM,
  values: ['on', 'off'],
  default: undefined,
  flag: true, // written on its own: `arp`
  description: `Written on its own, ${what}; off: they sound all at once`,
  ui: { control: 'select' },
});

// `from pads` (CL-79): a pad, MIDI key or cc section answers only the
// device named by a `device pads = launchpad` line. Without it, any device.
const FROM_ATTRIBUTE = {
  type: AttributeType.ENUM,
  values: [], // the document's device names (panel)
  allowCustom: true,
  validate: (name) => (IDENTIFIER.test(name) ? null : 'the name of a device, from a line like "device pads = launchpad"'),
  default: undefined,
  example: 'pads',
  exampleNeeds: ['device pads = launchpad', ''],
  description: 'Only this device plays it: a name from a "device pads = launchpad" line. Without it, any device does',
  ui: { control: 'select', options: 'devices' },
};

const TRIGGER_SCHEMAS = {
  master: {
    description: 'The whole instrument: level, the envelope oscillators inherit, chord, tempo, filter and effects',
    allowsName: false,
    canHaveAttributes: true,
    canContainComponents: true,
    canOverrideVariables: true,
    attributes: {
      volume: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: 80,
        description: 'Master volume',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      attack: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: 100,
        description: 'Master attack time',
        ui: { control: 'slider', label: 'attack time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      decay: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: 100,
        description: 'Master decay time',
        ui: { control: 'slider', label: 'decay time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      sustain: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        default: 100,
        description: 'Master sustain level',
        ui: { control: 'slider', label: 'sustain level' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      release: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 5000,
        openAbove: true, // the slider's end; any longer time can be written
        step: 10,
        default: 500,
        description: 'Master release time',
        ui: { control: 'slider', label: 'release time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      filter: {
        type: AttributeType.COMPONENT_REF,
        acceptsComponents: ['lowpass', 'highpass', 'bandpass', 'notch'],
        list: true,
        description: 'Master filters, in the order they are heard: several names on one line (filter warm thin), or one filter line each'
      },
      compressor: {
        type: AttributeType.COMPONENT_REF,
        acceptsComponents: ['compressor'],
        description: 'Master compressor'
      },
      effect: {
        type: AttributeType.COMPONENT_REF,
        acceptsComponents: ['delay', 'reverb', 'distortion', 'pan', 'chorus', 'flanger', 'phaser', 'crush', 'eq', 'tape', 'shift'],
        list: true,
        description: 'Master effects, in the order they are heard: several names on one line (effect echo room), or one effect line each'
      },
      chord: {
        type: AttributeType.ENUM,
        values: ['none'], // Will be populated from chords.js via initializeChordValues()
        default: 'none',
        description: 'Global chord',
        ui: { control: 'select' },
        allowCustom: true, // Allows custom numeric chord definitions
        validate: chordRule
      },
      key: {
        type: AttributeType.ENUM,
        values: ['none', ...SCALE_NAMES.map(scale => `c ${scale}`)],
        default: undefined, // unset: no key
        description: 'A key, a note and a scale (key d minor), for chords on, snap on and pads with chord IV',
        ui: { control: 'select' },
        allowCustom: true,
        validate: keyRule
      },
      chords: {
        type: AttributeType.ENUM,
        values: ['off', 'on'],
        default: undefined, // unset: off
        description: 'With a key set, chords on makes every note you play the chord of the key built on it (in d minor, d plays d minor and e plays e diminished), moving smoothly from one to the next unless leading is off',
        ui: { control: 'select' }
      },
      snap: {
        type: AttributeType.ENUM,
        values: ['off', 'on'],
        default: undefined, // unset: off
        description: 'With a key set, snap on moves notes outside the key to the nearest note in it',
        ui: { control: 'select' }
      },
      voicing: {
        type: AttributeType.ENUM,
        values: ['close', 'open', 'drop2', 'spread'],
        default: 'close',
        description: 'How chord tones are spaced',
        ui: { control: 'select' }
      },
      leading: {
        type: AttributeType.ENUM,
        values: ['off', 'on'],
        default: 'off',
        description: 'Voice leading: each chord picks the inversion that moves least from the last one',
        ui: { control: 'select' }
      },
      register: {
        type: AttributeType.ENUM,
        values: ['none', 'c3', 'c4', 'c5'],
        default: 'none',
        description: 'Note the chord is centred on (e.g. c4), whatever key you play',
        ui: { control: 'select' },
        allowCustom: true,
        validate: registerRule
      },
      bend: {
        type: AttributeType.INTEGER,
        min: 0,
        max: 48, // the slider's end; any larger number can be written
        openAbove: true,
        step: 1,
        default: 2,
        unit: 'semitones',
        description: 'Pitch bend range of a MIDI controller (strip or wheel), in semitones each way; 48 suits MPE, and any number can be written',
        ui: { control: 'slider' },
        noModulation: 'it is the range of the controller\'s wheel; to wire the wheel to something, write "modulation bend" there'
      },
      limiter: {
        type: AttributeType.ENUM,
        values: ['off', 'on'],
        default: 'off',
        description: 'on: a limiter last before the output, after master volume modulation, looks 5 ms ahead so no peak leaves above -1 dB',
        ui: { control: 'select' }
      },
      balance: {
        type: AttributeType.ENUM,
        values: ['on', 'off'],
        default: 'on',
        description: 'on: bigger chords are turned down (by the square root of their size); off: every note at full level',
        ui: { control: 'select' }
      },
      voices: {
        type: AttributeType.ENUM,
        values: ['poly', 'mono'],
        default: 'poly',
        description: 'poly: every key you hold sounds; mono: one note at a time, the newest key, and played legato the note moves without starting again',
        ui: { control: 'select' }
      },
      glide: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 2000,
        step: 10,
        default: 0,
        description: 'Time a new note takes to slide from the pitch of the last one; 0 jumps straight there',
        ui: { control: 'slider', label: 'glide time' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      velocity: {
        type: AttributeType.ENUM,
        values: ['linear', 'soft', 'hard', 'full'],
        default: 'linear',
        description: 'Velocity curve: linear as played; soft makes light playing louder; hard needs a firmer touch; full plays every note at full velocity',
        ui: { control: 'select' }
      },
      tempo: {
        type: AttributeType.NUMBER,
        min: 40,
        max: 240,
        hardMin: 20,
        hardMax: 400,
        step: 1,
        default: 100,
        unit: 'bpm',
        description: 'Tempo for arpeggios, bass rhythm, and delay times and lfo rates written in bars or beats',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      }
    }
  },

  play: {
    description: 'How a held chord is played: all at once, strummed, or arpeggiated',
    validateName: identifierRule,
    canHaveAttributes: true,
    canContainComponents: false,
    canOverrideVariables: false,
    attributes: {
      mode: {
        type: AttributeType.ENUM,
        values: ['chord', 'strum', 'arp'],
        default: 'chord',
        description: 'chord: all tones at once; strum: one after another; arp: repeating pattern',
        ui: { control: 'select' }
      },
      strum: {
        type: AttributeType.TIME_MS,
        min: 0,
        max: 200,
        step: 1,
        default: 30,
        description: 'Time between strummed tones',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      direction: {
        type: AttributeType.ENUM,
        values: ['up', 'down', 'updown', 'random'],
        default: 'up',
        description: 'Order of strummed or arpeggiated tones',
        ui: { control: 'select' }
      },
      rate: {
        type: AttributeType.NUMBER,
        min: 0.03125,
        max: 1,
        step: 0.03125,
        default: 0.125,
        description: 'Arpeggio step as a fraction of a bar (1/16, 1/8, 1/4...)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      octaves: {
        hardMax: 6,
        type: AttributeType.INTEGER,
        min: 1,
        max: 3,
        step: 1,
        default: 1,
        description: 'Octaves the arpeggio climbs through',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'steps',
        modulationTiming: 'note'
      },
      gate: {
        type: AttributeType.PERCENTAGE,
        min: 5,
        max: 100,
        step: 1,
        default: 80,
        description: 'Arpeggio note length, as a share of the step',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationTiming: 'note'
      },
      sync: {
        type: AttributeType.ENUM,
        values: ['on', 'off'],
        default: undefined, // unset: on
        unset: 'on',
        description: 'on: arpeggio steps fall on the beat of master tempo, shared with the bass and loops, starting on the next step; off: it starts when the key goes down',
        ui: { control: 'select' }
      }
    }
  },

  // How a held chord is played, each by its own name (`play` with a `mode`
  // until Dec 28; still read, see the end of this file)
  arp: {
    description: 'A held chord as an arpeggio: its notes one at a time, over and over',
    validateName: playName,
    canHaveAttributes: true,
    canContainComponents: false,
    canOverrideVariables: false,
    attributes: {}, // filled in below, from play's
  },

  strum: {
    description: 'A held chord strummed: its notes one after another, then held',
    validateName: playName,
    canHaveAttributes: true,
    canContainComponents: false,
    canOverrideVariables: false,
    attributes: {}, // filled in below, from play's
  },

  bass: {
    description: 'Automatic bass line that follows the chord root',
    allowsName: false,
    // Shown with an unknown attribute: the bass's sound is set elsewhere
    attributeHint: 'the bass part is played by oscillators with "part bass"; set its sound there',
    canHaveAttributes: true,
    canContainComponents: false,
    canOverrideVariables: false,
    attributes: {
      mode: {
        type: AttributeType.ENUM,
        values: ['off', 'root', 'fifth', 'walk'],
        default: 'off',
        description: 'root: the chord root; fifth: alternates root and fifth (held: both together); walk: a walking line through the chord, each fourth step a semitone into the root',
        ui: { control: 'select' }
      },
      octave: {
        hardMin: -5,
        hardMax: 2,
        type: AttributeType.INTEGER,
        min: -3,
        max: 0,
        step: 1,
        default: -1,
        description: 'Octaves below the played root',
        ui: { control: 'slider' },
        modulationUnit: 'steps',
        modulationTiming: 'note'
      },
      rhythm: {
        type: AttributeType.NUMBER,
        min: 0,
        max: 1,
        step: 0.03125,
        default: 0,
        description: '0 holds the bass note (a walk then steps in quarters); otherwise a fraction of a bar (1/4, 1/8...)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage',
        modulationTiming: 'note'
      },
      sync: {
        type: AttributeType.ENUM,
        values: ['on', 'off'],
        default: undefined, // unset: on
        unset: 'on',
        description: 'on: bass steps fall on the beat of master tempo, shared with arpeggios and loops; off: the line starts when the key goes down',
        ui: { control: 'select' }
      }
    }
  },

  display: {
    description: 'The live display under the right pane: the colours of Terrain',
    allowsName: false,
    canHaveAttributes: true,
    canContainComponents: false,
    canOverrideVariables: false,
    attributes: {
      front: {
        type: AttributeType.ENUM,
        values: SECTION_COLORS,
        default: undefined, // unset: the theme's accent
        description: 'Colour filling the front slice of Terrain (a palette name or any CSS colour); unset, the theme accent',
        ui: { control: 'select' },
        allowCustom: true,
      },
      slices: {
        type: AttributeType.ENUM,
        values: ['plain', 'colors'],
        default: 'plain',
        description: 'plain: every slice in ink; colors: each slice takes the next palette colour and keeps it as it moves back; or name the colours in order',
        ui: { control: 'select' },
        allowCustom: true,
        validate: sliceColorsRule,
      },
    }
  },

  note: {
    description: 'One note, such as c4; without an octave (note c) it sets the chord of every C',
    requiresName: true,
    validateName: (name) => (NOTE_NAME.test(name) ? null : 'a note name in lower case with sharps, like c, f# or c4'),
    canHaveAttributes: true,
    canContainComponents: true,
    canOverrideVariables: true,
    attributes: {
      // `first` on its own line: this section wins over the others that
      // reach the same note (engine.js reachOrder)
      first: FIRST_ATTRIBUTE,
      chord: {
        type: AttributeType.ENUM,
        values: ['none'], // Populated from chords.js via initializeChordValues()
        default: 'none',
        description: 'Chord played for this note (overrides the master chord)',
        ui: { control: 'select' },
        allowCustom: true,
        validate: chordRule
      },
      key: {
        type: AttributeType.ENUM,
        values: ['none', ...SCALE_NAMES.map(scale => `c ${scale}`)],
        default: undefined, // unset: no key
        description: 'Key while this note is held, a note and a scale (key g major)',
        ui: { control: 'select' },
        allowCustom: true,
        validate: keyRule
      }
    }
  },

  cc: {
    description: 'MIDI CC mapping — the named controller drives a variable',
    requiresName: true,
    validateName: integerIn(0, 127),
    canHaveAttributes: true,
    canContainComponents: false,
    canOverrideVariables: false,
    attributes: {
      from: FROM_ATTRIBUTE,
      controls: {
        type: AttributeType.VARIABLE_REF,
        description: "Variable this CC controls (uses the variable's [min, max] range)",
        canReference: [AttributeType.VARIABLE_REF]
      }
      // chord and mode: a controller button as a chord key (below)
    }
  },

  key: {
    description: 'A computer key: held, it changes the notes you play (a chord, a play mode, pitch or volume)',
    requiresName: true,
    // A computer key, or a MIDI keyboard's key by its note (key c1), so a
    // low octave of the controller can hold the chords
    validateName: (name) => (PLAYING_KEYS.includes(name) || MIDI_KEY_NAME.test(name)
      ? null
      : 'a key of the playing keyboard: z-/, a-;, q-p or 1-0 (lower case), or a MIDI key by its note, like c1'),
    canHaveAttributes: true,
    canContainComponents: true,
    canOverrideVariables: true,
    attributes: {
      // `first` on its own line: this section wins over the others that
      // reach the same note (engine.js reachOrder)
      first: FIRST_ATTRIBUTE,
      from: { ...FROM_ATTRIBUTE, description: 'For a MIDI key: only this device plays it, a name from a "device keys = minilab" line. Without it, any device does' },
      chord: {
        type: AttributeType.ENUM,
        values: ['none'], // Populated from chords.js via initializeChordValues()
        default: undefined, // no template line: a new key isn't a chord key
        description: 'Chord for the notes played while this key is held (minor); or a step of the key (IV), which plays that chord by itself',
        ui: { control: 'select' },
        allowCustom: true,
        validate: heldChordRule
      },
      key: {
        type: AttributeType.ENUM,
        values: ['none', ...SCALE_NAMES.map(scale => `c ${scale}`)],
        default: undefined, // unset: no key
        description: 'Key while this is held, a note and a scale (key g major). With latch on it stays until another such pad or key is pressed',
        ui: { control: 'select' },
        allowCustom: true,
        validate: keyRule
      },
      mode: {
        type: AttributeType.ENUM,
        values: ['chord', 'strum', 'arp'],
        default: undefined,
        description: 'Play mode while this key is held (now written arp or strum)',
        ui: { control: 'select' }
      },
      arp: heldPlay('arp: while this is held, chords play as an arpeggio, set by the arp section'),
      strum: heldPlay('strum: while this is held, chords are strummed, set by the strum section'),
      pitch: {
        type: AttributeType.INTEGER,
        min: -1200,
        max: 1200,
        hardMin: -4800,
        hardMax: 4800,
        step: 1,
        default: 0,
        unit: 'cents',
        description: 'Pitch offset applied when key is held',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'cents'
      },
      volume: {
        type: AttributeType.PERCENTAGE,
        min: 0,
        max: 100,
        step: 1,
        // No template line: a new key plays its notes at their own level
        // (elements inherit unless set expressly); unset, it is 100
        default: undefined,
        unset: 100,
        unit: '%',
        description: 'Volume of the notes played while this key is held (100 unless set)',
        ui: { control: 'slider' },
        canReference: [AttributeType.VARIABLE_REF],
        modulationUnit: 'percentage'
      },
      // A tap that changes the document (Nick, Dec 22): the variable's
      // line is rewritten, so the text always shows what's playing
      cycles: {
        type: AttributeType.VARIABLE_REF,
        description: 'Each tap moves the variable to its next choice, wrapping round (variable pattern = up [up, updown, down])',
        canReference: [AttributeType.VARIABLE_REF],
        needsChoices: true,
      },
      sets: {
        type: AttributeType.VARIABLE_REF,
        description: 'A tap sets the variable to this value, and it stays (sets pattern updown)',
        canReference: [AttributeType.VARIABLE_REF],
        withValue: true,
      },
      // Pads, keys and knobs that can do anything (Nick, CL-62, Dec 23)
      latch: {
        type: AttributeType.ENUM,
        values: ['on', 'off'],
        default: undefined, // unset: off, held while pressed
        flag: true,
        description: 'on: press once and it stays held, press again to let go (instead of holding it down)',
        ui: { control: 'select' }
      },
      scene: {
        type: AttributeType.ENUM,
        tapAction: true, // the panel shows what it does, written in the text
        example: 'verse',
        exampleNeeds: ['scene verse\n  pattern down', ''],
        values: [],
        default: undefined,
        allowCustom: true,
        validate: nameRule('a scene\'s name, like verse'),
        description: 'A tap recalls the scene: every value it sets is written into the document (scene verse)',
      },
      turns: {
        type: AttributeType.ENUM,
        tapAction: true, // the panel shows what it does, written in the text
        example: 'echo on',
        exampleNeeds: ['delay echo', '', 'master\n  effect echo', ''],
        values: [],
        default: undefined,
        allowCustom: true,
        validate: (value) => (/^[a-zA-Z_][\w]*\s+(on|off)$/.test(value) ? null : 'a filter or effect and on or off, like "echo on"'),
        description: 'turns echo on: the effect is bypassed until this is held (or latched); turns echo off: it is bypassed while held',
      },
      starts: {
        type: AttributeType.ENUM,
        tapAction: true, // the panel shows what it does, written in the text
        example: 'bass',
        exampleNeeds: ['loop groove\n  track bass\n    note c2', ''],
        values: [],
        default: undefined,
        allowCustom: true,
        validate: (value) => (/^[a-zA-Z_][\w-]*(?:\s+only)?$/.test(value) ? null : 'a track of the loop, like bass, or "bass only" to stop the others'),
        description: 'A tap starts that track of the loop, starting the loop if it is stopped, and a second tap stops it (tracks a pad starts wait for their pad); starts bass only stops the other tracks',
      },
      stops: {
        type: AttributeType.ENUM,
        tapAction: true, // the panel shows what it does, written in the text
        values: ['on'],
        default: undefined,
        allowCustom: true,
        flag: true,
        validate: (value) => (/^[a-zA-Z_][\w-]*(?:\s+[a-zA-Z_][\w-]*)*$/.test(value) ? null : 'tracks of the loop, like bass or bass keys, or nothing to stop the loop'),
        description: 'A tap stops those tracks of the loop (stops bass keys); written on its own, it stops the loop',
      },
      goes: {
        type: AttributeType.ENUM,
        tapAction: true, // the panel shows what it does, written in the text
        example: 'to chorus',
        exampleNeeds: ['loop groove\n  track bass\n    note c2', '', 'song\n  1 bar chorus: bass', ''],
        values: [],
        default: undefined,
        allowCustom: true,
        validate: (value) => (/^to\s+[\w-]+$/.test(value) ? null : 'to and a song row, by its name or number, like "to chorus" or "to 3"'),
        description: 'goes to chorus: a tap jumps the song to that row (its name before the colon, or its number) on the next bar',
      },
      octave: {
        type: AttributeType.INTEGER,
        min: -3,
        max: 3,
        step: 1,
        default: undefined, // unset: no shift
        unset: 0,
        unit: 'octaves',
        description: 'Octaves the notes you play move while this is held',
        ui: { control: 'slider' },
        modulationUnit: 'steps',
        modulationTiming: 'note',
      },
      voicing: {
        type: AttributeType.ENUM,
        values: ['close', 'open', 'drop2', 'spread'],
        default: undefined,
        description: 'How chord tones are spaced while this is held (overrides master)',
        ui: { control: 'select' }
      },
      register: {
        type: AttributeType.ENUM,
        values: ['none', 'c3', 'c4', 'c5'],
        default: undefined,
        description: 'Note the chord is centred on while this is held (overrides master)',
        ui: { control: 'select' },
        allowCustom: true,
        validate: registerRule
      },
      adds: {
        type: AttributeType.ENUM,
        values: ADDED_TONES,
        default: undefined,
        allowCustom: true,
        validate: addsRule,
        description: 'Changes the chord already held: adds 7, adds 9, adds sus4 (several: adds 7 9)',
        ui: { control: 'select' }
      }
    }
  }
};

// A controller pad (numbered from 1: MIDI channel 10, notes 36-51, unless its
// drawing in src/controllers/ says otherwise) acts like a held key:
// hold it to pick a chord, play mode or pitch shift for the notes you play
// A named instrument owns its oscillators and can override single stages
// of the master envelope. Output level and tempo stay on master. A loop
// track chooses one with "instrument <name>".
TRIGGER_SCHEMAS.instrument = {
  description: 'Define a sound for one or more tracks',
  requiresName: true,
  canHaveAttributes: true,
  canContainComponents: true,
  canOverrideVariables: true,
  attributes: {
    ...Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map(name => {
      const attr = TRIGGER_SCHEMAS.master.attributes[name];
      return [name, { ...attr, description: attr.description.replace('Master', 'Instrument') }];
    })),
    // Where its notes go (CL-63): src/dsl/output.js
    output: {
      type: AttributeType.ENUM,
      values: ['synth', 'midi', 'synth midi'],
      allowCustom: true,
      validate: outputRule,
      default: undefined, // unset: the synth
      description: 'Where its notes go: synth, midi (every MIDI output) or both (synth midi); after midi a device and channel, like "midi fm channel 2"',
      ui: { control: 'select' },
    },
  },
};

TRIGGER_SCHEMAS.pad = {
  ...TRIGGER_SCHEMAS.key,
  description: 'A MIDI controller pad, numbered from 1: held, it works like a key section',
  validateName: integerIn(1, 64),
  attributes: Object.fromEntries(Object.entries(TRIGGER_SCHEMAS.key.attributes)
    .map(([name, attr]) => [name, { ...attr }])),
};
TRIGGER_SCHEMAS.pad.attributes.chord.description = 'Chord for the notes played while this pad is held (minor); or a step of the key (IV), which plays that chord by itself';
TRIGGER_SCHEMAS.pad.attributes.from = FROM_ATTRIBUTE;

// A controller button that sends a CC (127 pressed, 0 let go) can be a
// chord key too: `cc 20` with `chord minor`
for (const name of ['chord', 'mode', 'arp', 'strum', 'cycles', 'sets', 'latch', 'scene', 'turns', 'starts', 'stops', 'goes',
  'octave', 'voicing', 'register', 'adds']) {
  TRIGGER_SCHEMAS.cc.attributes[name] = { ...TRIGGER_SCHEMAS.key.attributes[name] };
}
TRIGGER_SCHEMAS.cc.attributes.chord.description = 'Chord for the notes played while this button is held (it sends the CC at 64 or more); or a step of the key (IV), which plays that chord by itself';
TRIGGER_SCHEMAS.cc.attributes.mode.description = 'Play mode while this button is held';
TRIGGER_SCHEMAS.cc.description = 'MIDI CC: a knob drives a variable (controls), or a button acts like a pad (chord, mode, scene, starts...)';

// Controls that travel (CL-69): `knob 1`, `slider 2` and `wheel` name a part
// of any controller, not one maker's cc number. Each controller's drawing
// says which cc is which (src/midi-knobs.js); one nobody has drawn learns
// them once. They take what a cc section takes.
const portableSection = (description, name) => ({
  ...TRIGGER_SCHEMAS.cc,
  description,
  ...(name ? { validateName: integerIn(1, 64) } : { requiresName: false, allowsName: false, validateName: undefined }),
  attributes: Object.fromEntries(Object.entries(TRIGGER_SCHEMAS.cc.attributes).map(([k, a]) => [k, { ...a }])),
});
TRIGGER_SCHEMAS.knob = portableSection('A controller\'s knob by its place, numbered from 1 on any controller: it drives a variable (controls)', true);
TRIGGER_SCHEMAS.slider = portableSection('A controller\'s slider (fader) by its place, numbered from 1 on any controller: it drives a variable (controls)', true);
TRIGGER_SCHEMAS.wheel = portableSection('The mod wheel or strip of any controller (cc 1): it drives a variable (controls)', false);

// Every modulator can glide to each new value instead of jumping (`slew`)
for (const schema of Object.values(COMPONENT_SCHEMAS)) {
  if (schema.role !== ComponentRole.MODULATOR) continue;
  schema.attributes.slew = {
    type: AttributeType.TIME_MS,
    min: 0,
    max: 2000,
    openAbove: true,
    step: 10,
    default: undefined,
    unset: 0,
    description: 'Time it takes to reach each new value, smoothing steps and sharp edges (0 unless set)',
    ui: { control: 'slider', label: 'slew time', hideUnset: true },
    canReference: [AttributeType.VARIABLE_REF],
    modulationUnit: 'percentage',
    modulationTiming: 'note',
  };
}

/**
 * ============================================================================
 * ROUTING (CL-60, Nick Dec 23): send, into, mix, feedback
 * ============================================================================
 *
 * Unwritten, the path is today's: notes -> master's compressor -> filters ->
 * effects -> limiter. Three small words change it where written:
 *  - `send echo 30`: a share of an oscillator, instrument, track or mix also
 *    goes to an effect (or a mix) by name, whose output joins master's chain
 *  - `into drums`: instead of straight to master, into the mix of that name
 *  - `feedback 30` under a mix: its output back into its own input, or
 *    `feedback pre 30` into a mix upstream of it; kept from running away
 * The mixes, sends and feedback are built in src/engine/routing.js.
 */
const PROCESSOR_TYPES = Object.keys(COMPONENT_SCHEMAS)
  .filter(type => COMPONENT_SCHEMAS[type].role === ComponentRole.PROCESSOR);

const INTO_ATTRIBUTE = {
  type: AttributeType.COMPONENT_REF,
  acceptsComponents: ['mix'],
  default: undefined,
  notASlot: true, // not one of the places a mix is named "to sound": it is a destination
  description: 'Where this goes instead of straight to master: a mix by name (into drums)',
};

const SEND_ATTRIBUTE = {
  type: AttributeType.COMPONENT_REF,
  acceptsComponents: [...PROCESSOR_TYPES, 'mix'],
  list: true,
  withAmount: true, // each name takes a share: send echo 30
  routing: true,    // the panel shows it as written
  notASlot: true,
  default: undefined,
  example: 'room 30',
  exampleNeeds: ['reverb room\n  mix 100', ''],
  description: 'A share of this, in percent, that also goes to an effect or a mix by name (send echo 30): one line each, or several pairs on one line. Set the effect\'s own mix to 100 to hear only its return',
};

const FEEDBACK_ATTRIBUTE = {
  type: AttributeType.PERCENTAGE,
  min: 0,
  max: 95,
  step: 1,
  default: undefined,
  withTarget: true, // feedback 30, or feedback pre 30
  routing: true,
  example: '30',
  noModulation: 'it is read as written; give it a variable to move it with a knob',
  canReference: [AttributeType.VARIABLE_REF],
  description: 'Its output back into its own input (feedback 30), or into a mix upstream of it (feedback pre 30), in percent; at most 95, and softly limited so it can never run away',
};

COMPONENT_SCHEMAS.mix.attributes.compressor = {
  ...TRIGGER_SCHEMAS.master.attributes.compressor,
  description: 'A compressor on everything in the mix',
};
COMPONENT_SCHEMAS.mix.attributes.filter = {
  ...TRIGGER_SCHEMAS.master.attributes.filter,
  description: 'Filters on everything in the mix, in the order they are heard (filter warm thin)',
};
COMPONENT_SCHEMAS.mix.attributes.effect = {
  ...TRIGGER_SCHEMAS.master.attributes.effect,
  description: 'Effects on everything in the mix, in the order they are heard (effect grit room)',
};
COMPONENT_SCHEMAS.mix.attributes.into = { ...INTO_ATTRIBUTE, description: 'Another mix this one goes into, instead of straight to master' };
COMPONENT_SCHEMAS.mix.attributes.send = { ...SEND_ATTRIBUTE };
COMPONENT_SCHEMAS.mix.attributes.feedback = { ...FEEDBACK_ATTRIBUTE };

for (const type of ['oscillator', 'sample']) {
  COMPONENT_SCHEMAS[type].attributes.into = { ...INTO_ATTRIBUTE };
  COMPONENT_SCHEMAS[type].attributes.send = { ...SEND_ATTRIBUTE };
}

// A named instrument is playable from anywhere (CL-60): the keyboard (master
// `instrument lead`), a held key or pad, a note section, a range of keys
// (`range c1 b2`), a MIDI channel (`channel 2`) or a track. The loose
// oscillators are the unnamed instrument, played when nothing names one.
const INSTRUMENT_CHOICE = {
  type: AttributeType.ENUM,
  values: [], // the document's instruments (the panel lists them)
  default: undefined,
  allowCustom: true,
  validate: identifierRule,
  ui: { control: 'select', options: 'instruments' },
  example: 'felt',
  exampleNeeds: ['instrument felt\n  oscillator soft\n    wave triangle', ''],
};
TRIGGER_SCHEMAS.master.attributes.instrument = {
  ...INSTRUMENT_CHOICE,
  description: 'The instrument the keyboard plays, and every track that names none; unset, the oscillators at the left margin',
};
for (const type of ['key', 'pad', 'note']) {
  TRIGGER_SCHEMAS[type].attributes.instrument = {
    ...INSTRUMENT_CHOICE,
    description: type === 'note'
      ? 'The instrument this note plays'
      : `The instrument the notes play while this ${type} is held`,
  };
}
const NOTE_RANGE = /^(c|c#|d|d#|e|f|f#|g|g#|a|a#|b)(-1|[0-9])$/;
TRIGGER_SCHEMAS.instrument.attributes.range = {
  type: AttributeType.ENUM,
  values: [],
  default: undefined,
  allowCustom: true,
  validate: (value) => {
    const notes = value.split(/\s+/);
    return notes.length === 2 && notes.every(n => NOTE_RANGE.test(n)) ? null : 'the lowest and highest note it plays, like c1 b2';
  },
  example: 'c1 b2',
  description: 'The keys that play this instrument, lowest and highest (range c1 b2), on the keyboard or a MIDI controller',
};
TRIGGER_SCHEMAS.instrument.attributes.channel = {
  type: AttributeType.INTEGER,
  min: 1,
  max: 16,
  step: 1,
  default: undefined,
  description: 'The MIDI channel that plays this instrument (1 to 16)',
  ui: { control: 'slider' },
  noModulation: 'it says which MIDI channel plays the instrument',
};
TRIGGER_SCHEMAS.instrument.attributes.into = { ...INTO_ATTRIBUTE, description: 'Where every oscillator of this instrument goes instead of straight to master: a mix by name' };
TRIGGER_SCHEMAS.instrument.attributes.send = { ...SEND_ATTRIBUTE, description: 'A share of the whole instrument, in percent, that also goes to an effect or a mix by name (send echo 30)' };
TRIGGER_SCHEMAS.instrument.description = 'A sound of its own: played by a track, the keyboard (master instrument), a held key or pad, a note, a range of keys or a MIDI channel';

// arp and strum each take the lines of play that they use. `off` keeps the
// settings for a key or pad that turns it on while held.
{
  const { strum, direction, rate, octaves, gate, sync } = TRIGGER_SCHEMAS.play.attributes;
  const off = (word) => ({
    type: AttributeType.ENUM,
    values: ['on', 'off'],
    default: undefined,
    flag: true, // written on its own: `off`
    description: `Written on its own, off: these settings wait for a key or pad with "${word}" under it`,
    ui: { control: 'select' },
  });
  Object.assign(TRIGGER_SCHEMAS.arp.attributes, {
    rate: { ...rate },
    direction: { ...direction, description: 'Order of the notes' },
    octaves: { ...octaves },
    gate: { ...gate },
    sync: { ...sync },
    off: off('arp'),
  });
  Object.assign(TRIGGER_SCHEMAS.strum.attributes, {
    time: { ...strum, description: 'Time between one note and the next' },
    direction: { ...direction, description: 'Order of the notes' },
    off: off('strum'),
  });
}

// Every section can set its colour (src/ui/section-colors.js): it marks the
// section's heading, panel card and keys. Unset, one is picked for it.
for (const schema of [...Object.values(COMPONENT_SCHEMAS), ...Object.values(TRIGGER_SCHEMAS)]) {
  schema.attributes = schema.attributes || {};
  schema.attributes.color = {
    type: AttributeType.ENUM,
    values: SECTION_COLORS,
    default: undefined, // no template line; New commands add the next free colour
    description: 'Colour of this section in the editor, panel and keyboard (a palette name or any CSS colour)',
    ui: { control: 'swatches' },
    allowCustom: true,
  };
}

/**
 * ============================================================================
 * MODULATION: one rule for every number
 * ============================================================================
 *
 * Every attribute that is a number takes a `modulation` line, unless its
 * schema says why it can't (`noModulation`). What can modulate: an lfo,
 * envelope or noise by name, or one of the built-in sources below.
 *
 * How a modulation's depth reads (`modulationUnit`):
 *  - 'absolute'   depth in the attribute's own units (cents, points of a %)
 *  - 'cents'      the same, for pitch
 *  - 'percentage' depth is a % of the attribute's value
 *  - 'frequency'  the same, for a filter cutoff
 *  - 'steps'      depth 100 is one whole step (an octave)
 * When it is read (`modulationTiming`):
 *  - 'live'  an AudioParam: it moves while the note sounds
 *  - 'note'  read as each note (or arpeggio / bass step) starts
 *
 * Built-in sources have no depth of their own; they count as depth 100:
 *  - velocity  how hard the key was struck, 0 to 1
 *  - key       the note's position: octaves from middle C (c4 0, c5 1, c3 -1)
 *  - bend      the controller's pitch wheel or strip, -1 to 1
 *  - pressure  aftertouch, 0 to 1: channel pressure plus the key's own
 */
const MODULATOR_TYPES = ['lfo', 'envelope', 'noise', 'random', 'steps'];
const BUILT_IN_SOURCES = {
  velocity: 'how hard the key was struck, 0 to 1',
  key: 'which note it is: octaves from middle C (c4 is 0, c5 is 1)',
  bend: 'the pitch wheel or strip of a controller, -1 to 1',
  pressure: 'aftertouch: how hard a held key is pressed down, 0 to 1 (the channel\'s, plus the key\'s own)',
};
const MODULATION_SOURCES = [...MODULATOR_TYPES, ...Object.keys(BUILT_IN_SOURCES)];

/**
 * Outside sources, read straight from a controller: `cc74` (a knob or
 * slider's position, 0 to 1) and `pad3` (how hard pad 3 is pressed, 0 to
 * 1); and how a phone is tipped, `tilt` and `lean` (-1 to 1). Like the
 * built-in sources they count as depth 100. null for any other name. A
 * component given one of these names is the component, not the control.
 */
const EXTERNAL_SOURCES = {
  cc: { pattern: /^cc(\d{1,3})$/, max: 127, min: 0, says: 'a controller knob or slider (CC) by its number, 0 to 1: cc74' },
  pad: { pattern: /^pad(\d{1,2})$/, max: 64, min: 1, says: 'how hard a controller pad is pressed, 0 to 1: pad3' },
  knob: { pattern: /^knob(\d{1,2})$/, max: 64, min: 1, says: 'a controller\'s knob by its place, on any controller, 0 to 1: knob1' },
  slider: { pattern: /^slider(\d{1,2})$/, max: 64, min: 1, says: 'a controller\'s slider by its place, 0 to 1: slider1' },
  wheel: { pattern: /^wheel()$/, max: 0, min: 0, says: 'the mod wheel, 0 to 1: wheel' },
  // How a phone is held (src/tilt.js): -1 to 1, and 0 on a computer
  tilt: { pattern: /^tilt()$/, max: 0, min: 0, signed: true, says: 'a phone tipped side to side, -1 (left) to 1 (right), 0 held level or on a computer: tilt' },
  lean: { pattern: /^lean()$/, max: 0, min: 0, signed: true, says: 'a phone leaned toward you (-1) or away (1), 0 held level or on a computer: lean' },
};
function externalSource(name) {
  for (const [kind, { pattern, min, max }] of Object.entries(EXTERNAL_SOURCES)) {
    const m = pattern.exec(String(name));
    if (!m) continue;
    if (m[1] === '') return { kind, number: null };
    const number = parseInt(m[1], 10);
    return number >= min && number <= max ? { kind, number } : null;
  }
  return null;
}
/** The sources a phone's motion gives */
const MOTION_SOURCES = Object.keys(EXTERNAL_SOURCES).filter(k => EXTERNAL_SOURCES[k].signed);
/** A control's value inside its range: 0 to 1, or -1 to 1 for a signed one; 0 for no number */
function controlRange(name, value) {
  const low = EXTERNAL_SOURCES[externalSource(name)?.kind]?.signed ? -1 : 0;
  return Math.max(low, Math.min(1, Number(value) || 0));
}
const NUMERIC_TYPES = new Set([
  AttributeType.NUMBER, AttributeType.INTEGER, AttributeType.PERCENTAGE,
  AttributeType.TIME_MS, AttributeType.TIME_SEC, AttributeType.FREQUENCY,
]);

for (const schema of [...Object.values(COMPONENT_SCHEMAS), ...Object.values(TRIGGER_SCHEMAS)]) {
  for (const attr of Object.values(schema.attributes || {})) {
    if (!NUMERIC_TYPES.has(attr.type) || attr.noModulation) continue;
    attr.acceptsModulation = MODULATION_SOURCES;
    attr.modulationUnit = attr.modulationUnit || 'absolute';
    attr.modulationTiming = attr.modulationTiming || 'live';
  }
}

/**
 * Oscillators driving oscillators: an oscillator's pitch (or detune) takes
 * another oscillator by name, at audio rate, which is FM; its volume takes
 * one as ring modulation (src/engine/synth-patch.js, dsp/src/synth/audio.rs).
 * A sample counts as an oscillator here. Only these three numbers take them.
 */
const OSCILLATOR_SOURCES = ['oscillator', 'sample'];
for (const name of ['pitch', 'detune', 'volume']) {
  const attr = COMPONENT_SCHEMAS.oscillator.attributes[name];
  attr.acceptsModulation = [...MODULATION_SOURCES, ...OSCILLATOR_SOURCES];
  attr.modulationNote = name === 'volume'
    ? 'an oscillator here is ring modulation (amount 1, the default, multiplies the two; less keeps some of this one: AM)'
    : 'an oscillator here is FM (the amount is the index: 1 mellow, 5 bright; itself is feedback)';
}

/**
 * A variable takes a modulation line too: it acts as if it were written
 * under every attribute that uses the variable (each in its own unit)
 */
const VARIABLE_MODULATION = {
  acceptsModulation: MODULATION_SOURCES,
  modulationUnit: 'each use',
  modulationTiming: 'each use',
};

/** One line on how an attribute takes modulation, for help and the reference */
function modulationHelp(attr) {
  if (!attr) return '';
  if (attr.noModulation) return `can't be modulated: ${attr.noModulation}`;
  if (!attr.acceptsModulation) return '';
  const unitWord = attr.unit && attr.unit !== '%' ? attr.unit : (attr.type === AttributeType.TIME_MS ? 'ms' : 'points');
  const depth = {
    absolute: `depth in ${unitWord}`,
    cents: 'depth in cents',
    percentage: 'depth is a % of the value',
    frequency: 'depth is a % of the frequency',
    steps: 'depth 100 is one whole step',
  }[attr.modulationUnit] || '';
  const timing = attr.modulationTiming === 'note' ? 'read as each note starts' : 'moves while the note sounds';
  return [attr.modulationNote, depth, timing].filter(Boolean).join('; ');
}

/**
 * The range a number may be written in. min and max are where the panel's
 * slider runs; hardMin and hardMax (when set) let the text go much further,
 * and openAbove leaves the top open.
 */
function textRange(attr) {
  const min = typeof attr?.hardMin === 'number' ? attr.hardMin
    : typeof attr?.min === 'number' ? attr.min : -Infinity;
  const max = attr?.openAbove ? Infinity
    : typeof attr?.hardMax === 'number' ? attr.hardMax
      : typeof attr?.max === 'number' ? attr.max : Infinity;
  return { min, max };
}

/**
 * Words the language has replaced. Documents that use them still read and
 * sound the same, but nothing offers them any more: made non-enumerable,
 * they are found by name and left out of every list drawn from the schemas
 * (the palette, the tray, the cheatsheet, the reference).
 */
const OLD_SECTIONS = ['play'];
const retire = (object, name) => {
  if (object && Object.hasOwn(object, name)) Object.defineProperty(object, name, { enumerable: false });
};
for (const type of OLD_SECTIONS) retire(TRIGGER_SCHEMAS, type);
for (const type of ['oscillator', 'sample']) retire(COMPONENT_SCHEMAS[type].attributes, 'play');
for (const type of ['key', 'pad', 'cc', 'knob', 'slider', 'wheel']) retire(TRIGGER_SCHEMAS[type].attributes, 'mode');

/**
 * Helper functions for schema access
 */
const SchemaUtils = {
  /**
   * Get component schema by type name
   */
  getComponentSchema(typeName) {
    return Object.hasOwn(COMPONENT_SCHEMAS, typeName) ? COMPONENT_SCHEMAS[typeName] : null;
  },

  /**
   * Get trigger schema by type name
   */
  getTriggerSchema(typeName) {
    return Object.hasOwn(TRIGGER_SCHEMAS, typeName) ? TRIGGER_SCHEMAS[typeName] : null;
  },

  /**
   * Get attribute schema for a component type
   */
  getAttributeSchema(componentType, attributeName) {
    const schema = this.getComponentSchema(componentType);
    return schema && Object.hasOwn(schema.attributes, attributeName) ? schema.attributes[attributeName] : null;
  },

  /**
   * Get attribute schema for a trigger type
   */
  getTriggerAttributeSchema(triggerType, attributeName) {
    const schema = this.getTriggerSchema(triggerType);
    return schema?.attributes && Object.hasOwn(schema.attributes, attributeName) ? schema.attributes[attributeName] : null;
  },

  /**
   * Check if a component type exists
   */
  isValidComponentType(typeName) {
    return COMPONENT_SCHEMAS.hasOwnProperty(typeName);
  },

  /**
   * Check if a trigger type exists
   */
  isValidTriggerType(typeName) {
    return TRIGGER_SCHEMAS.hasOwnProperty(typeName);
  },

  /**
   * Get all component type names
   */
  getAllComponentTypes() {
    return Object.keys(COMPONENT_SCHEMAS);
  },

  /**
   * Get all trigger type names
   */
  getAllTriggerTypes() {
    return [...Object.keys(TRIGGER_SCHEMAS), ...OLD_SECTIONS];
  },

  /**
   * Check if an attribute can accept a component reference
   */
  canAttributeAcceptComponent(componentType, attributeName, modulatorType) {
    const attrSchema = this.getAttributeSchema(componentType, attributeName);
    if (!attrSchema) return false;

    if (attrSchema.type === AttributeType.COMPONENT_REF) {
      return attrSchema.acceptsComponents?.includes(modulatorType) || false;
    }

    if (attrSchema.acceptsModulation) {
      return attrSchema.acceptsModulation.includes(modulatorType);
    }

    return false;
  },

  /**
   * Check if an attribute can reference a variable
   */
  canAttributeReferenceVariable(componentType, attributeName) {
    const attrSchema = this.getAttributeSchema(componentType, attributeName);
    if (!attrSchema) return false;
    return attrSchema.canReference?.includes(AttributeType.VARIABLE_REF) || false;
  }
};

/**
 * Initialize chord values from chords.js
 * Call this after chords.js is loaded
 */
function initializeChordValues() {
  if (typeof CHORD_DEFINITIONS === 'undefined') {
    console.error('Cannot initialize chord values: CHORD_DEFINITIONS not loaded');
    return;
  }

  const chordNames = ['none', ...CHORD_DEFINITIONS.map(c => c.name)];
  TRIGGER_SCHEMAS.master.attributes.chord.values = chordNames;
  TRIGGER_SCHEMAS.note.attributes.chord.values = chordNames;
  TRIGGER_SCHEMAS.key.attributes.chord.values = chordNames;
  TRIGGER_SCHEMAS.pad.attributes.chord.values = chordNames;
  TRIGGER_SCHEMAS.cc.attributes.chord.values = chordNames;
  for (const t of ['knob', 'slider', 'wheel']) TRIGGER_SCHEMAS[t].attributes.chord.values = chordNames;

}

export {
  AttributeType, ComponentRole, COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, SchemaUtils, initializeChordValues,
  SECTION_COLORS, IDENTIFIER, identifierRule,
  MODULATOR_TYPES, BUILT_IN_SOURCES, MODULATION_SOURCES, OSCILLATOR_SOURCES, VARIABLE_MODULATION, modulationHelp, textRange,
  EXTERNAL_SOURCES, externalSource, MOTION_SOURCES, controlRange, stepValuesOf,
  ADDED_TONES,
};
