/**
 * CodeMirror language support for the HOT MIX DSL.
 *
 * The grammar is strictly line-shaped (indentation defines scope), so a
 * StreamLanguage is enough: the first word of a line decides its role,
 * everything after is values/references. Keyword sets derive from the
 * schemas, so new component/trigger types highlight without grammar work.
 */
import { StreamLanguage, HighlightStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { SchemaUtils } from '../dsl/schemas.js';

const ENUM_VALUES = new Set(['sine', 'square', 'sawtooth', 'triangle', 'pulse', 'harmonics', 'shape']);
const components = SchemaUtils.getAllComponentTypes();
const sections = ['name', 'list', 'loop', 'pattern', 'scene', 'variable', 'device', ...SchemaUtils.getAllTriggerTypes(), ...components];
const indentWords = ['track', 'phrase', 'step', 'volume', 'chord', ...sections];

function matchWord(stream, word) {
  return stream.match(new RegExp(`^${word}(?=\\s|$)`));
}

export const hotmixLanguage = StreamLanguage.define({
  startState: () => ({
    role: null, inLoop: false, loopIndent: 0, inTrack: false, trackBody: 0,
    inPhrase: false, phraseBody: 0,
    inSong: false, inInstrument: false, headerIndent: null, header: false,
  }),
  // `#` comments: lets Mod-/ (toggleComment) comment a line in and out
  languageData: {
    commentTokens: { line: '#' },
    indentOnInput: new RegExp('^ +(?:(?:' + indentWords.join('|') + ') |rest|song|master|arp|strum|play|bass)$'),
  },
  indent(state, text, context) {
    if (/^(loop|song)(?:\s|$)/.test(text)) return 0;
    if (state.inSong) {
      if (context.simulatedBreak !== null) return state.role === 'decl' ? context.unit : null;
      if (/^\d/.test(text)) return context.unit;
      // A song row always starts with a duration, so a section name
      // typed at the start of the next line can return to the margin.
      if (sections.includes(text.split(/\s+/, 1)[0])) return 0;
    }
    if (state.inInstrument) {
      if (context.simulatedBreak !== null) return state.headerIndent == null ? null : state.headerIndent + context.unit;
      if (/^instrument(?:\s|$)/.test(text)) return 0;
      if (context.lineIndent(context.pos) && components.includes(text.split(/\s+/, 1)[0])) return context.unit;
    }
    // Enter after a section's header (oscillator lead, master, key f…)
    // starts its first line, indented
    if (context.simulatedBreak !== null && state.header) return context.unit;
    if (!state.inLoop) return null;
    // Enter opens a loop, track or phrase. Each declaration returns to
    // its own level, even after a deeply nested chord change.
    const outer = state.loopIndent || context.unit;
    const track = state.inTrack ? state.trackBody || outer + context.unit : outer;
    const level = state.inPhrase ? state.phraseBody || track + context.unit : track;
    if (context.simulatedBreak !== null) return state.role === 'decl' ? level : null;
    if (/^track(?:\s|$)/.test(text)) return outer;
    if (/^chord(?:\s|$)/.test(text)) return level + context.unit;
    if (/^(step|volume|instrument|phrase)(?:\s|$)/.test(text) && context.lineIndent(context.pos)) return track;
    if (/^(note|rest)(?:\s|$)/.test(text) && context.lineIndent(context.pos)) return level;
    return null;
  },
  token(stream, state) {
    if (stream.sol()) {
      state.role = null;
      state.headerIndent = null;
      state.header = false;
    }
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*/)) return 'comment';
    // The instrument's name, after `name` (src/doc-name.js)
    if (state.role === 'name') {
      stream.match(/^[^#]*[^#\s]/) || stream.skipToEnd();
      return 'string';
    }
    if (state.role === null && stream.indentation() === 0 && matchWord(stream, 'name')) {
      state.role = 'name';
      return 'keyword';
    }

    // Lists and repeating lines (src/dsl/repeats.js), anywhere in the text
    if (state.role === null && ((stream.indentation() === 0 && matchWord(stream, 'list')) || matchWord(stream, 'for')
        || stream.match(/^repeat(?=\s+(?!(?:on|off)\s*$)\S)/))) {
      if (stream.indentation() === 0) {
        state.inInstrument = state.inLoop = state.inSong = state.inTrack = state.inPhrase = false;
        state.header = stream.current() !== 'list';
      }
      state.role = 'repeat';
      return 'keyword';
    }
    if (state.role === 'repeat') {
      if (stream.match(/^(?:each|in|numbered|as|from|by|times?)(?=\s|$)/)) return 'propertyName';
      if (stream.match(/^-?\d+\.?\d*(?=\s|$)/)) return 'number';
      if (stream.match(/^[=,]/)) return 'operator';
      stream.match(/^[^\s=,]+/) || stream.next();
      return 'variableName';
    }

    if (state.role === null) {
      if (stream.indentation() === 0) {
        state.inInstrument = false;
        state.inLoop = !!matchWord(stream, 'loop');
        state.inSong = !state.inLoop && !!matchWord(stream, 'song');
        state.loopIndent = 0;
        state.inTrack = false;
        state.inPhrase = false;
        if (state.inLoop || state.inSong) {
          state.role = 'decl';
          return 'keyword';
        }
      } else if (state.inSong && stream.match(/^\d+/)) {
        state.role = 'duration';
        return 'number';
      } else if (state.inLoop) {
        state.loopIndent ||= stream.indentation();
        if (matchWord(stream, 'track')) {
          state.inTrack = true;
          state.trackBody = 0;
          state.inPhrase = false;
          state.role = 'decl';
          return 'keyword';
        }
        if (state.inTrack) state.trackBody ||= stream.indentation();
        if (state.inTrack && matchWord(stream, 'phrase')) {
          state.inPhrase = true;
          state.phraseBody = 0;
          state.role = 'decl';
          return 'keyword';
        }
        if (state.inPhrase && stream.indentation() > state.trackBody) state.phraseBody ||= stream.indentation();
        if (matchWord(stream, 'instrument')) {
          state.role = 'reference';
          return 'propertyName';
        }
        state.role = 'event';
        if (stream.match(/^[a-zA-Z_]\w*(?:-[a-zA-Z_]\w*)*/)) return 'propertyName';
      }
      // A pattern or a scene opens at the margin; a pattern's steps start
      // with their number
      if (stream.indentation() === 0 && (matchWord(stream, 'pattern') || matchWord(stream, 'scene'))) {
        state.header = true;
        state.role = 'decl';
        return 'keyword';
      }
      // Modules (src/dsl/modules.js): `module tape-echo` and `use ...` at
      // the margin; `setting`, `input` and `locked` inside a section
      if (stream.indentation() === 0 && matchWord(stream, 'module')) {
        state.header = true;
        state.role = 'decl';
        return 'keyword';
      }
      if (stream.indentation() === 0 && matchWord(stream, 'use')) {
        state.role = 'name';
        return 'keyword';
      }
      if (stream.indentation() > 0 && (matchWord(stream, 'setting') || matchWord(stream, 'locked') || matchWord(stream, 'input'))) {
        state.role = 'decl';
        return 'keyword';
      }
      if (stream.indentation() > 0 && stream.match(/^\d+(?=\s)/)) {
        state.role = 'event';
        return 'number';
      }
      // `spread c2 3 times over 8 steps` in a pattern: a note, as in a step
      if (stream.indentation() > 0 && matchWord(stream, 'spread')) {
        state.role = 'event';
        return 'propertyName';
      }
      // `follow drift in pitch by 1 octave`: the lfo it names is a link
      if (stream.indentation() > 0 && matchWord(stream, 'follow')) {
        state.role = 'follow';
        return 'propertyName';
      }
      // First word on the line decides its role
      // A device line names a MIDI device (device pads = launchpad)
      if (matchWord(stream, 'variable') || (stream.indentation() === 0 && matchWord(stream, 'device'))) {
        state.role = 'decl';
        return 'keyword';
      }
      // Sections start at the left edge; an indented trigger word (an
      // oscillator's `play sparkle`) is an attribute
      for (const w of stream.indentation() === 0 ? SchemaUtils.getAllTriggerTypes() : []) {
        if (matchWord(stream, w)) {
          if (w === 'instrument') {
            state.inInstrument = true;
            state.headerIndent = 0;
          }
          state.header = true;
          state.role = 'decl';
          return 'keyword';
        }
      }
      for (const w of components) {
        // `mix 30` under a delay is its wet/dry; `mix drums` declares a mix
        // only at the margin or directly inside an instrument
        if (w === 'mix' && stream.indentation() > 0 && !(state.inInstrument && stream.indentation() <= 2)) continue;
        if (matchWord(stream, w)) {
          if (state.inInstrument) state.headerIndent = stream.indentation();
          state.header = stream.indentation() === 0;
          state.role = 'decl';
          return 'keyword';
        }
      }
      // `modulation` is a setting of the attribute above it, not a section,
      // so it falls through and is styled like any attribute word; the
      // modulators it names are links (the ruled look prints them magenta)
      if (matchWord(stream, 'modulation')) {
        state.role = 'modref';
        return 'propertyName';
      }
      state.role = 'value';
      if (stream.match(/^[a-zA-Z_]\w*(?:-[a-zA-Z_]\w*)*/)) return 'propertyName';
    }

    if (state.role === 'duration' && stream.match(/^(?:bars?|beats?)(?=\s|$)/)) {
      state.role = 'reference';
      return 'propertyName';
    }
    if (state.inSong && state.role === 'reference') {
      if (stream.match(/^[a-zA-Z_][\w-]*:/)) return 'keyword';
      if (stream.eat('.')) return 'operator';
    }
    if ((state.role === 'reference' || ((state.inLoop || state.inInstrument) && state.role === 'decl')) &&
        stream.match(/^[a-zA-Z_][\w-]*/)) return 'variableName';
    // Consume accidentals as part of the pitch before '#' starts a comment.
    if ((state.role === 'event' || state.role === 'decl') &&
        stream.match(/^[a-g][#b]?-?\d(?=\s|$)/i)) return 'variableName';
    if (state.role === 'event' && stream.match(/^(?:chord|for)(?=\s|$)/)) return 'propertyName';
    // (2x and 4th are one word each)
    if (stream.match(/^\d+\.?\d*(?:x|st|nd|rd|th)(?=\s|$)/)) return 'number';
    if (stream.match(/^-?\d+\.?\d*/)) return 'number';
    if (stream.match(/^[+\-*/()=\[\],]/)) return 'operator';
    if (stream.match(/^[a-zA-Z_]\w*(?:-[a-zA-Z_]\w*)*/)) {
      if (state.role === 'modref') return 'link';
      if (state.role === 'follow') {
        state.role = 'value';
        return 'link';
      }
      if (state.role === 'decl') return 'variableName';
      if (state.role === 'event') return 'string';
      return ENUM_VALUES.has(stream.current()) ? 'string' : 'variableName';
    }
    stream.next();
    return null;
  },
});

// Colors come from the design tokens in style.css (CSS variables resolve
// live inside CodeMirror's generated rules, so theme changes apply
// without re-configuring the editor)
export const hotmixHighlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--syntax-keyword)' },
  { tag: t.propertyName, color: 'var(--syntax-attr, var(--syntax-keyword))' },
  { tag: t.link, color: 'var(--syntax-link, var(--syntax-name))' },
  { tag: t.number, color: 'var(--syntax-number)' },
  { tag: t.string, color: 'var(--syntax-string)' },
  { tag: t.variableName, color: 'var(--syntax-name)' },
  { tag: t.comment, color: 'var(--syntax-comment)' },
  { tag: t.operator, color: 'var(--text)' },
]);
