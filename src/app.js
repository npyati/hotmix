/**
 * HOT MIX — application shell.
 *
 * Wires the CodeMirror editor (src/editor/), the DSL pipeline (src/dsl/),
 * the audio engine (src/engine/), and the generated instrument panel
 * (src/ui/) together. The document text is the single source of truth:
 * edits parse into the instance store, which drives both the panel and
 * the audio engine; panel edits write back into the text.
 */
import { Transaction } from '@codemirror/state';
import { SEED_DOCUMENT } from './seed-document.js';
import { SchemaUtils, initializeChordValues } from './dsl/schemas.js';
import { InstanceStore, instanceStore } from './dsl/instance-store.js';
import { parser, initializeParser } from './dsl/parser.js';
import { uiGenerator, initializeUIGenerator } from './ui/panel.js';
import { initializeVisualizer } from './ui/visualizer.js';
import { audioEngine, initializeAudioEngine } from './engine/engine.js';
import { createSteadyNote, levelMeter } from './steady-note.js';
import { createChordLift } from './engine/chord-lift.js';
import { Transport } from './engine/transport.js';
import { loadNewEngine, chosenEngine, chooseEngine, registerEngine, engineInfo, ENGINES } from './engine/dsp/next.js';
import workletUrl from './engine/dsp/worklet.js?worker&url';
import { PRESETS } from './presets.js';
import { initMenus } from './ui/menus.js';
import { initLayout } from './ui/layout.js';
import { tapRelease } from './ui/tap.js';
import { stepOctave, shiftedNote, octaveLabel, OCTAVE_KEYS } from './ui/octave.js';
import { currentKey, isNumeral, numeralNote, snapToKey } from './dsl/scales.js';
import { createLibrary } from './instruments.js';
import { createModuleStore, pinnedUseLine } from './module-store.js';
import { readName, writeName, nameChange } from './doc-name.js';
import { encodeShare, decodeShare, sharePayload, shareFlags } from './share.js';
import { RELEASE, stampDocument, readStamp, runningRelease, placeFor, releaseAddress, storageKey } from './release.js';
import { createRewind, REWIND_KEY, rewindLabel, rewindDescription } from './rewind.js';
import { showNotice, hideNotice } from './ui/notice.js';
import { writeBackQuery, writeBackLine, writeBackChange, insertionPoint, formatWriteBackValue } from './ui/write-back.js';
import { createEditor, uiEditAnnotation, setEditorDark } from './editor/editor.js';
import { makeIncrementKeymap } from './editor/increment.js';
import { mergeUpdate } from './editor/doc-merge.js';
import { buildCommands, setupPalette, openPalette, askInPalette, chooseInPalette, setSectionColorSource } from './editor/palette.js';
import { setInstrumentStatus, flashStatus, holdStatus, clearHeldStatus, formatElapsed } from './ui/status.js';
import { recordingExtension, startTake, startPcmCapture, downloadBlob, recordingStem } from './recording.js';
import { FILE_EXTENSION, FILE_ACCEPT, fileNameFor, nameFromFileName, readInstrumentFile } from './instrument-file.js';
import { isSysexFile, readSysex, voiceToDocument } from './dx7.js';
import { formatDocumentCommand } from './editor/format.js';
import { hotmixDiagnostics } from './editor/diagnostics.js';
import { changeFontSize, changeLineHeight } from './editor/appearance.js';
import { toggleCheatsheet } from './ui/cheatsheet.js';
import { toggleHelp } from './ui/help.js';
import { initClaudePanel } from './ui/claude-panel.js';
import { readoutHTML, chordHTML, fitChordSize } from './ui/readout.js';
import { setupMediaSession } from './ui/media-session.js';
import { tempoOf } from './engine/resolve.js';
import { initTheme, themeIsDark, currentTheme, onThemeApplied, nightOn, setNight } from './ui/themes.js';
import { setClassicLook } from './ui/classic-look.js';
import { sectionColors } from './ui/section-colors.js';
import { sectionColorHighlight, refreshSectionColors } from './editor/section-colors.js';
import { autoNameHints } from './editor/auto-names.js';
import { initFilter, applyFilter } from './ui/filter.js';
import { initTray } from './ui/tray.js';
import { initWriteBar } from './ui/write-bar.js';
import { isAudioFile, importAudioFile, restoreSamples, missingSamples, usesSamples, sampleFiles, parseFileValue, sampleNameFor, sampleBlock } from './engine/samples.js';
import { insertBlockAt } from './editor/component-drop.js';
import { variableLinks, goToVariable, goToDefinitionCommand, flashLine } from './editor/variable-links.js';
import { panelQuery, panelLine } from './ui/panel-reveal.js';
import { playThroughSpeaker } from './audio-session.js';
import { createSequencer } from './ui/sequencer.js';
import { setupController, toggleController, refreshController, controllerMIDI, controllerDevices } from './ui/controller-view.js';
import { inputsOff, setInputOn, learnedPads, saveLearnedPads, learnedKnobs, saveLearnedKnobs } from './midi-inputs.js';
import { padFor } from './midi-pads.js';
import { sectionFor, devicesForPort, ccSends } from './midi-devices.js';
import { MidiOut, ClockOut, ClockIn } from './midi-out.js';
import { matchController, withLearned } from './controllers/index.js';
import { portableFor, portableScope, portableSource, portableName } from './midi-knobs.js';
import { ActiveSensing } from './midi-sensing.js';
import { initTiltStrip, phoneAnswer, tiltFromMIDI, tiltSources } from './tilt.js';
import { newStepLine } from './ui/step-row.js';
import { getPref, setPref, updatePref } from './prefs.js';
import { setupPreferences, togglePreferences, refreshPreferences } from './ui/preferences.js';
import { setupSamplesDialog, toggleSamplesDialog, openSamplesDialog, refreshSamplesDialog, sayInSamples } from './ui/samples-dialog.js';
import {
  filesInFolder, filesInZip, hearSound, isZipFile, keepPack, listPacks, removePack, renamePack, supplyFromPacks, useSound, PackError,
} from './engine/packs.js';
import { kitLines, kitNotes } from './kit.js';
import { ZIP_EXTENSION, instrumentAmong, openInstrument, zipInstrument } from './instrument-zip.js';
import { setupSearchDialog, toggleSearchDialog, useInsertion } from './ui/search-dialog.js';
import { setupSpread, toggleSpread } from './ui/spread.js';
import { takeSection, sectionsOf, sourceNameFromFile } from './remix.js';
import { lineChanges } from './editor/doc-merge.js';
import { registerServiceWorker } from './pwa.js';
import { startPerfLine } from './ui/perf-line.js';
import { setupTouchControls, refreshTouchControls } from './ui/touch-controls.js';
import { setupPlayMode, togglePlayMode, refreshPlayMode } from './ui/play-mode.js';
import { transportSteps } from './ui/transport-taps.js';

let palette = null; // the component palette, which follows the cursor (src/ui/tray.js)
let writeBar = null; // the phone's write bar, which follows it too (src/ui/write-bar.js)

// ============================================================================
// BOOTSTRAP
// ============================================================================

let audioContext;
let editorView = null;
let panelFilter = null; // the top bar's panel filter (src/ui/filter.js)
let sequencer = null;   // the loop sequencer under the panes (src/ui/sequencer.js)

let moduleStore = null;

// Search's "use": a line at the top, under the name
function insertUseLine(useLine) {
  const view = editorView;
  if (!view) return;
  const at = useInsertion(view.state.doc.toString(), useLine);
  if (!at) { flashStatus('already used here'); return; }
  const from = at.line <= view.state.doc.lines ? view.state.doc.line(at.line).from : view.state.doc.length;
  const insert = at.line <= view.state.doc.lines ? `${useLine}\n` : `\n${useLine}`;
  view.dispatch({ changes: { from, insert }, userEvent: 'input.module' });
  flashStatus(`${useLine}: now write its name under an oscillator or master`, 5000);
}

// Its "copy": the block, pasted at the end with its # from line
function insertModuleCopy(block) {
  const view = editorView;
  if (!view) return;
  const doc = view.state.doc;
  const sep = doc.length === 0 ? '' : doc.toString().endsWith('\n\n') ? '' : doc.toString().endsWith('\n') ? '\n' : '\n\n';
  view.dispatch({ changes: { from: doc.length, insert: `${sep}${block}\n` }, userEvent: 'input.module', scrollIntoView: true });
}

// Its "copy" of a saved instrument: the same text under a name of its own,
// not saved until you save it
function openCopy(name) {
  let copy = `${name} copy`;
  for (let n = 2; library.has(copy); n++) copy = `${name} copy ${n}`;
  switchTo(editorView, null, writeName(library.get(name), copy), { opened: `a copy of "${name}"` });
}

// "use nick/tape-echo" becomes "use nick/tape-echo 3f9a1c0b2e" once the
// newest version is known, so the instrument always sounds the same
function pinUse(ref, version) {
  const doc = editorView?.state.doc;
  if (!doc) return;
  const changes = [];
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const pinned = pinnedUseLine(line.text, ref, version);
    if (pinned) changes.push({ from: line.from, to: line.to, insert: pinned });
  }
  if (changes.length) editorView.dispatch({ changes });
}

function initializeNewArchitecture() {
  initializeChordValues();
  initializeParser();
  // `use` lines: modules from this browser's library or hotmix.studio
  // (src/module-store.js); a fetched one makes the document read again
  moduleStore = createModuleStore({
    library: { get: (name) => library.get(name) },
    onArrive: (use, { version, error }) => {
      if (!error && use.kind === 'community' && !use.version) pinUse(use.ref, version);
      syncUIFromText();
    },
  });
  parser.moduleSource = (use) => moduleStore.source(use);
  initializeUIGenerator();
  // Variable names in the panel link to their definitions in the editor
  uiGenerator.onVariableLink = (name) => editorView && goToVariable(editorView, name);
  const filterRoot = document.querySelector('.panel-filter');
  if (filterRoot) {
    panelFilter = initFilter({
      root: filterRoot,
      getContainer: () => document.getElementById('oscillators-container'),
      onChange: () => updateFocusedPanel(),
    });
  }
  const tray = document.getElementById('component-tray');
  if (tray) palette = initTray(tray, () => editorView, { onTake: takePiece, onCloseSource: () => setRemixSource(null) });
  const leftPane = document.querySelector('.left-pane');
  if (leftPane) writeBar = initWriteBar(leftPane, () => editorView);
  // The parser resets its store on every keystroke. The engine keeps its
  // own, so a half-typed score can't change the patch a loop is playing
  const engine = initializeAudioEngine(audioContext, new InstanceStore());
  // Arpeggios and bass rhythms schedule through the lookahead transport
  const transport = new Transport(audioContext);
  engine.setTransport(transport);
  transport.start();
  // MIDI out (CL-63): tracks and instruments with `output midi` play
  // hardware; the ports arrive when MIDI is connected
  engine.midiOut = midiOut = new MidiOut({
    clock: audioContext,
    transport,
    outputs: () => (midiAccess ? midiAccess.outputs.values() : []),
    devices: () => engine.store.devices,
  });
}

// ============================================================================
// DOCUMENT PERSISTENCE
// ============================================================================

// Where this page runs: the current release, or an earlier one kept at
// v/<n>/ (src/release.js), which keeps its work under keys of its own
const running = runningRelease();
const DOC_STORAGE_KEY = storageKey('hotmix.doc', running);

// Earlier states of the document, across sessions (src/rewind.js)
const rewind = createRewind({ key: storageKey(REWIND_KEY, running) });
const rewindMeta = (reason) => ({ name: currentName(), release: RELEASE, reason });

// The release the saved working document was written with
let savedRelease = null;

// Autosave is best-effort; the text itself is the source of truth, so a
// restored document with errors is shown with inline markers, never discarded
function autosaveDocument(text) {
  // Autosave off (Preferences): this browser keeps nothing of the document
  if (!getPref('autosave')) return;
  try {
    localStorage.setItem(DOC_STORAGE_KEY, JSON.stringify({
      version: 1,
      text,
      release: RELEASE,
      savedAt: Date.now(),
    }));
  } catch (e) {
    // Storage full or denied — keep playing without persistence
  }
  rewind.recordWhileEditing(text, rewindMeta('editing'));
}

function loadSavedDocument() {
  try {
    const raw = localStorage.getItem(DOC_STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    savedRelease = Number.isInteger(saved.release) ? saved.release : null;
    return typeof saved.text === 'string' ? saved.text : null;
  } catch (e) {
    console.warn('Saved document unreadable, starting from seed:', e);
    return null;
  }
}

// Shared instruments travel in the URL fragment (#doc=..., src/share.js)
async function copyShareLink() {
  // The link records the release it was made with (src/release.js)
  const url = `${location.origin}${location.pathname}#doc=${await encodeShare(stampDocument(getDocumentText()))}`;
  try {
    await navigator.clipboard.writeText(url);
    // A link carries the text; sound files stay in this browser
    flashStatus(usesSamples(getDocumentText())
      ? 'link copied: it carries the text, not the sound files' : 'link copied',
    usesSamples(getDocumentText()) ? 5000 : undefined);
  } catch (e) {
    // Clipboard denied: show the link, selected, so it can be copied by hand
    askInPalette({
      prompt: 'Copy this share link',
      value: url,
      hint: 'Cmd/Ctrl-C copies it · Esc closes',
      onSubmit: () => {},
    });
  }
}

// Publishing: the community at hotmix.studio takes the text in the fragment,
// like a share link, so signing in and posting happen on its own site
// (home/worker/). The name travels in the text, as its name line.
const COMMUNITY = 'https://hotmix.studio';
async function publishToCommunity() {
  const text = stampDocument(getDocumentText());
  const url = `${COMMUNITY}/publish#doc=${await encodeShare(text)}`;
  if (!window.open(url, '_blank', 'noopener')) location.href = url;
  if (usesSamples(text)) flashStatus('publishing carries the text, not the sound files', 5000);
}

// ============================================================================
// PARSE/APPLY PIPELINE
// ============================================================================
// The editor calls scheduleSync() on text changes. Parsing and applying
// stay distinct so a future transport can quantize the apply step
// (engine.applySnapshot takes an `at` timestamp).

const SYNC_DEBOUNCE_MS = 60;
let syncTimer = null;
let lastParseResult = null;
let currentSectionColors = new Map();
let visualizer = null;   // the live display (src/ui/visualizer.js)

function getDocumentText() {
  return editorView ? editorView.state.doc.toString() : '';
}

// Text from outside the editor (Claude panel edits), applied as just the
// changed lines (src/editor/doc-merge.js): the caret stays where it is and
// typing elsewhere during a turn survives. `base` is the text the outside
// edit started from. Unannotated, so it flows through the normal debounced
// parse -> audio -> panel pipeline like any user edit.
function setDocumentText(text, base = null) {
  if (!editorView) return;
  const changes = mergeUpdate(editorView.state.doc.toString(), base, text);
  if (changes.length) editorView.dispatch({ changes });
}

function getSourceMap() {
  return lastParseResult ? lastParseResult.sourceMap : null;
}

// Debounced full sync — coalesces rapid keystrokes into one parse + apply
function scheduleSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    syncUIFromText();
  }, SYNC_DEBOUNCE_MS);
}

// A key press or transport action may arrive before the typing debounce
function flushSync() {
  if (syncTimer === null) return;
  clearTimeout(syncTimer);
  syncTimer = null;
  syncUIFromText();
}

// Surface parse errors in the status strip under the editor
function updateParseStatus(result) {
  const statusEl = document.getElementById('parse-status');
  if (!statusEl) return;

  const errors = result.errors || [];
  if (errors.length === 0) {
    statusEl.classList.add('hidden');
    statusEl.textContent = '';
  } else {
    statusEl.classList.remove('hidden');
    const shown = errors.slice(0, 3).map(e => `line ${e.line}: ${e.message}`);
    const more = errors.length > 3 ? `  (+${errors.length - 3} more)` : '';
    statusEl.textContent = shown.join('   ·   ') + more;
  }
}

// Apply a parse result to the UI and audio engine
function applyParseResult(result, { rebuildUI = true } = {}) {
  lastParseResult = result;

  // Errors show in the status strip; the panel and audio still update
  updateParseStatus(result);

  // Each section's colour, for the panel, the editor and the keyboard
  currentSectionColors = sectionColors(instanceStore, result.sourceMap);
  if (uiGenerator) uiGenerator.sectionColors = currentSectionColors;
  if (editorView) editorView.dispatch({ effects: refreshSectionColors.of(null) });

  markDefinedKeys();
  setClassicLook(result.look === 'classic');
  visualizer?.configure(instanceStore);

  // With a loop in the document, only a clean parse reaches the engine, so
  // the loop keeps playing its last good sound while the text is mid-edit
  if (audioEngine && (result.success || (!result.loop && !sequencer?.hasLoop))) {
    // InstanceStore.reset replaces the registry objects on each parse
    Object.assign(audioEngine.store, instanceStore);
    audioEngine.applySnapshot();
  }
  steady.edited(getDocumentText(), result.errors?.length ?? 0);
  sequencer?.sync(result);
  syncMIDIOut();
  tiltStrip.follow(tiltSources(getDocumentText(), instanceStore).length > 0);

  if (rebuildUI) {
    updateFocusedPanel();
  }
  refreshController();
  refreshTouchControls();
  refreshPlayMode();
}

// Sync just the store and audio engine from text (no panel rebuild)
// Used for value changes so sliders keep focus while dragging
function syncStoreFromText() {
  if (!parser) return;
  const text = getDocumentText();
  autosaveDocument(text);
  applyParseResult(parser.parse(text), { rebuildUI: false });
  // Other controls follow (a CC knob, a variable shown in an expression);
  // the one being dragged is left to the hand on it
  if (uiGenerator) uiGenerator.refreshValues(document.activeElement);
}

// Full sync: store, audio engine, and instrument panel
function syncUIFromText() {
  if (!parser || !uiGenerator) return;
  const text = getDocumentText();
  autosaveDocument(text);
  applyParseResult(parser.parse(text), { rebuildUI: true });
}

// ============================================================================
// FOCUSED INSTRUMENT PANEL
// ============================================================================
// The panel shows controls for the component/trigger under the cursor,
// resolved through the parser's source map (no ad-hoc text re-parsing).

function focusedContextForLine(lineNumber) {
  const sourceMap = getSourceMap();
  if (!sourceMap) return null;

  let node = sourceMap.lineToNode(lineNumber);
  if (!node) return null;

  // In a score, the panel shows the selected track's instrument, even
  // when its definition is pages further down
  if ((node.kind === 'loop' || node.kind === 'song') && sequencer?.instrument) {
    return { type: 'trigger', triggerType: 'instrument', name: sequencer.instrument };
  }

  // A pattern shows its row of steps
  if (node.kind === 'pattern' && node.name) return { type: 'pattern', name: node.name };

  // Attribute/modulation lines focus their owning component/trigger
  if ((node.kind === 'attribute' || node.kind === 'modulation') && node.owner) {
    node = node.owner.kind === 'component'
      ? { kind: 'component', type: node.owner.type, name: node.owner.name }
      : { kind: 'trigger', type: node.owner.type, scopeKey: node.owner.scopeKey };
  }

  if (node.kind === 'component') {
    return { type: 'component', componentType: node.type, name: node.name };
  }

  if (node.kind === 'trigger') {
    const name = node.scopeKey === node.type
      ? ''
      : node.scopeKey.slice(node.type.length + 1);
    return { type: 'trigger', triggerType: node.type, name };
  }

  if (node.kind === 'variable') {
    // Group consecutive variable lines (blank lines break the group)
    const sourceMapLines = sourceMap.lines;
    const variableGroup = [];
    let start = lineNumber;
    while (sourceMapLines.get(start - 1)?.kind === 'variable') start--;
    for (let ln = start; sourceMapLines.get(ln)?.kind === 'variable'; ln++) {
      variableGroup.push(sourceMapLines.get(ln).name);
    }
    return { type: 'trigger', triggerType: 'variable', name: node.name, variableGroup };
  }

  return null;
}

let lastFocusKey = null;

function updateFocusedPanel() {
  const container = document.getElementById('oscillators-container');
  if (!container || !uiGenerator) return;

  const line = editorView
    ? editorView.state.doc.lineAt(editorView.state.selection.main.head).number
    : 1;
  // A filter shows matching sections from the whole panel, not just the
  // section under the cursor
  const context = panelFilter?.active ? null : focusedContextForLine(line);

  uiGenerator.setUpdatingFromText(true);
  if (context) {
    uiGenerator.generateFocusedUI(container, context);
  } else {
    const kind = getSourceMap()?.lineToNode(line)?.kind;
    uiGenerator.generateUI(container, { showKeys: kind !== 'loop' && kind !== 'song' });
  }
  uiGenerator.setUpdatingFromText(false);
  if (panelFilter?.active) applyFilter(container, panelFilter.query);

  // Pulse the card when the cursor moves focus to a DIFFERENT module —
  // the visual thread between text and panel (CSS honors reduced-motion)
  const focusKey = context ? JSON.stringify([context.type, context.componentType || context.triggerType, context.name]) : null;
  if (focusKey && focusKey !== lastFocusKey && lastFocusKey !== null) {
    const card = container.querySelector('.module-card');
    if (card) {
      card.classList.add('focus-pulse');
      card.addEventListener('animationend', () => card.classList.remove('focus-pulse'), { once: true });
    }
  }
  lastFocusKey = focusKey;
}

// ============================================================================
// PANEL -> TEXT WRITE-BACK
// ============================================================================
// Bridge for the UI generator: a control change becomes a text edit at the
// line the source map points to. The transaction is annotated so the sync
// pipeline skips panel regeneration (the slider must not be rebuilt
// mid-drag).

// `history: false` keeps the edit out of undo (a MIDI knob sweep)
window.updateTextFromUIChange = function(componentOrTrigger, name, attribute, value, { history = true } = {}) {
  const sourceMap = getSourceMap();
  if (!editorView || !sourceMap) return false;

  const query = writeBackQuery(componentOrTrigger, name, attribute, SchemaUtils.getAllTriggerTypes());
  const line = writeBackLine(sourceMap.lines, query);
  const doc = editorView.state.doc;
  let change;
  if (line === null) {
    // Not written yet (a control showing an inherited value): the line is
    // added under its owner, so from now on it is set expressly
    if (value === null || value === undefined || value === '') return true;
    const at = insertionPoint(sourceMap.lines, query, (n) => (n >= 1 && n <= doc.lines ? doc.line(n).text : ''), doc.lines);
    if (!at || at.after > doc.lines) {
      console.warn('Could not locate line to update:', componentOrTrigger, name, attribute);
      return false;
    }
    const end = doc.line(at.after).to;
    change = { from: end, to: end, insert: `\n${at.indent}${attribute} ${formatWriteBackValue(value)}` };
  } else {
    if (line > doc.lines) return false;
    // Only the value changes: comments, indent, a variable's range and the
    // caret stay where they are (CodeMirror maps the selection through)
    const node = sourceMap.lineToNode?.(line);
    const kind = componentOrTrigger === 'variable' ? 'variable'
      : node?.kind === 'component' && node.main ? (node.auto ? 'header' : 'named-header')
      : 'attribute';
    change = writeBackChange(doc.line(line), kind, value, doc.length);
    if (!change) return false;
    if (editorView.state.sliceDoc(change.from, change.to) === change.insert) return true;
  }

  const annotations = [uiEditAnnotation.of(true)];
  if (!history) annotations.push(Transaction.addToHistory.of(false));
  editorView.dispatch({
    changes: change,
    annotations,
  });
  return true;
};

// ============================================================================
// NOTE INPUT (handle-based bookkeeping)
// ============================================================================
// Every input source (keyboard key, MIDI note) maps to ONE NoteHandle
// captured at note-on; note-off just releases the handle. Chord contents
// and modifier state are snapshotted by the engine at note-on, so editing
// the document while holding notes can't strand voices.

const noteHandles = new Map(); // 'kb-z' | 'midi-60' -> NoteHandle
const heldNotes = new Map();   // inputId -> { midiNote, velocity } (for re-voicing)

// Arpeggios, bass rhythms and release tails change the sounding notes
// between key events: the readout follows the engine until it falls silent
let noteDisplayLive = false;
setInterval(() => {
  const sounding = heldNotes.size > 0 || (audioEngine && audioEngine.voices.size > 0);
  if (sounding || noteDisplayLive) updateNoteDisplay();
  noteDisplayLive = !!sounding;
  steady.tick();
  // Stop is there only while there is something to stop (its place is kept)
  document.querySelector('.mode-stop')?.classList.toggle('is-idle', !sounding && !sequencer?.running);
  updateTopbarMeta();
}, 120);

// Under the instrument's name: its tempo and how many voices sound now
let lastMeta = null;
function updateTopbarMeta() {
  const el = document.getElementById('topbar-meta');
  if (!el || !audioEngine) return;
  const voices = audioEngine.voices.size;
  const text = `${Math.round(tempoOf(instanceStore))} bpm · ${voices} ${voices === 1 ? 'voice' : 'voices'}`;
  if (text !== lastMeta) el.textContent = lastMeta = text;
}

// The keyboard plays the selected track's instrument. A re-voiced note
// keeps the instrument it started with, and isn't written into the score
function startNote(inputId, midiNote, { velocity = 127, keyScope = currentModifierScope(), revoice = false, instrument, chord = null, channel = null } = {}) {
  if (!audioEngine) return;
  const chordScopes = [...activeModifierScopes];
  if (!revoice) {
    flushSync();
    instrument = sequencer?.instrument;
    steady.press(inputId, midiNote);
    silenceNote(inputId);
    // `snap on`: a note outside the key plays the nearest one in it
    if (!chord && instanceStore.getTriggerAttribute('master', 'snap') === 'on') {
      midiNote = snapToKey(midiNote, activeMusicalKey());
    }
  }
  // A chord change under a held note hands the old note to the new one:
  // shared tones and the bass keep sounding, an arpeggio keeps its place
  const from = revoice ? noteHandles.get(inputId) : null;
  heldNotes.set(inputId, { midiNote, velocity, instrument, chord, channel });
  // (no instrument chosen: the engine picks the one the document gives the
  // note: a held key or pad, its note section, its MIDI channel or range)
  // (a held pad that names a chord type wins over a pad's `chord IV`)
  const ownChord = chordScopes.some(holdsChordType) ? null : chord;
  noteHandles.set(inputId, audioEngine.noteOn(midiNote, { velocity, keyScope, chordScopes, chord: ownChord, instrument, channel, from }));
  if (!revoice) sequencer?.record(midiNote, keyScope, chordScopes, { velocity, inputId, ownChord });
  updateNoteDisplay();
}

function stopNote(inputId, tap) {
  // The steady switch keeps it sounding; a loop being recorded hears the key come up
  if (steady.release(inputId)) sequencer?.release(inputId);
  else silenceNote(inputId, tap);
}

function silenceNote(inputId, tap) {
  if (heldNotes.has(inputId)) sequencer?.release(inputId);
  heldNotes.delete(inputId);
  const handle = noteHandles.get(inputId);
  if (handle) {
    // A screen tap gets a short minimum gate on the audio clock (src/ui/tap.js)
    if (tap) handle.off({ when: tapRelease(tap.readyAt, audioContext.currentTime, tap.locked) });
    else handle.off();
    noteHandles.delete(inputId);
    updateNoteDisplay();
  }
}

// The steady note (src/steady-note.js): a switch by the keyboard, or beside
// stop on a phone, that keeps what is played sounding while you shape it
const steady = createSteadyNote({
  start: (inputId, midiNote) => {
    if (!audioEngine) return;
    audioContext?.resume?.().catch(() => {});
    startNote(inputId, midiNote);
  },
  stop: silenceNote,
  again: (inputIds) => {
    for (const inputId of inputIds) {
      const note = heldNotes.get(inputId);
      if (!note) continue;
      noteHandles.get(inputId)?.off();
      noteHandles.delete(inputId);
      startNote(inputId, note.midiNote, { ...note, revoice: true });
    }
  },
  held: () => [...heldNotes.keys()],
  level: () => {
    if (!audioEngine) return null;
    steadyLevel ??= levelMeter(audioContext, audioEngine.masterGain);
    return steadyLevel();
  },
  changed: showSteady,
});
let steadyLevel = null;

function showSteady() {
  document.getElementById('steady-note')?.setAttribute('aria-pressed', String(steady.on));
}

function stopAllNotes() {
  steady.clear();
  sustainedNotes.clear();
  sequencer?.stop();
  if (audioEngine) audioEngine.allOff();
  // Hardware played through output midi lets go too
  midiOut?.allOff();
  noteHandles.clear();
  heldNotes.clear();
  updateNoteDisplay();
}

// ============================================================================
// NOTE DISPLAY
// ============================================================================

// Root notes in teal, synthetic (chord) tones in muted gray. The readout
// is a live region: it is written only when what it says changes, or a
// screen reader would hear it on every tick of the refresh below
let lastNoteDisplay = null;

// "c major" for each chord the loop is sounding now
function sequencerChordLabels() {
  return (sequencer?.events ?? []).filter(e => e?.chord && e.pitch)
    .map(e => e.pitch.replace(/-?\d+$/, '') + ' ' + e.chord);
}
// The lock screen's media control (src/ui/media-session.js)
let mediaSession = null;

function updateNoteDisplay() {
  const noteDisplayText = document.getElementById('note-display-text');
  if (!noteDisplayText || !audioEngine) return;
  const html = readoutHTML({
    voices: audioEngine.activeVoiceInfo(),
    labels: [...sequencerChordLabels(), ...audioEngine.heldChordLabels()],
    holding: noteHandles.size > 0,
    previous: lastNoteDisplay,
  });
  if (html === lastNoteDisplay) return;
  lastNoteDisplay = html;
  mediaSession?.update();
  // At rest the readout shows master's chord, if it names one, quietly
  noteDisplayText.innerHTML = html === '--' ? (masterChordHTML() || '<span class="note-idle">--</span>') : html;
  fitChord(noteDisplayText);
}

// The chord name never leaves its cell: at full size when it fits, smaller
// when it doesn't (two chords at once), and wrapped onto a second line
// once it would get too small to read across the room
function fitChord(container) {
  const chord = container.querySelector('.note-chord');
  if (!chord) return;
  chord.style.fontSize = '';
  chord.classList.remove('is-wrapped');
  const full = parseFloat(getComputedStyle(chord).fontSize) || 88;
  const floor = Math.min(full, 40);
  const size = fitChordSize(chord.scrollWidth, container.clientWidth, full, floor);
  if (size < full) chord.style.fontSize = `${size}px`;
  if (chord.scrollWidth > container.clientWidth) chord.classList.add('is-wrapped');
}
// A narrower window or a layout change: fit the chord again
window.addEventListener('resize', () => {
  const t = document.getElementById('note-display-text');
  if (t) fitChord(t);
});

function masterChordHTML() {
  const chord = instanceStore.getTriggerAttribute('master', 'chord');
  if (!chord || chord === 'none' || typeof chord !== 'string') return null;
  const register = String(instanceStore.getTriggerAttribute('master', 'register') || 'c4');
  return chordHTML(`${register.replace(/-?\d+$/, '')} ${chord}`, { idle: true });
}

// ============================================================================
// MIDI INPUT
// ============================================================================

// Everything a controller like the Arturia MiniLab sends:
//   keys       note on/off with velocity; aftertouch (channel or poly pressure)
//   pads       notes on channel 10, numbered from 1 (MiniLab: notes 36-51);
//              a `pad N` section makes a pad act like a held chord key
//   knobs      CC, routed by `cc <number>` sections to a variable
//   pitch      the bend strip or wheel, scaled by master `bend`
//   mod strip  CC 1, mappable like any knob with `cc 1`
//   pedal      CC 64 sustain holds released notes until it lifts


let sustainDown = false;
const sustainedNotes = new Set(); // inputIds released while the pedal is down

// CC mappings come from `cc <number>` triggers: the controller sweeps the
// mapped variable across its [min, max] range, writing back into the text
// like any panel edit
function handleMIDIControlChange(ccNumber, ccValue, scope = `cc_${ccNumber}`) {
  if (ccNumber === null) {
    // A portable part (knob 1, wheel): only its section, no sustain or all-off
  } else if (ccNumber === 64) {
    setSustain(ccValue >= 64);
  } else if (ccNumber === 120 || ccNumber === 123) {
    stopAllNotes();
    return;
  }

  const target = scope && instanceStore.getTriggerAttribute(scope, 'controls');
  const varName = target && typeof target === 'object' ? target.value : target;
  if (!varName) return;

  const metadata = instanceStore.getVariableMetadata(varName);
  if (!metadata) return;

  // A variable with choices: the knob's travel is split between them
  if (metadata.choices?.length) {
    const n = metadata.choices.length;
    queueCCWrite(varName, metadata.choices[Math.min(n - 1, Math.floor((ccValue / 128) * n))]);
    return;
  }

  const min = metadata.min !== null && metadata.min !== undefined ? metadata.min : 0;
  const max = metadata.max !== null && metadata.max !== undefined ? metadata.max : 100;
  const range = max - min;
  let value = min + (ccValue / 127) * range;
  if (range <= 1) value = Math.round(value * 100) / 100;
  else if (range <= 20) value = Math.round(value * 10) / 10;
  else value = Math.round(value);

  queueCCWrite(varName, value);
}

// A knob sweep sends dozens of messages a second: write the latest value
// of each variable once per frame, and keep those writes out of undo
const pendingCCWrites = new Map(); // variable -> value
let ccFlushQueued = false;
function queueCCWrite(varName, value) {
  pendingCCWrites.set(varName, value);
  if (ccFlushQueued) return;
  ccFlushQueued = true;
  const flush = () => {
    ccFlushQueued = false;
    const writes = [...pendingCCWrites];
    pendingCCWrites.clear();
    for (const [name, v] of writes) {
      window.updateTextFromUIChange('variable', name, '', v, { history: false });
    }
  };
  if (document.hidden || typeof requestAnimationFrame !== 'function') setTimeout(flush, 16);
  else requestAnimationFrame(flush);
}

function setSustain(down) {
  if (down === sustainDown) return;
  sustainDown = down;
  if (!down) {
    for (const inputId of sustainedNotes) stopNote(inputId);
    sustainedNotes.clear();
    chordLift.pedalUp();
  }
}

function midiNoteOff(inputId) {
  if (sustainDown && noteHandles.has(inputId)) sustainedNotes.add(inputId);
  else stopNote(inputId);
}

// A pad with a `pad N` section is a modifier (like a chord key); a pad
// without one just plays its note. Which note is which pad depends on the
// device (src/midi-pads.js): channel 10 notes 36-51, unless its drawing or
// pads learned for it say otherwise
function padNumber(channel, note, portName) {
  return padFor({
    controller: portName ? matchController(portName) : null,
    learned: portName ? learnedPads(portName) : [],
    channel: channel + 1,
    note,
  });
}
// The section a device's pad, key or cc reaches (src/midi-devices.js): one
// written `from` that device, else one with no `from` (any device)
function deviceScope(base, portName) {
  return sectionFor(instanceStore.components.triggers, instanceStore.devices, base, portName);
}
function padScope(pad, portName = '') {
  return pad ? deviceScope(`pad_${pad}`, portName) : null;
}

// The portable words a device's cc is (CL-69, src/midi-knobs.js): its
// drawing says which cc is knob 1, or knobs learned for it in this browser
function portableWords(cc, channel, portName) {
  const drawn = portName ? matchController(portName) : null;
  const controller = drawn ? withLearned(drawn, getPref('controllerLearned')?.[drawn.id]) : null;
  return portableFor({ controller, learned: !drawn && portName ? learnedKnobs(portName) : null, cc, channel });
}

// A knob 1 / slider 2 / wheel moved: its section (as a cc section would)
// and its modulation source (`modulation knob1`)
function playPortable(word, value, portName) {
  const scope = deviceScope(portableScope(word), portName);
  if (scope && (isChordScope(scope) || numeralOf(scope) || instanceStore.hasTaps(scope))) {
    const down = value >= 64;
    if (down !== activeModifierScopes.has(scope) || (down && isLatch(scope))) holdModifier(scope, down);
  }
  if (scope) handleMIDIControlChange(null, value, scope);
  if (audioEngine) audioEngine.setControl(portableSource(word), value / 127);
  return scope;
}

// A `key c1` section turns that MIDI key into a chord key
const MIDI_KEY_SCOPE = /^key_[a-g]#?-?\d(?: from \S+)?$/;
function midiKeyScope(note, portName = '') {
  return deviceScope(`key_${midiName(note)}`, portName);
}

// Press or lift a modifier (a chord key, pad or button). Pressing a chord
// changes the chord of held notes; lifting it takes the chord away again,
// and the held notes sound on (src/engine/chord-lift.js)
function holdModifier(scope, down, velocity = 127) {
  // `latch on`: one press holds it, the next lets it go; lifting does nothing
  const latch = isLatch(scope);
  const setsKey = instanceStore.getTriggerAttribute(scope, 'key');
  if (latch) {
    if (!down) return;
    down = !activeModifierScopes.has(scope);
    // One latched key at a time: pad 1 is c minor, pad 2 is f major
    if (down && setsKey) {
      for (const other of [...activeModifierScopes]) {
        if (isLatch(other) && instanceStore.getTriggerAttribute(other, 'key')) holdModifier(other, true);
      }
    }
    markLatched(scope, down);
  }
  if (down) {
    // A tap that cycles or sets a variable, or recalls a scene, writes
    // into the text
    for (const write of instanceStore.tapWrites(scope)) {
      if (write.component) writeSetting(write);
      else writeVariable(write.name, write.value);
    }
    activeModifierScopes.add(scope);
    if (isChordScope(scope)) chordLift.pressed();
    playNumeral(scope, velocity);
  } else {
    activeModifierScopes.delete(scope);
    // (a computer key has no pedal; a latched chord ends when it is let go)
    if (latch || (scope.startsWith('key_') && !MIDI_KEY_SCOPE.test(scope))) stopNote(`step-${scope}`);
    else midiNoteOff(`step-${scope}`);
  }
  // The variables it sets switch on (or back off) for what is sounding now
  instanceStore.setHeldScopes(activeModifierScopes);
  // Pads that start, stop or move the loop (a latched one undoes it when let go)
  const action = instanceStore.transportAction(scope);
  if (action) transportTap(action, down, latch);
  // A word (an arpeggio's direction) is put in when the text is read
  if (instanceStore.holdsWords(scope)) syncStoreFromText();
  else if (instanceStore.holdsSettings(scope) || instanceStore.getTriggerAttribute(scope, 'turns')) audioEngine?.applySnapshot();
  // A section that changes key relabels the keys that play its steps
  if (setsKey) markDefinedKeys();
  if (!down && isChordScope(scope)) liftChord({ pedal: sustainDown && !latch });
}

const chordLift = createChordLift(() => revoiceHeldNotes());
function liftChord({ pedal = sustainDown } = {}) {
  chordLift.lifted({ pedal, others: [...activeModifierScopes].some(s => isChordScope(s) && !isLatch(s)) });
}

// `chord IV` on a pad, key or button plays that step of the key by itself
const numeralOf = (scope) => {
  const chord = instanceStore.getTriggerAttribute(scope, 'chord');
  return isNumeral(chord) ? chord : null;
};
function playNumeral(scope, velocity) {
  const numeral = numeralOf(scope);
  if (!numeral) return;
  const note = numeralNote(activeMusicalKey(), numeral, octaveShift);
  if (!note) {
    flashStatus(`chord ${numeral} needs a key: write "key c major" under master`, 5000);
    return;
  }
  if (!audioAllowed()) { askForClick(); return; }
  sustainedNotes.delete(`step-${scope}`);
  startNote(`step-${scope}`, note.midi, { velocity, keyScope: scope, chord: note.chord });
}

function isLatch(scope) {
  return instanceStore.getTriggerAttribute(scope, 'latch') === 'on';
}

// A latched computer key stays lit until it is pressed again
function markLatched(scope, on) {
  const key = /^key_([^ ]+)$/.exec(scope)?.[1];
  const el = key && document.querySelector(`.key-label[data-key="${CSS.escape(key)}"]`);
  el?.classList.toggle('latched', on);
}

// A pad's starts, stops and goes to (Nick, CL-62): tracks a pad starts
// wait for their pad when a pad starts the loop
function transportTap(action, down, latch) {
  if (!sequencer) return;
  const waiting = () => Object.keys(instanceStore.components.triggers)
    .map(scope => instanceStore.transportAction(scope)?.starts).filter(Boolean);
  const steps = transportSteps(action, {
    down, latch, playing: (name) => sequencer.playing(name), tracks: sequencer.trackNames,
  });
  for (const { op, name } of steps) {
    if (op === 'launch') sequencer.launch(name, waiting());
    else if (op === 'halt') sequencer.halt(name);
    else sequencer.goTo(name);
  }
}

// A scene's setting, written on its own line (tone.cutoff 6000)
function writeSetting({ component, attribute, value }) {
  const type = instanceStore.getComponent(component)?.type;
  if (type) window.updateTextFromUIChange(type, component, attribute, value);
}

// A variable's value, written on its own declaration line (a section's
// `variable x = ...` line under a pad is left alone)
function writeVariable(name, value) {
  const meta = instanceStore.getVariableMetadata(name);
  const doc = editorView?.state.doc;
  if (!meta || !doc || !meta.lineNumber || meta.lineNumber > doc.lines) {
    return window.updateTextFromUIChange('variable', name, '', value);
  }
  const change = writeBackChange(doc.line(meta.lineNumber), 'variable', value, doc.length);
  if (!change || editorView.state.sliceDoc(change.from, change.to) === change.insert) return false;
  editorView.dispatch({ changes: change, annotations: [uiEditAnnotation.of(true)] });
  return true;
}

// A held chord type (chord minor), not a step of the key
function holdsChordType(scope) {
  const chord = instanceStore.getTriggerAttribute(scope, 'chord');
  return !!chord && chord !== 'none' && !isNumeral(chord);
}

function isChordScope(scope) {
  const has = (attr) => instanceStore.getTriggerAttribute(scope, attr) != null;
  // (a key or pad that chooses an instrument, or moves the octave, the
  // spacing or the tones, changes held notes too)
  return !!(holdsChordType(scope) || instanceStore.playModeOf(scope) || has('instrument')
    || has('octave') || has('voicing') || has('register') || has('adds'));
}

let tiltedByMIDI = false;
// A wireless controller that goes away leaves its port behind, and no note-offs
const midiSensing = new ActiveSensing({ onLost: () => releaseMIDIState() });

function handleMIDIMessage(message, portName = '') {
  // The controller drawing lights what moved; while it learns pads it keeps the note
  const [status, data1 = 0, data2 = 0] = message.data;
  if (status === 0xfe) {
    midiSensing.sensed(portName);
    return;
  }
  midiSensing.heard(portName);
  // Clock, start, continue and stop: real-time bytes, from one device
  if (status >= 0xf8) {
    clockMessage(status, portName, message.timeStamp);
    return;
  }
  // The iPhone app asks if it's heard (only a device that senses is it)
  const answer = midiSensing.watches(portName) && phoneAnswer(message.data);
  if (answer) {
    for (const output of midiAccess?.outputs.values() ?? []) if (output.name === portName) output.send(answer);
    return;
  }
  if (controllerMIDI(message.data, portName)) return;
  const kind = status & 0xf0;
  const channel = status & 0x0f;
  const noteOn = kind === 0x90 && data2 > 0;
  const noteOff = kind === 0x80 || (kind === 0x90 && data2 === 0);

  if (noteOn || noteOff) {
    const pad = padNumber(channel, data1, portName);
    // A pad's press is a modulation source (`modulation pad3`): its
    // velocity as it goes down, then its pressure, 0 as it lifts
    if (pad && audioEngine) audioEngine.setControl(`pad${pad}`, noteOn ? data2 / 127 : 0);
    const scope = padScope(pad, portName);
    if (scope) {
      holdModifier(scope, noteOn, data2);
      showMIDIActivity(`pad ${pad}`);
      return;
    }
    // A MIDI key with a `key c1` section holds its chord instead of playing
    const midiKey = midiKeyScope(data1, portName);
    if (midiKey) {
      holdModifier(midiKey, noteOn, data2);
      showMIDIActivity(`key ${midiName(data1)}`);
      return;
    }
    // Keyed by device too: two keyboards on one channel don't cut each other off
    const inputId = `midi-${portName}-${channel}-${data1}`;
    if (noteOn && !audioAllowed()) {
      askForClick();
      return;
    }
    if (noteOn) {
      sustainedNotes.delete(inputId);
      startNote(inputId, data1, { velocity: data2, channel: channel + 1 });
    } else {
      midiNoteOff(inputId);
    }
  } else if (kind === 0xb0) {
    // The iPhone app's tilt (`modulation tilt`, src/tilt.js)
    const tipped = tiltFromMIDI(channel + 1, data1, data2);
    if (tipped && audioEngine) {
      audioEngine.setControl(tipped.name, tipped.value);
      tiltedByMIDI = true;
    }
    // (the app's is tilt and nothing else: not whatever cc 16 is on other controllers)
    if (tipped && midiSensing.watches(portName)) return;
    // A button on a CC with a chord or mode is a chord key: 64 and up holds it
    const ccScope = deviceScope(`cc_${data1}`, portName);
    if (ccScope && (isChordScope(ccScope) || numeralOf(ccScope) || instanceStore.hasTaps(ccScope))) {
      const down = data2 >= 64;
      // (a latching button toggles on each press)
      if (down !== activeModifierScopes.has(ccScope) || (down && isLatch(ccScope))) holdModifier(ccScope, down);
    }
    handleMIDIControlChange(data1, data2, ccScope);
    // Any knob is a modulation source too (`modulation cc74`)
    if (audioEngine) audioEngine.setControl(`cc${data1}`, data2 / 127);
    // And by its place on the controller: knob 1, slider 2, wheel (CL-69)
    const words = portableWords(data1, channel + 1, portName);
    for (const word of words) playPortable(word, data2, portName);
    // (tilt never keeps still: it would hide whatever else was touched)
    if (!tipped) showMIDIActivity(words.length ? `${portableName(words[0])} · cc ${data1} · ${data2}` : `cc ${data1} · ${data2}`);
  } else if (kind === 0xd0 || kind === 0xa0) {
    // Aftertouch: channel pressure moves every note, poly pressure one key's
    // (`modulation pressure`)
    const poly = kind === 0xa0;
    const value = poly ? data2 : data1;
    const pad = poly ? padNumber(channel, data1, portName) : null;
    if (pad && audioEngine) audioEngine.setControl(`pad${pad}`, value / 127);
    if (audioEngine) audioEngine.setPressure(value / 127, poly ? data1 : null);
    // Channel pressure is the pressure of each pad held down
    if (!poly && audioEngine) {
      for (const scope of activeModifierScopes) {
        const held = /^pad_(\d+)/.exec(scope);
        if (held) audioEngine.setControl(`pad${held[1]}`, value / 127);
      }
    }
    showMIDIActivity(`pressure ${value}`);
  } else if (kind === 0xe0) {
    const raw = ((data2 << 7) | data1) - 8192;
    if (audioEngine) audioEngine.setBend(raw / (raw < 0 ? 8192 : 8191));
    showMIDIActivity(`bend ${raw > 0 ? '+' : ''}${raw}`);
  }
}

// The on-screen controls (src/ui/touch-controls.js) and play mode play
// what the hardware would: { kind: 'cc', number, value } turns a knob or
// presses a cc button, { kind: 'pad' | 'note', number, down } a pad or key
function playOnScreen({ kind, number, value, down, device = null }) {
  // A control for a `from <device>` section plays as if from that device's port
  const portName = device ? (instanceStore.devices?.get(device)?.match || '') : '';
  if (kind === 'cc') {
    handleMIDIMessage({ data: [0xb0, number, value] }, portName);
    return;
  }
  if (kind === 'knob' || kind === 'slider' || kind === 'wheel') {
    const word = { word: kind, number: kind === 'wheel' ? null : number };
    playPortable(word, value, portName);
    showMIDIActivity(`${portableName(word)} · ${value}`);
    return;
  }
  if (kind === 'pad') {
    const scope = padScope(number, portName);
    if (!scope) return;
    holdModifier(scope, down);
    showMIDIActivity(`pad ${number}`);
    return;
  }
  // A touch is a click: the first one turns the sound on, then plays
  const send = () => handleMIDIMessage({ data: [down ? 0x90 : 0x80, number, down ? 100 : 0] }, portName);
  if (down && !audioAllowed()) audioContext?.resume?.().then(send).catch(() => {});
  else send();
}

// Readout under the note display: the connected device, then the last
// control touched, so it's easy to see which `cc` number a knob sends
let midiDeviceLabel = '';
let midiActivity = '';
function renderMIDIStatus() {
  const el = document.getElementById('midi-status');
  if (!el) return;
  el.hidden = !midiDeviceLabel;
  // What just moved comes first: a narrow pane cuts the end, and the device name can go
  const text = midiActivity ? `${midiActivity} · ${midiDeviceLabel}` : midiDeviceLabel;
  if (el.textContent !== text) el.textContent = text;
}
function showMIDIActivity(text) {
  midiActivity = text;
  renderMIDIStatus();
}

// A controller unplugged mid-performance sends no note-offs: release every
// MIDI note, lift the pedal, let go of held pads and centre the bend
function releaseMIDIState() {
  sustainDown = false;
  sustainedNotes.clear();
  for (const inputId of [...noteHandles.keys()]) {
    if (inputId.startsWith('midi-') || (inputId.startsWith('step-') && (!inputId.startsWith('step-key_') || MIDI_KEY_SCOPE.test(inputId.slice(5))))) stopNote(inputId);
  }
  const before = activeModifierScopes.size;
  for (const scope of [...activeModifierScopes]) {
    if (!scope.startsWith('key_') || MIDI_KEY_SCOPE.test(scope)) activeModifierScopes.delete(scope);
  }
  if (activeModifierScopes.size < before) {
    instanceStore.setHeldScopes(activeModifierScopes);
    liftChord();
  }
  if (audioEngine) {
    audioEngine.setBend(0);
    audioEngine.setPressure(0);
    if (tiltedByMIDI) for (const name of ['tilt', 'lean']) audioEngine.setControl(name, 0);
    tiltedByMIDI = false;
  }
}

// Bind every input, and again whenever a device is plugged in or removed,
// or turned on or off. An input turned off is ignored, and still listed
function bindMIDIInputs(midiAccess) {
  const off = inputsOff();
  const names = [];
  for (const input of midiAccess.inputs.values()) {
    const on = !off.has(input.name);
    input.onmidimessage = on ? (message) => handleMIDIMessage(message, input.name) : null;
    if (input.state !== 'disconnected') names.push(input.name);
  }
  midiDeviceLabel = midiLabel(names, off);
  if (!names.length) midiActivity = '';
  renderMIDIStatus();
  controllerDevices(names, off);
  connectedMIDI = names;
  refreshPreferences();
  syncMIDIOut();
}

// ============================================================================
// MIDI OUT AND CLOCK (CL-63)
// ============================================================================
//
// A device line says what HOT MIX sends it and takes from it:
//   device fm = fm-1        the device whose port name has "fm-1"
//     clock out             24 clock ticks a beat and start/stop while a loop plays
//     sends cc 74 cutoff    cc 74 follows the variable, scaled from its range
//   device drums = ep-133
//     clock in              its clock sets master tempo; its start and stop play the loop
// Notes go out through `output midi` on a track or instrument
// (src/engine/loop-player.js, engine.js); midiOut is made with the engine.

let midiOut = null;
const sentCCs = new Map(); // port id|channel|cc -> the value last sent
let clockOut = null;
let clockTimer = null;

// The document's devices, as the engine has them (a clean parse)
const outDevices = () => audioEngine?.store?.devices ?? instanceStore.devices;

// After every parse and when ports come and go: send what changed, and
// run the clock only while some device takes it
function syncMIDIOut() {
  if (!midiOut || !midiAccess) return;
  const ports = new Set();
  for (const send of ccSends(outDevices(), audioEngine?.store ?? instanceStore)) {
    for (const port of midiOut.ports(send.device)) {
      ports.add(port.id ?? port.name);
      const key = `${port.id ?? port.name}|${send.channel}|${send.cc}`;
      if (sentCCs.get(key) === send.value) continue;
      sentCCs.set(key, send.value);
      midiOut.send([port], [0xb0 | (send.channel - 1), send.cc, send.value]);
    }
  }
  // A port unplugged and back gets everything again
  for (const key of [...sentCCs.keys()]) if (!ports.has(key.split('|')[0])) sentCCs.delete(key);

  const clocked = [...outDevices().values()].some(d => d.clock === 'out');
  if (clocked && !clockTimer) {
    clockOut = new ClockOut({
      clock: audioContext,
      state: () => {
        const beat = sequencer?.beat;
        return beat ? { running: true, ...beat } : { running: false };
      },
      send: (bytes, when) => {
        for (const d of outDevices().values()) {
          if (d.clock === 'out') midiOut.send(midiOut.ports(d.name), bytes, when);
        }
      },
    });
    clockTimer = setInterval(() => clockOut.tick(), 25);
  } else if (!clocked && clockTimer) {
    if (clockOut.running) clockOut.stop();
    clearInterval(clockTimer);
    clockTimer = null;
    clockOut = null;
  }
}

// Clock in: only from the device marked `clock in`. Its tempo is written
// into master tempo (out of undo, like a knob), so the loop, arpeggios,
// bass lines and synced delays follow it, and the text says what plays
const clockIn = new ClockIn({
  onTempo: (bpm) => followTempo(bpm),
  onStart: () => {
    if (!sequencer) return;
    if (sequencer.running) sequencer.stop();
    sequencer.toggle();
  },
  onContinue: () => { if (sequencer && !sequencer.running) sequencer.toggle(); },
  onStop: () => { if (sequencer?.running) sequencer.stop(); },
});

function clockMessage(status, portName, timeStamp) {
  const source = [...instanceStore.devices.values()].find(d => d.clock === 'in');
  if (!source || !devicesForPort(instanceStore.devices, portName).includes(source.name)) return;
  clockIn.message(status, timeStamp ?? performance.now());
  if (status === 0xfa || status === 0xfc) showMIDIActivity(status === 0xfa ? 'clock start' : 'clock stop');
}

function followTempo(bpm) {
  const now = tempoOf(instanceStore);
  if (!Number.isFinite(bpm) || Math.abs(bpm - now) < 0.5) return;
  const raw = instanceStore.getTriggerAttribute('master', 'tempo');
  const name = raw && typeof raw === 'object' && raw.type === 'variable_ref' ? raw.value : null;
  if (name) window.updateTextFromUIChange('variable', name, '', bpm, { history: false });
  else if (!window.updateTextFromUIChange('master', '', 'tempo', bpm, { history: false }) && editorView
    && !instanceStore.components.triggers.master) {
    // No master section yet: one is added for the tempo
    const end = editorView.state.doc.length;
    const gap = editorView.state.doc.toString().endsWith('\n') ? '' : '\n';
    editorView.dispatch({
      changes: { from: end, insert: `${gap}\nmaster\n  tempo ${bpm}\n` },
      annotations: [uiEditAnnotation.of(true), Transaction.addToHistory.of(false)],
    });
  }
  showMIDIActivity(`clock ${bpm} bpm`);
}
let connectedMIDI = []; // input names connected now, for Preferences

function midiLabel(names, off) {
  const on = names.filter(n => !off.has(n));
  const offCount = names.length - on.length;
  if (!names.length) return '';
  if (!on.length) return `MIDI off (${offCount})`;
  return offCount ? `${on.join(', ')} (${offCount} off)` : on.join(', ');
}

// From the controller dialog: turn one input on or off
function setMIDIInputOn(name, on) {
  setInputOn(name, on);
  releaseMIDIState();
  if (midiAccess) bindMIDIInputs(midiAccess);
}

// MIDI asks the browser's permission only when someone chooses "Connect
// MIDI" in the palette. If it was granted on an earlier visit, it connects
// on its own, silently.
let midiAccess = null;

async function connectMIDI({ quiet = false } = {}) {
  if (!navigator.requestMIDIAccess) {
    if (!quiet) flashStatus('no MIDI in this browser (Chrome, Edge and Firefox have it)', 4000);
    return;
  }
  try {
    if (!midiAccess) {
      midiAccess = await navigator.requestMIDIAccess();
      midiAccess.onstatechange = (event) => {
        const port = event && event.port;
        if (port && port.type === 'input' && port.state === 'disconnected') releaseMIDIState();
        bindMIDIInputs(midiAccess);
      };
    }
    bindMIDIInputs(midiAccess);
    if (!quiet) flashStatus(midiDeviceLabel ? `MIDI: ${midiDeviceLabel}` : 'MIDI on, no device plugged in', 3500);
  } catch (err) {
    // Refused or unavailable MIDI is not a failure: the keyboard still plays
    if (!quiet) flashStatus('MIDI not allowed', 3500);
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError' || err.name === 'NotSupportedError')) return;
    console.error('MIDI access failed:', err);
  }
}

async function connectMIDIIfAllowed() {
  try {
    const status = await navigator.permissions?.query({ name: 'midi' });
    if (status?.state === 'granted') connectMIDI({ quiet: true });
  } catch (e) {
    // The browser can't say (or has no MIDI permission): wait to be asked
  }
}

// Notes from a controller before the page has had a click can't sound
// (the browser holds audio back until then). Rather than let them pile
// up and all play at once on the first click, drop them and say so.
let soundHintShown = false;
function audioAllowed() {
  return !audioContext || audioContext.state === 'running';
}
function askForClick() {
  audioContext?.resume?.().catch(() => {});
  flashStatus('click to turn sound on', 4000);
  if (soundHintShown) return;
  soundHintShown = true;
  const turnOn = () => {
    window.removeEventListener('pointerdown', turnOn, true);
    window.removeEventListener('keydown', turnOn, true);
    audioContext?.resume?.().then(() => flashStatus('sound on')).catch(() => {});
  };
  window.addEventListener('pointerdown', turnOn, true);
  window.addEventListener('keydown', turnOn, true);
}

// ============================================================================
// VIRTUAL KEYBOARD (computer keyboard as instrument)
// ============================================================================

const activeKeys = new Set();
const activeModifierScopes = new Set(); // 'key_f' | 'pad_3': held keys/pads with definitions act as modifiers

// On-screen keys with a key section are highlighted; chord keys show
// their chord under the key character
const CHORD_ABBR = {
  major: 'maj', minor: 'min', diminished: 'dim', augmented: 'aug',
  major7: 'maj7', minor7: 'm7', dominant7: '7', minor7b5: 'm7b5',
  diminished7: 'dim7', major6: '6', minor6: 'm6', major9: 'maj9', minor9: 'm9',
};

// On a phone the chord keys sit four across, as many rows as they need,
// above the piano octave (style.css reads these variables)
const NUMBER_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const CHORDS_ACROSS = 4;
function spreadChordKeys() {
  const layout = document.querySelector('#virtual-keyboard .keyboard-layout');
  const all = NUMBER_KEYS.map((k) => document.querySelector(`#virtual-keyboard .key-label[data-key="${k}"]`));
  const keys = all.filter((el) => el?.classList.contains('has-definition'));
  for (const el of all) { el?.style.removeProperty('--chord-col'); el?.style.removeProperty('--chord-row'); }
  const span = 80 / CHORDS_ACROSS;
  keys.forEach((el, i) => {
    const col = i % CHORDS_ACROSS;
    el.style.setProperty('--chord-col', `${col * span + 1} / ${(col + 1) * span + 1}`);
    el.style.setProperty('--chord-row', String(Math.floor(i / CHORDS_ACROSS) + 1));
  });
  const rows = Math.ceil(keys.length / CHORDS_ACROSS);
  // The sharps share the naturals' row and hang over their top, as on a piano
  layout?.style.setProperty('--sharp-row', String(rows + 1));
  layout?.style.setProperty('--white-row', String(rows + 1));
  layout?.style.setProperty('--key-rows', `${rows ? `repeat(${rows}, 44px) ` : ''}minmax(140px, 1fr)`);
}

function markDefinedKeys() {
  for (const el of document.querySelectorAll('.key-label[data-key]')) {
    const scope = `key_${el.dataset.key}`;
    const defined = !!instanceStore.components.triggers[scope];
    el.classList.toggle('has-definition', defined);
    const color = defined && currentSectionColors.get(`trigger:${scope}`);
    el.classList.toggle('has-section-color', !!color);
    if (color) el.style.setProperty('--sec', color.css);
    else el.style.removeProperty('--sec');
    const chord = instanceStore.getTriggerAttribute(scope, 'chord');
    const mode = instanceStore.playModeOf(scope);
    // A key with `chord IV` shows its step as the key has it (iv, ii°)
    const step = numeralNote(activeMusicalKey(), chord, octaveShift);
    const tag = step ? step.numeral : chord ? (CHORD_ABBR[chord] || chord) : (mode || '');
    if (tag) el.dataset.chord = tag;
    else delete el.dataset.chord;
    const midi = step ? step.midi : noteForKey(el.dataset.key);
    if (midi !== undefined) el.dataset.note = midiName(midi);
    el.title = step ? step.label : chord ? `chord ${chord}` : (mode === 'chord' ? 'chord all at once' : mode || '');
  }
  spreadChordKeys();
}

function midiName(midi) {
  const names = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
  return `${names[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

// The most recently pressed modifier wins (Set keeps insertion order)
function currentModifierScope() {
  if (activeModifierScopes.size === 0) return null;
  return [...activeModifierScopes].at(-1);
}

// The key in force (master `key d minor`) is the last held
// section that sets one (a key, pad or held note's section), else master's
function activeMusicalKey() {
  const held = [...activeModifierScopes];
  for (const { midiNote } of heldNotes.values()) {
    const name = midiName(midiNote);
    held.push(`note_${name.replace(/-?\d+$/, '')}`, `note_${name}`);
  }
  return currentKey((scope, attr) => instanceStore.getTriggerAttribute(scope, attr), held);
}

// A chord key (key scope with chord or play) changes what held notes sound:
// re-voice them so pressing it acts immediately, like a chord instrument
// where one hand picks the chord and the other the root
function isChordKey(key) {
  return isChordScope(`key_${key}`);
}

function revoiceHeldNotes() {
  for (const [inputId, { midiNote, velocity, instrument, chord, channel }] of [...heldNotes]) {
    startNote(inputId, midiNote, { velocity, instrument, chord, channel, revoice: true });
  }
}

// Keyboard to MIDI note mapping - chromatic layout starting from C3
const keyToNote = {
  'z': 48,  'x': 49,  'c': 50,  'v': 51,  'b': 52,  'n': 53,  'm': 54,  ',': 55,  '.': 56,  '/': 57,
  'a': 58,  's': 59,  'd': 60,  'f': 61,  'g': 62,  'h': 63,  'j': 64,  'k': 65,  'l': 66,  ';': 67,
  'q': 68,  'w': 69,  'e': 70,  'r': 71,  't': 72,  'y': 73,  'u': 74,  'i': 75,  'o': 76,  'p': 77,
  '1': 78,  '2': 79,  '3': 80,  '4': 81,  '5': 82,  '6': 83,  '7': 84,  '8': 85,  '9': 86,  '0': 87
};

// Octave shift for the computer keyboard (and the phone's one octave):
// - and = (or the ‹ › on the strip) move every key by an octave. Notes
// already held keep their pitch; their key-up still releases them.
let octaveShift = stepOctave(Number(getPref('octave')) || 0, 0);
function noteForKey(key) {
  return shiftedNote(keyToNote[key], octaveShift);
}
function shiftOctave(delta) {
  const next = stepOctave(octaveShift, delta);
  if (next === octaveShift) return false;
  octaveShift = next;
  setPref('octave', next);
  showOctave();
  markDefinedKeys();
  return true;
}
function showOctave() {
  const value = document.getElementById('octave-value');
  if (value) value.textContent = octaveLabel(octaveShift);
  const down = document.getElementById('octave-down');
  const up = document.getElementById('octave-up');
  if (down) down.disabled = stepOctave(octaveShift, -1) === octaveShift;
  if (up) up.disabled = stepOctave(octaveShift, 1) === octaveShift;
}
document.addEventListener('click', (e) => {
  const button = e.target.closest?.('#octave-down, #octave-up');
  if (button) shiftOctave(button.id === 'octave-up' ? 1 : -1);
});
window.hotmixOctave = { shift: shiftOctave, get: () => octaveShift }; // e2e handle

// A pattern's step row (src/ui/step-row.js): a step finds its line; an
// empty step writes one; the steps sounding now light up
window.addEventListener('hotmix:pattern-step', (e) => {
  const { pattern: name, cell } = e.detail;
  const pattern = instanceStore.patterns?.get(name);
  if (!editorView || !pattern) return;
  const doc = editorView.state.doc;
  if (cell.line) {
    if (cell.line > doc.lines) return;
    editorView.dispatch({ selection: { anchor: doc.line(cell.line).to }, scrollIntoView: true });
    return;
  }
  const { after, text } = newStepLine(pattern, cell.index, (n) => doc.line(n).text);
  if (after > doc.lines) return;
  const at = doc.line(after).to;
  editorView.dispatch({ changes: { from: at, insert: `\n${text}` }, selection: { anchor: at + 1 + text.length }, scrollIntoView: true });
});
window.hotmixPlayingLines = () => new Set((sequencer?.running ? sequencer.events : []).map(e => e?.line).filter(Boolean));

document.addEventListener('click', (e) => {
  if (e.target.id === 'virtual-keyboard' || e.target.closest('#virtual-keyboard')) {
    const keyboard = document.getElementById('virtual-keyboard');
    if (keyboard) keyboard.focus();
  }
});

let nextVoiceInk = 0;

// Shared by physical keys and pointer taps on the on-screen keys
function pressKey(key) {
  if (!audioEngine || activeKeys.has(key)) return false;
  const midiNote = noteForKey(key);
  if (midiNote === undefined) return false;

  activeKeys.add(key);
  const keyElement = document.querySelector(`.key-label[data-key="${key}"]`);
  if (keyElement) {
    // Each key pressed takes the next of the three inks (the ruled look
    // shows it as a bar under the key)
    keyElement.dataset.voice = String(nextVoiceInk++ % 3);
    keyElement.classList.add('active');
  }

  const keyScope = `key_${key}`;
  // A key with trigger definitions is a modifier: it plays no note but
  // its actions apply to notes played while it is held, and the variables
  // it sets apply to everything sounding until it is let go
  const isModifier = instanceStore.collectActions(keyScope).length > 0 || isChordKey(key) || !!numeralOf(keyScope)
    || instanceStore.holdsSettings(keyScope) || !!instanceStore.getTriggerAttribute(keyScope, 'key')
    || instanceStore.hasTaps(keyScope);
  if (isModifier) {
    holdModifier(keyScope, true);
    return true;
  }

  startNote(`kb-${key}`, midiNote, { velocity: 127 });
  return true;
}

function releaseKey(key, tap) {
  if (!audioEngine || keyToNote[key] === undefined) return;
  activeKeys.delete(key);

  const keyElement = document.querySelector(`.key-label[data-key="${key}"]`);
  if (keyElement) keyElement.classList.remove('active');

  if (activeModifierScopes.has(`key_${key}`)) {
    holdModifier(`key_${key}`, false);
    return;
  }

  stopNote(`kb-${key}`, tap);
}

// Keys are tracked by physical key (e.code): with Shift held, or Shift
// released before the letter, the key-up still matches its key-down
const CODE_KEYS = { Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Minus: '-', Equal: '=' };
function keyOfEvent(e) {
  const code = e.code || '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (CODE_KEYS[code]) return CODE_KEYS[code];
  return (e.key || '').toLowerCase();
}

// A fresh tab has nothing focused: a playing key there goes to the
// keyboard, so the first sound is one key press away
document.addEventListener('keydown', (e) => {
  if (e.target !== document.body || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (keyToNote[keyOfEvent(e)] === undefined) return;
  document.getElementById('virtual-keyboard')?.focus();
}, true);

document.addEventListener('keydown', (e) => {
  if (e.target.id !== 'virtual-keyboard' && !(e.target === document.body && document.activeElement?.id === 'virtual-keyboard')) return;
  // Esc leaves the keyboard for the editor (blurring stops held notes)
  if (e.key === 'Escape' && !e.repeat) {
    e.preventDefault();
    e.stopPropagation();
    if (editorView) editorView.focus();
    else e.target.blur();
    return;
  }
  // Browser shortcuts (Cmd+R, Ctrl+S...) are not notes: a Mac sends no
  // key-up while Cmd is held, so the note would stick
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const octave = OCTAVE_KEYS[keyOfEvent(e)];
  if (octave) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) shiftOctave(octave);
    return;
  }
  if (pressKey(keyOfEvent(e))) {
    e.preventDefault();
    e.stopPropagation();
  }
});

document.addEventListener('keyup', (e) => {
  const key = keyOfEvent(e);
  if (e.target.id !== 'virtual-keyboard' || keyToNote[key] === undefined) return;
  e.preventDefault();
  e.stopPropagation();
  releaseKey(key);
});

// Click/touch playing: pointer down on a key plays it until release
const pointerKeys = new Map(); // pointerId -> { key, locked, readyAt }

// A phone's first touch: audio may start only when the finger lifts
// (locked). The first strike can also spend longer than the minimum gate
// preparing a patch, so count the gate from when the start can be sent.
function pointerStrike(play) {
  const locked = !!audioContext && audioContext.state !== 'running';
  play();
  return { locked, readyAt: audioContext?.currentTime ?? 0 };
}

document.addEventListener('pointerdown', (e) => {
  const keyElement = e.target.closest('.key-label');
  if (!keyElement || !keyElement.dataset.key) return;
  e.preventDefault();
  const keyboard = document.getElementById('virtual-keyboard');
  if (keyboard) keyboard.focus();
  const key = keyElement.dataset.key;
  pointerKeys.set(e.pointerId, { key, ...pointerStrike(() => pressKey(key)) });
});

// A phone's tilt strip, while the text reads tilt (src/tilt.js)
const tiltStrip = initTiltStrip(document.getElementById('tilt-strip'), {
  set: (name, value) => audioEngine?.setControl(name, value),
});

// The phone's hear strip (shape mode): hold for c4 on the instrument
{
  const strip = document.getElementById('hear-strip');
  const HEAR = 'hear-strip';
  let strike = null;
  strip?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { strip.setPointerCapture(e.pointerId); } catch { /* a pointer the page did not see start */ }
    strip.classList.add('active');
    if (audioContext && audioContext.state !== 'running') audioContext.resume().catch(() => {});
    strike = pointerStrike(() => startNote(HEAR, 60));
  });
  for (const type of ['pointerup', 'pointercancel']) {
    strip?.addEventListener(type, () => {
      strip.classList.remove('active');
      stopNote(HEAR, type === 'pointerup' ? strike : null);
      strike = null;
    });
  }
}

// The release is booked on the note itself, never by a timer keyed on
// the pointer ID, which a browser can reuse for the next strike
document.addEventListener('pointerup', (e) => {
  const strike = pointerKeys.get(e.pointerId);
  if (!strike) return;
  pointerKeys.delete(e.pointerId);
  if (strike.locked) audioContext.resume().catch(() => {});
  releaseKey(strike.key, strike);
});

// Any tap or click lets the audio start (a phone allows it on touch end)
for (const type of ['pointerup', 'touchend', 'keydown']) {
  document.addEventListener(type, () => {
    if (audioContext && audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  }, { capture: true, passive: true });
}

document.addEventListener('pointercancel', (e) => {
  const strike = pointerKeys.get(e.pointerId);
  if (!strike) return;
  pointerKeys.delete(e.pointerId);
  releaseKey(strike.key);
});

// Leaving the playing keyboard releases the computer-keyboard notes only:
// MIDI notes and pedal-held notes play on while you reach for a slider
document.addEventListener('blur', (e) => {
  if (e.target.id === 'virtual-keyboard' && audioEngine) {
    for (const inputId of [...noteHandles.keys()]) {
      if (inputId.startsWith('kb-')) stopNote(inputId);
    }
    activeKeys.forEach(key => {
      const keyElement = document.querySelector(`.key-label[data-key="${key}"]`);
      if (keyElement) keyElement.classList.remove('active');
    });
    activeKeys.clear();
    const before = activeModifierScopes.size;
    // (computer keys only: a MIDI key section, `key c1`, ends in a digit
    // and stays held, like the MIDI notes)
    for (const scope of [...activeModifierScopes]) {
      if (!scope.startsWith('key_') || MIDI_KEY_SCOPE.test(scope)) continue;
      // (a latched chord stays until its key is pressed again)
      if (isLatch(scope) && !numeralOf(scope)) continue;
      activeModifierScopes.delete(scope);
      markLatched(scope, false);
      stopNote(`step-${scope}`);
    }
    // A MIDI note still held gives up a chord let go of here
    if (activeModifierScopes.size < before) {
      instanceStore.setHeldScopes(activeModifierScopes);
      liftChord();
    }
  }
}, true);

// ============================================================================
// EDITOR INTEGRATION
// ============================================================================

let cursorSyncTimer = null;

function onDocChanged(update) {
  sequencer?.changed();
  scheduleStatus();
  const fromPanel = update.transactions.some(tr => tr.annotation(uiEditAnnotation));
  if (fromPanel) {
    // Value edit from a panel control: update store + audio immediately,
    // never rebuild the panel (the control being dragged must survive)
    syncStoreFromText();
  } else {
    scheduleSync();
  }
}

function onCursorLine(lineNumber, update) {
  palette?.refresh();
  writeBar?.refresh();
  const fromPanel = update.transactions.some(tr => tr.annotation(uiEditAnnotation));
  if (fromPanel) return;
  if (update.docChanged) return; // scheduleSync's full sync rebuilds the panel
  sequencer?.select(lineNumber);

  // Don't regenerate the panel out from under an active control
  const activeEl = document.activeElement;
  if (activeEl && (activeEl.type === 'range' || activeEl.tagName === 'INPUT')) return;

  if (cursorSyncTimer) clearTimeout(cursorSyncTimer);
  cursorSyncTimer = setTimeout(() => {
    cursorSyncTimer = null;
    updateFocusedPanel();
  }, 100);
}

function focusVirtualKeyboard() {
  const keyboard = document.getElementById('virtual-keyboard');
  if (keyboard) keyboard.focus();
  return true;
}

// ============================================================================
// RECORDING (master output -> compressed file or WAV, src/recording.js)
// ============================================================================

let recording = null; // { take, pcm, started, clock }

async function startRecording() {
  if (recording) {
    flashStatus('already recording');
    return;
  }
  if (!audioEngine?.recordDestination || typeof MediaRecorder !== 'function') {
    flashStatus('this browser can\'t record', 3500);
    return;
  }
  audioContext.resume?.().catch(() => {});
  const take = startTake(new MediaRecorder(audioEngine.recordDestination.stream));
  recording = { take, pcm: null, started: performance.now(), clock: null };
  const current = recording;
  startPcmCapture(audioContext, audioEngine.masterGain).then((pcm) => {
    if (recording === current) current.pcm = pcm;
    else return pcm?.stop({ discard: true }); // stopped before the capture was ready
  }).catch(() => {});
  const tick = () => holdStatus(`recording ${formatElapsed(performance.now() - current.started)}`, {
    label: 'stop', run: () => askRecordingFormat(),
  });
  tick();
  recording.clock = setInterval(tick, 500);
}

/** The stop button: compressed or WAV (Esc keeps recording) */
function askRecordingFormat() {
  if (!recording) return;
  const ext = recordingExtension(recording.take.mimeType);
  chooseInPalette('Stop recording and save as', [
    { name: `Compressed (.${ext})`, description: 'A small file, for listening and sending', run: () => stopRecording('compressed') },
    { name: 'WAV', description: 'Full quality, for editing in another app (a larger file)', run: () => stopRecording('wav') },
  ]);
}

async function stopRecording(format = 'compressed') {
  if (!recording) {
    flashStatus('not recording');
    return;
  }
  const { take, pcm, clock } = recording;
  recording = null;
  clearInterval(clock);
  clearHeldStatus();
  const stem = recordingStem();
  const file = await take.stop(format, pcm);
  if (!file) {
    flashStatus('no audio captured', 3500);
    return;
  }
  const ext = recordingExtension(file.type);
  downloadBlob(file, `${stem}.${ext}`);
  if (format === 'wav' && ext !== 'wav') flashStatus(`WAV unavailable · saved .${ext}`, 3500);
  else flashStatus('recording saved');
}

// ============================================================================
// INSTRUMENT LIBRARY (fast save and switch) + STARTERS
// ============================================================================
// "Save Instrument" stores the document under a name; "Open
// Instrument: <name>" switches. Switching away saves the current named
// instrument first, so flipping between instruments never loses edits.

const library = createLibrary(undefined, { release: RELEASE });
let paletteCommands = null; // the palette's live list; instrument entries are refreshed in place

// The text last saved to or opened from a file: no unsaved dot while it's unchanged
let fileText = null;

// The open instrument's name: its text's name line (src/doc-name.js)
function currentName() {
  return readName(getDocumentText());
}

function showInstrumentName() {
  refreshStatus();
}

// Unsaved: a named instrument whose text differs from its saved copy, or
// unnamed work that isn't just the seed or a starter. The header and the
// tab follow the name line as it's typed.
function refreshStatus() {
  const text = getDocumentText();
  const name = readName(text);
  document.title = name ? `${name} · HOT MIX` : 'HOT MIX';
  const dirty = name && library.has(name)
    ? library.get(name) !== text
    : text.trim() !== '' && !replaceableTexts().includes(text);
  setInstrumentStatus(name, dirty && text !== fileText);
}

// Naming writes the name line, as one undoable edit
function setNameLine(view, name) {
  const change = nameChange(view.state.doc.toString(), name);
  if (change) view.dispatch({ changes: change });
}

let statusTimer = null;
function scheduleStatus() {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(refreshStatus, 200);
}

// Replacing the document starts a fresh undo history: the change isn't
// recorded, and CodeMirror drops history it can't map through a whole-
// document replacement. (Otherwise Cmd-Z after a switch brings back the
// last instrument's text under the new one's name.)
function replaceDocument(view, text) {
  // A steady note carries on, on the instrument that opens
  const carried = steady.notes().map(inputId => heldNotes.get(inputId)?.midiNote).filter(n => n !== undefined);
  stopAllNotes();
  sequencer?.reset();
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    annotations: Transaction.addToHistory.of(false),
  });
  if (carried.length) {
    flushSync();
    steady.carry(carried);
  }
}

function saveInstrument(view, { askName = false } = {}) {
  const current = readName(view.state.doc.toString());
  if (!askName && current) {
    storeInstrument(view, current);
    return true;
  }
  // Naming happens in the palette. A name that's already taken (by
  // another instrument) asks once more before it is replaced.
  let replacing = null;
  askInPalette({
    prompt: askName ? 'Save a copy as' : 'Save instrument as',
    value: current || '',
    placeholder: 'a name for this instrument',
    hint: 'Enter saves · Esc cancels',
    onSubmit: (text) => {
      const name = text.trim();
      if (!name) return 'Type a name first.';
      if (library.has(name) && name !== current && replacing !== name) {
        replacing = name;
        return `"${name}" is already saved. Enter again to replace it.`;
      }
      storeInstrument(view, name);
    },
  });
  return true;
}

// Renaming writes the name line; a saved instrument moves with it
function renameInstrument(view) {
  const before = readName(view.state.doc.toString());
  let replacing = null;
  askInPalette({
    prompt: 'Rename instrument',
    value: before || '',
    placeholder: 'a name for this instrument',
    hint: 'Enter renames · Esc cancels',
    onSubmit: (text) => {
      const name = text.trim();
      if (!name) return 'Type a name first.';
      if (name === before) return;
      const saved = before && library.has(before);
      if (saved && library.has(name) && replacing !== name) {
        replacing = name;
        return `"${name}" is already saved. Enter again to replace it.`;
      }
      setNameLine(view, name);
      if (saved) {
        if (!library.save(name, view.state.doc.toString())) {
          showNotice(`Couldn't save "${name}": the browser's storage refused it.`);
          return;
        }
        library.remove(before);
        refreshInstrumentCommands();
      }
      showInstrumentName();
      flashStatus(`renamed ${name}`);
    },
  });
  return true;
}

function storeInstrument(view, name) {
  setNameLine(view, name);
  if (!library.save(name, view.state.doc.toString())) {
    showNotice(`Couldn't save "${name}": the browser's storage refused it.`);
    return;
  }
  showInstrumentName();
  refreshInstrumentCommands();
  flashStatus('saved');
}

// Text that is never worth keeping: it can be opened again any time
const replaceableTexts = () => [SEED_DOCUMENT, ...PRESETS.map(p => p.doc)];

/**
 * Put another document in the editor without losing the one there: a
 * named instrument is saved first; unnamed work is kept in the library as
 * "untitled, <date>". Says so under the editor, with one click back.
 * `name` is the instrument being opened (null for a share link, starter or
 * the seed). `opened` describes it for the notice.
 */
function switchTo(view, name, text, { opened = null } = {}) {
  const prevText = view.state.doc.toString();
  const prevName = readName(prevText);
  if (prevText === text) return true;

  let kept = null;
  if (prevName && library.has(prevName)) {
    library.save(prevName, prevText);
    kept = { name: prevName, named: true, created: false };
  } else {
    const result = library.keepUnnamed(prevText, { skip: replaceableTexts() });
    if (result?.failed) {
      showNotice('Your work couldn\'t be kept (the browser\'s storage is full), so it was not replaced. Save or copy it first.');
      return true;
    }
    if (result) kept = { ...result, named: false, original: prevText };
  }

  rewind.record(prevText, { name: prevName, release: RELEASE, reason: 'replaced' });
  replaceDocument(view, text);
  rewind.record(text, { name: readName(text) ?? name, release: RELEASE, reason: 'opened' });
  sayMissingSamples(text);
  showInstrumentName();
  refreshInstrumentCommands();

  const parts = [];
  if (opened) parts.push(`Opened ${opened}.`);
  if (kept && !kept.named) parts.push(`Yours is kept as "${kept.name}".`);
  if (parts.length && kept) {
    showNotice(parts.join(' '), { actions: [{ label: 'go back', run: () => goBack(view, kept, text) }] });
  } else if (parts.length) {
    hideNotice();
    flashStatus(`opened ${opened}`, 3000);
  } else {
    hideNotice();
  }
  return true;
}

// A document naming sounds this browser hasn't got (a shared link carries
// the text only): say so, and how to hear them
function sayMissingSamples(text) {
  if (!usesSamples(text)) return;
  restoreSamples().then(() => supplyFromPacks(text)).then(() => {
    const missing = missingSamples(text);
    if (!missing.length) return;
    const names = missing.map(m => `"${m.replace(/\s*#[0-9a-f]+$/i, '')}"`);
    flashStatus(names.length === 1
      ? `the sound ${names[0]} isn't included: drop the same file, or the pack it came from, on the page to hear it`
      : `${names.length} sounds aren't included (${names.slice(0, 2).join(', ')}${names.length > 2 ? '…' : ''}): drop the same files, or the pack they came from, on the page to hear them`, 8000);
  });
}

// A sound file dropped on the page: kept in this browser and written into
// the document as a sample (or, if the document already names it, it can
// now be heard)
async function addSampleFile(file) {
  if (!editorView) return;
  const before = missingSamples(editorView.state.doc.toString()).length;
  let added;
  try {
    added = await importAudioFile(file);
  } catch (e) {
    console.warn('Sample unreadable:', e);
    flashStatus(`"${file.name}" couldn't be read as sound`, 4000);
    return;
  }
  const text = editorView.state.doc.toString();
  if (missingSamples(text).length < before) {
    flashStatus(`"${added.name}" is in this browser now`, 4000);
    return;
  }
  writeSample(added);
}

const nameTaken = (text) => (n) => instanceStore.nameRegistry?.has?.(n) || new RegExp(`^\\s*\\S+[ \\t]+${n}[ \\t]*$`, 'm').test(text);

function writeAtEnd(block) {
  const place = insertBlockAt(editorView.state.doc.toString(), Infinity, block);
  editorView.dispatch({ changes: { from: place.from, insert: place.insert }, selection: { anchor: place.caret }, scrollIntoView: true });
}

function writeSample(added) {
  const name = sampleNameFor(added.name, nameTaken(editorView.state.doc.toString()));
  writeAtEnd(sampleBlock(name, added.name, added.id));
  flashStatus(`added "${added.name}" as sample ${name}: c4 plays it as recorded`, 5000);
}

// ============================================================================
// SAMPLE PACKS (a zip or folder of sounds, kept to pick from; src/engine/packs.js)
// ============================================================================

// A pack to keep: its name, and a way to read its files
async function loadPack(name, readFiles) {
  const say = (text, ms) => { flashStatus(text, ms); sayInSamples(text); };
  say(`loading ${name}…`, 60000);
  try {
    const missing = missingSamples(getDocumentText()).length;
    let last = 0;
    const kept = await keepPack(name, await readFiles(), {
      progress: (n, of) => {
        if (Date.now() - last < 200) return;
        last = Date.now();
        say(`loading ${name}: ${n} of ${of}`, 60000);
      },
    });
    // Ask the browser not to clear them when space runs low
    navigator.storage?.persist?.().catch(() => {});
    await restoreSamples();
    const supplied = missing ? await supplyFromPacks(getDocumentText()) : 0;
    const { pack, skipped, unreadable, already } = kept;
    const parts = [already ? `${pack.name} is already here` : `${pack.name}: ${pack.sounds.length} sound${pack.sounds.length === 1 ? '' : 's'}`];
    if (skipped) parts.push(`${skipped} other file${skipped === 1 ? '' : 's'} left out`);
    if (unreadable) parts.push(`${unreadable} couldn't be read`);
    if (supplied) parts.push(`${supplied} this document was missing can be heard now`);
    openSamplesDialog();
    refreshSamplesDialog(pack.id);
    say(parts.join(', '), 6000);
  } catch (e) {
    if (!(e instanceof PackError)) console.warn('Pack unreadable:', e);
    say(e instanceof PackError ? e.message : `"${name}" couldn't be read`, 8000);
  }
}

// A zip or folder is an instrument with its sounds, or a pack
async function loadFiles(name, readFiles) {
  const reading = readFiles();
  const instrument = await reading.then(instrumentAmong, () => null); // (loadPack says what's wrong)
  if (!instrument) { await loadPack(name, () => reading); return; }
  flashStatus(`opening ${name}…`, 60000);
  await restoreSamples();
  const opened = await openInstrument(instrument);
  if (opened.error) flashStatus(opened.error, 4000);
  else {
    flashStatus(`opened ${name}`);
    await openText(opened.text, opened.name);
  }
}

const loadZip = (file) => loadFiles(file.name.replace(/\.(zip|hotz)$/i, ''), () => filesInZip(file));

function choosePack({ folder = false } = {}) {
  const input = document.createElement('input');
  input.type = 'file';
  if (folder) input.webkitdirectory = true;
  else input.accept = `.zip,${ZIP_EXTENSION}`;
  input.addEventListener('change', () => {
    const files = [...(input.files || [])];
    if (!files.length) return;
    if (!folder) { loadZip(files[0]); return; }
    const top = files[0].webkitRelativePath.split('/')[0] || 'folder';
    loadFiles(top, async () => filesInFolder(files.map(file => ({ path: file.webkitRelativePath || file.name, file }))));
  });
  input.click();
}

// Every file under a dropped folder
async function filesUnder(entry, path = entry.name) {
  if (entry.isFile) return [{ path, file: await new Promise((resolve, reject) => entry.file(resolve, reject)) }];
  const reader = entry.createReader();
  const inside = [];
  // (a folder is read some at a time, until there are none left)
  for (;;) {
    const some = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!some.length) break;
    inside.push(...some);
  }
  const lists = [];
  for (const e of inside) lists.push(await filesUnder(e, `${path}/${e.name}`));
  return lists.flat();
}

// What was dropped: a folder or zips to keep as packs, several sounds as
// one pack, one sound as a sample, or an instrument to open
async function takeDropped(files, entries) {
  const folders = entries.filter(e => e?.isDirectory);
  const zips = files.filter(isZipFile);
  if (folders.length || zips.length) {
    for (const folder of folders) await loadFiles(folder.name, async () => filesInFolder(await filesUnder(folder)));
    for (const zip of zips) await loadZip(zip);
    return;
  }
  const sounds = files.filter(isAudioFile);
  if (sounds.length > 1) await loadPack('dropped sounds', () => filesInFolder(sounds.map(file => ({ path: file.name, file }))));
  else if (sounds.length) addSampleFile(sounds[0]);
  else openFile(files[0]);
}

// Hear a pack sound without changing the document
let hearing = null;
let hearingTurn = 0;
function quietSound() {
  hearingTurn++;
  try { hearing?.stop(); } catch (e) { /* it had ended */ }
  hearing = null;
}

async function playSound(sound) {
  quietSound();
  const turn = hearingTurn;
  if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
  let entry;
  try {
    entry = await hearSound(sound);
  } catch (e) {
    throw e instanceof PackError ? e : new Error("this browser can't play that sound");
  }
  if (turn !== hearingTurn || !entry.data.length) return;
  const buffer = audioContext.createBuffer(1, entry.data.length, entry.rate);
  buffer.getChannelData(0).set(entry.data);
  const source = audioContext.createBufferSource();
  const level = audioContext.createGain();
  level.gain.value = 0.7;
  source.buffer = buffer;
  source.connect(level).connect(audioContext.destination);
  source.start();
  hearing = source;
}

// (a sound the browser can't decode can't be added either)
async function soundToUse(sound) {
  try {
    return await useSound(sound);
  } catch (e) {
    throw e instanceof PackError ? e : new Error(`this browser can't play ${sound.path}, so nothing was added`);
  }
}

const noteTaken = (note) => instanceStore.getTriggersByType('note').includes(`note_${note}`);

async function addKit(sounds) {
  const ready = [];
  for (const sound of sounds) ready.push(await soundToUse(sound));
  const text = getDocumentText();
  const triggers = instanceStore.components.triggers;
  const { lines, notes } = kitLines(ready, {
    takenName: nameTaken(text),
    takenNote: noteTaken,
    alone: !Object.keys(instanceStore.components.global.oscillators || {}).length && !instanceStore.getTriggerAttribute('master', 'instrument'),
    chords: ![undefined, null, 'none'].includes(instanceStore.getTriggerAttribute('master', 'chord')),
    arps: !!triggers.arp || !!triggers.play,
  });
  writeAtEnd(lines);
  flashStatus(`added ${notes.length} sound${notes.length === 1 ? '' : 's'} as a kit: ${notes[0]}${notes.length > 1 ? ` to ${notes.at(-1)}` : ''}`, 6000);
}

// One click back to the work a switch replaced. The document it replaced
// is kept in turn only if it was changed since it was opened.
function goBack(view, kept, openedText) {
  const text = library.get(kept.name);
  if (text === null) return;
  const nowText = view.state.doc.toString();
  const nowName = readName(nowText);
  if (nowName && library.has(nowName) && nowName !== kept.name) library.save(nowName, nowText);
  else if (nowText !== openedText) library.keepUnnamed(nowText, { skip: replaceableTexts() });

  // Back to exactly where it was: work kept only for the switch leaves the
  // library again (with the name line it was given)
  let back = text;
  if (!kept.named && kept.created) {
    library.remove(kept.name);
    back = kept.original ?? text;
  }
  replaceDocument(view, back);
  showInstrumentName();
  refreshInstrumentCommands();
}

// A `#doc=` link: open it as its own unnamed instrument and take it out of
// the address bar, so a reload or a later save can't bring it back over
// the user's work
async function openShareLink(view) {
  const payload = sharePayload(location.hash);
  if (payload === null) return;
  const flags = shareFlags(location.hash);
  const upgrade = flags.has('upgrade');
  // (`&example`: "open in HOT MIX" under an example in the docs)
  const what = flags.has('example') ? 'the example from the docs' : 'a shared instrument';
  history.replaceState(null, '', location.pathname + location.search);
  let text = null;
  try {
    text = await decodeShare(payload);
  } catch (e) {
    console.warn('Share link unreadable:', e);
  }
  if (!text || !text.trim()) {
    showNotice('That share link couldn\'t be read (it may have been cut short). Your work is unchanged.');
    return;
  }
  // It opens at once, since that is what the click asked for. Unsaved work
  // is kept first, and the notice has the way back to it (switchTo).
  await openPinned(view, text, { what, payload, upgrade });
}

/**
 * A document from outside (a link or a file) opens in the release that
 * wrote it, if that is an earlier one still kept (src/release.js);
 * `upgrade` opens it here anyway. Returns once it's open here, or the page
 * is on its way to the other release.
 */
async function openPinned(view, stamped, { what, payload = null, upgrade = false, after = null }) {
  const { release, text } = readStamp(stamped);
  const place = upgrade ? { action: 'here' } : placeFor(release, running);
  if (place.action === 'older' && await releaseIsLive(place.url)) {
    const carried = payload ?? await encodeShare(stamped);
    location.assign(`${place.url}#doc=${carried}`);
    return;
  }
  switchTo(view, null, text, { opened: what });
  after?.();
  if (place.action === 'older' || place.action === 'missing') {
    showNotice(`Opened ${what}, written with release ${release}, in release ${RELEASE}; it may sound different.`, {
      actions: place.action === 'older' ? [{ label: `open in release ${release}`, run: () => openInRelease(place.url, stamped) }] : [],
    });
  } else if (place.action === 'newer') {
    showNotice(`Opened ${what} written with release ${release}, in release ${RELEASE}, an earlier one.`, {
      actions: [{ label: 'open in the current release', run: () => openInRelease(place.url, stamped, { upgrade: true }) }],
    });
  } else if (upgrade && release !== null && release !== RELEASE) {
    showNotice(`Opened ${what}, written with release ${release}, in release ${RELEASE}.`);
  } else if (document.getElementById('doc-notice')?.hidden !== false) {
    // An earlier release's page says what it is, unless the open said more
    sayArchivedRelease();
  }
}

/** Whether an earlier release is served (its page answers) */
async function releaseIsLive(url) {
  try {
    const response = await fetch(`${url}index.html`, { method: 'HEAD', cache: 'no-store' });
    return response.ok;
  } catch (e) {
    return false;
  }
}

/** Go to another release's page with a document */
async function openInRelease(url, stamped, { upgrade = false } = {}) {
  const { release, text } = readStamp(stamped);
  location.assign(`${url}#doc=${await encodeShare(stampDocument(text, release ?? RELEASE))}${upgrade ? '&upgrade' : ''}`);
}

/**
 * Rewind: choose an earlier state of the document (src/rewind.js). The
 * state now is kept first, and the rewind is one edit, so Cmd/Ctrl-Z
 * takes it back too.
 */
function openRewind(view) {
  const now = view.state.doc.toString();
  const states = rewind.list().filter(entry => entry.text !== now);
  if (!states.length) {
    flashStatus('nothing to rewind to yet', 3000);
    return true;
  }
  chooseInPalette('Rewind to', states.map(entry => ({
    name: rewindLabel(entry),
    description: rewindDescription(entry),
    run: () => {
      rewind.record(view.state.doc.toString(), rewindMeta('rewound'));
      setDocumentText(entry.text);
      flashStatus(`rewound to ${rewindLabel(entry)}`, 3000);
    },
  })));
  return true;
}

/** An earlier release kept at v/<n>/ says so, with a way to the current one */
function sayArchivedRelease() {
  if (!running.archived) return;
  showNotice(`This is release ${RELEASE}, kept for instruments written with it.`, {
    actions: [{
      label: 'open in the current release',
      run: () => openInRelease(running.root, stampDocument(getDocumentText()), { upgrade: true }),
    }],
  });
}

/**
 * A document already in this browser (the working one, or a library
 * instrument) saved by an earlier release opens here, with a way to the
 * release that wrote it
 */
function offerEarlierRelease(release, what) {
  const place = placeFor(release, running);
  if (place.action !== 'older') return;
  showNotice(`${what} was last saved with release ${release}; this is release ${RELEASE}.`, {
    actions: [{ label: `open in release ${release}`, run: () => openInRelease(place.url, stampDocument(getDocumentText(), release)) }],
  });
}

function refreshInstrumentCommands() {
  if (!paletteCommands) return;
  for (let i = paletteCommands.length - 1; i >= 0; i--) {
    if (paletteCommands[i].instrument) paletteCommands.splice(i, 1);
  }
  for (const name of library.names()) {
    paletteCommands.push({
      instrument: true,
      name: `Open Instrument: ${name}`,
      description: 'Switch to this saved instrument (the current one is saved first)',
      run: (view) => {
        switchTo(view, name, library.get(name) ?? '');
        offerEarlierRelease(library.releaseOf(name), `"${name}"`);
      },
    });
    paletteCommands.push({
      instrument: true,
      name: `Delete Instrument: ${name}`,
      description: 'Remove this instrument from the library (the open document stays)',
      run: () => chooseInPalette(`Delete "${name}"?`, [
        {
          name: `Delete "${name}"`,
          description: 'Remove it from your library (this can\'t be undone)',
          run: () => {
            library.remove(name);
            showInstrumentName();
            refreshInstrumentCommands();
            flashStatus('deleted');
          },
        },
        { name: 'Keep it', description: 'Leave the library as it is', run: () => {} },
      ]),
    });
  }
}

// ============================================================================
// FILES (save to and open from a .hot file; src/instrument-file.js)
// ============================================================================

function saveToFile(view) {
  const file = fileNameFor(readName(view.state.doc.toString()));
  // The file's first line records the release it was written with
  fileText = view.state.doc.toString();
  downloadBlob(new Blob([stampDocument(fileText)], { type: 'text/plain' }), file);
  if (sampleFiles(fileText).length) flashStatus(`saved ${file}, without its sounds: Save with Sounds puts them in`, 5000);
  else flashStatus(`saved ${file}`);
  refreshStatus();
  return true;
}

// The text and the sounds it uses, in one file (src/instrument-zip.js)
async function saveWithSounds(view) {
  const text = view.state.doc.toString();
  if (!sampleFiles(text).length) { saveToFile(view); return; }
  await restoreSamples();
  const { blob, file, sounds, missing } = await zipInstrument(readName(text), text, stampDocument(text));
  if (!sounds) {
    flashStatus("nothing saved: none of this instrument's sounds are in this browser", 6000);
    return;
  }
  fileText = text;
  downloadBlob(blob, file);
  const names = missing.map(m => `"${parseFileValue(m).name}"`);
  flashStatus(`saved ${file} with ${sounds} sound${sounds === 1 ? '' : 's'}${missing.length
    ? `, but not ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}, which this browser hasn't got` : ''}`, missing.length ? 10000 : 4000);
  refreshStatus();
}

async function openFile(file) {
  if (!editorView || !file) return;
  if (isZipFile(file)) { loadZip(file); return; }
  const first = new Uint8Array(await file.slice(0, 1).arrayBuffer())[0];
  if (isSysexFile(file.name, first)) {
    openDx7File(file);
    return;
  }
  const result = await readInstrumentFile(file);
  if (result.error) {
    flashStatus(result.error, 4000);
    return;
  }
  await openText(result.text, file.name);
}

async function openText(text, fileName) {
  // A file without a name line is named after the file, in its text
  const named = readName(text) ? text : writeName(text, nameFromFileName(fileName));
  await openPinned(editorView, named, {
    what: `"${fileName}"`,
    after: () => {
      fileText = readStamp(named).text;
      showInstrumentName();
    },
  });
}

// Cmd/Ctrl-S saves to a .hot file and Cmd/Ctrl-O opens one, wherever the
// focus is (the browser's own save and open would take the page)
function wireFileKeys() {
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    const key = e.key.toLowerCase();
    if (key !== 's' && key !== 'o') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (key === 's') { if (editorView) saveToFile(editorView); }
    else chooseFile();
  }, true);
}

// Put the cursor at the start of a line (0-based) and show it
function goToDocumentLine(index) {
  if (!editorView) return;
  const doc = editorView.state.doc;
  const line = doc.line(Math.min(doc.lines, Math.max(1, index + 1)));
  editorView.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
  editorView.focus();
}

function chooseFile(accept = `${FILE_ACCEPT},.syx,.zip,${ZIP_EXTENSION}`) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.hidden = true;
  input.addEventListener('change', () => openFile(input.files?.[0]));
  input.click();
}

// A DX7 patch (.syx, src/dx7.js): one voice opens as a document; from a
// bank of 32, the palette asks which
async function openDx7File(file) {
  const read = file.size > 64 * 1024
    ? { error: 'too big to be a DX7 patch' }
    : readSysex(new Uint8Array(await file.arrayBuffer()));
  if (read.error) {
    flashStatus(`${file.name}: ${read.error}`, 4000);
    return;
  }
  const open = (voice) => {
    const text = writeName(voiceToDocument(voice, { source: file.name }), voice.name || nameFromFileName(file.name));
    switchTo(editorView, null, text, { opened: `the DX7 voice "${voice.name || file.name}"` });
  };
  if (read.voices.length === 1) {
    open(read.voices[0]);
    return;
  }
  chooseInPalette(`Open which voice of ${file.name}?`, read.voices.map((voice, i) => ({
    name: `${i + 1}. ${voice.name || 'untitled'}`,
    description: `DX7 algorithm ${voice.algorithm}`,
    run: () => open(voice),
  })));
}

// Drop a file anywhere on the page to open it (capture: the editor would
// otherwise paste its text in at the drop point)
function wireFileDrop() {
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  let depth = 0;
  const root = document.documentElement;
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    root.classList.add('file-over');
  }, true);
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) root.classList.remove('file-over');
  }, true);
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  }, true);
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    depth = 0;
    root.classList.remove('file-over');
    // (both are gone once this event is over, so they're read now)
    const files = [...(e.dataTransfer.files || [])];
    const entries = [...(e.dataTransfer.items || [])].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
    takeDropped(files, entries).catch(err => {
      console.warn('Drop unreadable:', err);
      flashStatus("that couldn't be read", 4000);
    });
  }, true);
}

// ============================================================================
// REMIX (take sections from another instrument; src/remix.js)
// ============================================================================

// Another instrument open beside this one: { name, text }. Its sections
// are listed in the component palette and in the commands.
let remixSource = null;

function setRemixSource(source) {
  remixSource = source && source.text?.trim() ? source : null;
  palette?.setSource(remixSource);
  refreshRemixCommands();
  if (remixSource) {
    const count = sectionsOf(remixSource.text).length;
    flashStatus(`${remixSource.name} is open beside yours: take any of its ${count} sections from the palette`, 5000);
  }
}

// One section (and what it names) into the document, as one undo step
function takePiece(key, where = {}) {
  if (!editorView || !remixSource) return;
  const text = editorView.state.doc.toString();
  const out = takeSection(text, remixSource, key, where.head === undefined && !Number.isFinite(where.at)
    ? { head: editorView.state.selection.main.head } : where);
  if (!out) return;
  if (out.text === text) {
    flashStatus(`${key} is here already`, 3000);
    return;
  }
  editorView.dispatch({
    changes: lineChanges(text, out.text),
    selection: out.caret != null ? { anchor: out.caret } : undefined,
    scrollIntoView: true,
    userEvent: 'input.complete',
  });
  editorView.focus();
  const said = [`took ${key}`];
  if (out.added.length > 1) said.push(`with ${out.added.slice(1).join(', ')}`);
  if (out.renamed.length) said.push(`(${out.renamed.map(([a, b]) => `${a} is ${b}`).join(', ')})`);
  if (out.replaced.length) said.push(`replacing your ${out.replaced.join(', ')}`);
  flashStatus(said.join(' '), 5000);
}

function refreshRemixCommands() {
  if (!paletteCommands) return;
  for (let i = paletteCommands.length - 1; i >= 0; i--) {
    if (paletteCommands[i].remix) paletteCommands.splice(i, 1);
  }
  if (!remixSource) return;
  for (const section of sectionsOf(remixSource.text)) {
    paletteCommands.push({
      remix: true,
      name: `Take From ${remixSource.name}: ${section.label}`,
      description: 'Add this section, with what it names, after the block the cursor is in',
      run: () => takePiece(section.key),
    });
  }
  paletteCommands.push({
    remix: true,
    name: `Close ${remixSource.name}`,
    description: 'Put the instrument you are taking pieces from away',
    run: () => setRemixSource(null),
  });
}

async function takePiecesFromLink(link) {
  const payload = sharePayload(String(link).replace(/^[^#]*/, '')) ?? (/^z\./.test(link) ? link : null);
  let text = null;
  try {
    if (payload !== null) text = await decodeShare(payload);
  } catch (e) { /* said below */ }
  if (!text || !text.trim()) {
    flashStatus('that isn\'t a HOT MIX share link (or it was cut short)', 4000);
    return;
  }
  setRemixSource({ name: 'a shared link', text });
}

function chooseRemixFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = FILE_ACCEPT;
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const result = await readInstrumentFile(file);
    if (result.error) { flashStatus(result.error, 4000); return; }
    setRemixSource({ name: sourceNameFromFile(file.name), text: result.text });
  });
  input.click();
}

function remixCommands() {
  return [
    {
      name: 'Take Pieces From a File…',
      description: 'Open another instrument beside this one and take sections from it',
      run: () => chooseRemixFile(),
    },
    {
      name: 'Take Pieces From a Link…',
      description: 'Paste a share link: its sections are listed in the palette to take',
      run: () => askInPalette({
        prompt: 'Take pieces from',
        value: '',
        placeholder: 'paste a share link',
        hint: 'Enter opens it beside yours · Esc cancels',
        onSubmit: (text) => {
          if (!text.trim()) return 'Paste a link first.';
          takePiecesFromLink(text.trim());
        },
      }),
    },
    {
      name: 'Take Pieces From a Saved Instrument…',
      description: 'Open one of your saved instruments beside this one',
      run: () => {
        const names = library.names();
        if (!names.length) { flashStatus('no saved instruments yet', 3000); return; }
        chooseInPalette('Take pieces from', names.map(name => ({
          name,
          description: 'Open it beside this one',
          run: () => setRemixSource({ name, text: library.get(name) ?? '' }),
        })));
      },
    },
  ];
}

function libraryCommands() {
  return [
    {
      name: 'Save Instrument',
      description: 'Save this document to your instrument library in this browser',
      run: (view) => saveInstrument(view),
    },
    {
      name: 'Save Instrument As…',
      description: 'Save a copy under a new name',
      run: (view) => saveInstrument(view, { askName: true }),
    },
    {
      name: 'Rename Instrument…',
      description: 'Change the name line at the top; a saved instrument moves to the new name',
      run: (view) => renameInstrument(view),
    },
    {
      name: 'Rewind…',
      description: 'Go back to an earlier state of your instrument, from this or an earlier session',
      run: (view) => openRewind(view),
    },
    {
      name: 'Save to File',
      description: `Download this instrument as a ${FILE_EXTENSION} file, plain text (Cmd/Ctrl-S)`,
      run: (view) => saveToFile(view),
    },
    {
      name: 'Save with Sounds',
      description: `Download this instrument and the sounds it uses as one ${ZIP_EXTENSION} file, to open anywhere`,
      run: (view) => { saveWithSounds(view).catch((e) => { console.warn('Not saved:', e); flashStatus("that couldn't be saved", 4000); }); },
    },
    {
      name: 'Open File…',
      description: `Open a ${FILE_EXTENSION} (or older .mix) or .txt file (Cmd/Ctrl-O; or drop one on the page; drop a sound file to add it as a sample)`,
      run: () => chooseFile(),
    },
    {
      name: 'Open DX7 Patch…',
      description: 'Open a DX7 voice or bank (.syx, as Dexed and the FM-1 save them) as oscillators driving each other (or drop one on the page)',
      run: () => chooseFile('.syx'),
    },
    ...PRESETS.map(preset => ({
      name: `Open Starter: ${preset.name}`,
      description: preset.description,
      run: (view) => switchTo(view, null, preset.doc, { opened: `the ${preset.name} starter` }),
    })),
  ];
}

// ============================================================================
// PREFERENCES (src/prefs.js holds them; src/ui/preferences.js shows them)
// ============================================================================

// A choice made in the Preferences dialog, applied where it lives
function choosePreference(id, value) {
  if (id === 'night') setNight(value === null ? null : value === 'on');
  else if (id === 'topbar') { layout.topbar = value; applyLayout(); }
  else if (id === 'fontSize' && editorView) changeFontSize(editorView, value);
  else if (id === 'lineHeight' && editorView) changeLineHeight(editorView, value / 10);
  else if (id === 'octave') shiftOctave(value);
  else if (id === 'autosave') setAutosave(value);
  else if (id === 'panelScrollsText') setPref('panelScrollsText', !!value);
  else if (id.startsWith('midi:')) setMIDIInputOn(id.slice(5), value);
  else if (id.startsWith('pads:')) saveLearnedPads(id.slice(5), []);
  else if (id.startsWith('knobs:')) { saveLearnedKnobs(id.slice(6), null); refreshController(); }
  else if (id.startsWith('learned:')) {
    updatePref('controllerLearned', (all) => { const next = { ...all }; delete next[id.slice(8)]; return next; });
    refreshController();
  }
}

// The panel-click preference: a click on a card or control scrolls the
// text to its line and flashes it, without moving the cursor or focus
function wirePanelScrollsText() {
  const container = document.getElementById('oscillators-container');
  container?.addEventListener('click', (e) => {
    if (!editorView || !getPref('panelScrollsText')) return;
    if (!editorView.dom.offsetParent) return; // the text isn't showing
    const line = panelLine(getSourceMap(), panelQuery(e.target));
    if (line) flashLine(editorView, line);
  }, true);
}

// Autosave off forgets the document this browser kept; back on keeps it again
function setAutosave(on) {
  setPref('autosave', !!on);
  if (on) autosaveDocument(getDocumentText());
  else {
    try { localStorage.removeItem(DOC_STORAGE_KEY); } catch (e) { /* nothing kept */ }
  }
}

// ============================================================================
// LAYOUT PREFERENCES (top bar on/off)
// ============================================================================

const layout = { topbar: true };

function loadLayout() {
  Object.assign(layout, getPref('layout'));
  applyLayout();
}

function applyLayout() {
  const root = document.documentElement;
  root.dataset.topbar = layout.topbar ? 'on' : 'off';
  setPref('layout', { topbar: layout.topbar });
  // Canvas sizes follow their boxes
  window.dispatchEvent(new Event('resize'));
}

function layoutCommands() {
  return [
    {
      name: 'Toggle Top Bar',
      description: 'Show or hide the bar with the wordmark and links (the pane headers come back when it is hidden)',
      run: () => { layout.topbar = !layout.topbar; applyLayout(); },
    },
  ];
}

function wireTopBar() {
  const actions = {
    loop: () => sequencer.open(),
    play: () => togglePlayMode(),
    share: () => copyShareLink(),
    publish: () => publishToCommunity(),
    starters: () => openPalette('Open Starter'),
    commands: () => openPalette(),
    themes: () => openPalette('Theme:'),
    help: () => toggleHelp(),
    claude: () => document.getElementById('claude-fab')?.click(),
    night: () => setNight(!nightOn()),
    prefs: () => togglePreferences(),
    spread: () => toggleSpread(),
    open: () => chooseFile(),
    save: () => editorView && saveToFile(editorView),
  };
  // The button names where it takes you: "night" by day, "day" by night
  const nightButton = document.querySelector('.topbar-links [data-action="night"] .label');
  const labelNight = () => { if (nightButton) nightButton.textContent = nightOn() ? 'day' : 'night'; };
  labelNight();
  onThemeApplied(labelNight);
  document.querySelector('.topbar-links')?.addEventListener('click', (e) => {
    const action = e.target.closest('button')?.dataset.action;
    if (actions[action]) actions[action]();
  });
  document.getElementById('logo')?.addEventListener('click', toggleHelp);
  initMenus();
}

function createAppEditor(initialDoc) {
  const host = document.getElementById('parameters');

  const appCommands = [
    {
      name: 'New Loop',
      description: 'Add a loop to this instrument or find its existing score',
      run: () => sequencer.open(),
    },
    {
      name: 'Play or Stop Loop',
      description: 'Space when the keyboard is focused',
      run: () => sequencer.toggle(),
    },
    {
      name: 'Steady Note',
      description: 'Keep a note sounding while you change the sound; press again to stop it',
      run: () => { steady.toggle(); return true; },
    },
    {
      name: 'Night',
      description: 'Switch between day and night (light ink on dark paper)',
      run: () => setNight(!nightOn()),
    },
    {
      name: 'Spread',
      description: 'The whole document in columns by type, to see what everything is (Cmd/Ctrl-\\; Esc closes)',
      run: () => toggleSpread(),
    },
    {
      name: 'Search',
      description: 'Find an instrument or a module, saved here or on hotmix.studio: open it, use it, or take a copy',
      run: () => toggleSearchDialog(),
    },
    {
      name: 'Samples',
      description: 'The sample packs kept in this browser: hear a sound, add it, or tick up to 16 and add them as a kit',
      run: () => toggleSamplesDialog(),
    },
    {
      name: 'Load Sample Pack…',
      description: 'Keep a zip of sounds in this browser to pick from (or drop one on the page)',
      run: () => choosePack(),
    },
    {
      name: 'Load Sample Folder…',
      description: 'Keep a folder of sounds in this browser to pick from (or drop one on the page)',
      run: () => choosePack({ folder: true }),
    },
    {
      name: 'Preferences',
      description: 'Your own settings, kept in this browser: night, engine, keyboard octave, MIDI inputs, autosave, text size',
      run: () => togglePreferences(),
    },
    {
      name: 'Help',
      description: 'Readme: what HOT MIX is, how it works, shortcuts',
      run: () => toggleHelp(),
    },
    {
      name: 'Reset to Seed Document',
      description: 'Discard the saved document and restore the built-in example',
      run: (view) => {
        try {
          localStorage.removeItem(DOC_STORAGE_KEY);
        } catch (e) {
          // Storage denied — still rebuild from seed
        }
        switchTo(view, null, SEED_DOCUMENT, { opened: 'the seed document' });
      },
    },
    {
      name: 'Format Document',
      description: 'Tidy indentation, spacing and blank lines (Shift + Alt + F)',
      run: (view) => formatDocumentCommand(view),
    },
    {
      name: 'Copy Share Link',
      description: 'Copy a URL that opens this exact instrument',
      run: () => copyShareLink(),
    },
    {
      name: 'Publish',
      description: 'Publish this instrument to hotmix.studio/i, for anyone to play and copy',
      run: () => publishToCommunity(),
    },
    {
      name: 'Controller',
      description: 'Draw your MIDI controller; click a knob, pad or key to map it',
      run: () => toggleController(),
    },
    {
      name: 'Play Mode',
      description: 'The whole window for playing: the controller and the knobs, pads and keys, no text (Esc leaves)',
      run: () => togglePlayMode(),
    },
    {
      name: 'Syntax Cheatsheet',
      description: 'Show the language reference (generated from the schemas)',
      run: () => toggleCheatsheet(),
    },
    {
      name: 'Start Recording',
      description: 'Record what you play (the top bar shows the time; stop to download)',
      run: () => startRecording(),
    },
    {
      name: 'Stop Recording & Download',
      description: 'Finish recording and download a compressed audio file',
      run: () => stopRecording('compressed'),
    },
    {
      name: 'Stop Recording & Download WAV',
      description: 'Finish recording and download full-quality WAV',
      run: () => stopRecording('wav'),
    },
    {
      name: 'Connect MIDI',
      description: 'Play from a MIDI keyboard or controller (the browser asks first)',
      run: () => connectMIDI(),
    },
    {
      name: 'Increase Text Size',
      description: 'Make the editor text larger',
      run: (view) => changeFontSize(view, 1),
    },
    {
      name: 'Decrease Text Size',
      description: 'Make the editor text smaller',
      run: (view) => changeFontSize(view, -1),
    },
    {
      name: 'Increase Line Spacing',
      description: 'Add vertical space between lines',
      run: (view) => changeLineHeight(view, 0.1),
    },
    {
      name: 'Decrease Line Spacing',
      description: 'Reduce vertical space between lines',
      run: (view) => changeLineHeight(view, -0.1),
    },
  ];

  setSectionColorSource(() => currentSectionColors);
  paletteCommands = buildCommands([...appCommands, ...libraryCommands(), ...remixCommands(), ...layoutCommands()]);
  refreshInstrumentCommands();
  showInstrumentName();
  const paletteKeymap = setupPalette(() => editorView, paletteCommands);

  editorView = createEditor({
    parent: host,
    doc: initialDoc,
    onDocChanged,
    onCursorLine,
    dark: themeIsDark(currentTheme()),
    extensions: [
      hotmixDiagnostics(() => lastParseResult),
      sectionColorHighlight(() => lastParseResult, () => currentSectionColors),
      autoNameHints(() => lastParseResult),
      variableLinks,
    ],
    extraKeymap: [
      ...paletteKeymap,
      ...makeIncrementKeymap(getSourceMap),
      { key: 'Mod-k', run: focusVirtualKeyboard },
      { key: 'Shift-Alt-f', run: formatDocumentCommand, preventDefault: true },
      { key: 'F12', run: goToDefinitionCommand },
      { key: 'Mod-=', run: (view) => { changeFontSize(view, 1); return true; } },
      { key: 'Mod--', run: (view) => { changeFontSize(view, -1); return true; } },
      { key: 'Mod-]', run: (view) => { changeLineHeight(view, 0.1); return true; } },
      { key: 'Mod-[', run: (view) => { changeLineHeight(view, -0.1); return true; } },
    ],
  });

  onThemeApplied((theme) => { if (editorView) setEditorDark(editorView, themeIsDark(theme)); });

  return editorView;
}

// ============================================================================
// STARTUP
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
  try {
    // Saved theme (or ?theme=<id> for this visit); see src/ui/themes.js
    initTheme();
    loadLayout();

    // Before the audio starts: play through the speaker whatever the
    // phone's silent switch says
    playThroughSpeaker();
    audioContext = new (window.AudioContext || window.webkitAudioContext)();

    initializeNewArchitecture();
    // HOT MIX's own processing loads alongside; until it's in (or where the
    // browser can't run it) the classic engine plays
    loadNewEngine(audioContext, workletUrl);

    // Visualizer connects to the engine's persistent master gain
    visualizer = initializeVisualizer(audioEngine);

    // The saved document, else the seed. A share link then opens over it
    // as its own instrument, keeping the saved work in the library
    const saved = loadSavedDocument();
    // Names live in the text since Dec 24: saved instruments get their name
    // line, and the open one takes the name the browser kept for it
    library.writeNamesIntoText();
    const oldName = library.takeOldCurrent();
    const start = saved === null ? SEED_DOCUMENT
      : oldName && !readName(saved) ? writeName(saved, oldName) : saved;
    createAppEditor(start);
    // The sounds this browser keeps, decoded for sample components
    restoreSamples();
    sayMissingSamples(getDocumentText());
    sequencer = createSequencer({
      engine: audioEngine, view: editorView, flush: flushSync, updateDisplay: updateNoteDisplay,
    });
    window.hotmixEditor = editorView; // debug/e2e handle
    // Engines as components (ENGINES.md): try one from the console with
    // hotmixEngines.register({ name, module: url, notes: { processor } }) and .choose(name)
    window.hotmixEngines = {
      register: registerEngine,
      choose: chooseEngine,
      list: () => ENGINES.map(engineInfo),
      chosen: chosenEngine,
    };
    // e2e handle: feed MIDI bytes and devices as a controller would
    window.hotmixMIDI = { message: (data, port) => handleMIDIMessage({ data }, port), bind: bindMIDIInputs };
    setupController({
      getView: () => editorView,
      getStore: () => instanceStore,
      getSourceMap: () => lastParseResult?.sourceMap || null,
      getColors: () => currentSectionColors,
      setInputOn: setMIDIInputOn,
    });
    setupPreferences({ choose: choosePreference, devices: () => connectedMIDI });
    setupSamplesDialog({
      packs: listPacks,
      play: playSound,
      quiet: quietSound,
      add: async (sound) => writeSample(await soundToUse(sound)),
      addKit,
      kitNotes: (count) => kitNotes(count, noteTaken),
      rename: renamePack,
      remove: removePack,
      loadZip: () => choosePack(),
      loadFolder: () => choosePack({ folder: true }),
    });
    setupSearchDialog({
      library: () => library,
      starters: () => PRESETS.map(({ name, description }) => ({ name, description })),
      search: (q) => moduleStore.search(q),
      textOf: (use) => moduleStore.textOf(use),
      say: (text) => flashStatus(text, 4000),
      openSaved: (name) => switchTo(editorView, name, library.get(name), { opened: `"${name}"` }),
      copySaved: (name) => openCopy(name),
      openStarter: (name) => switchTo(editorView, null, PRESETS.find(p => p.name === name).doc, { opened: `the starter "${name}"` }),
      openPublished: (entry, text) => openPinned(editorView, text, { what: `"${entry.name}" by ${entry.handle}` }),
      insertUse: (line) => insertUseLine(line),
      insertCopy: (block) => insertModuleCopy(block),
    });
    wirePanelScrollsText();
    setupSpread({
      getText: getDocumentText,
      goToLine: goToDocumentLine,
      focus: () => editorView?.focus(),
    });
    wireFileKeys();
    setupTouchControls({
      getStore: () => instanceStore,
      getColors: () => currentSectionColors,
      send: playOnScreen,
    });
    setupPlayMode({
      send: playOnScreen,
      getStore: () => instanceStore,
      getName: () => currentName() || '',
    });

    // First parse + panel + audio configuration
    syncUIFromText();
    refreshStatus();

    // Claude panel (dev server only — hides itself in production builds)
    document.getElementById('help-trigger')?.addEventListener('click', toggleHelp);
    wireTopBar();
    wireFileDrop();
    connectMIDIIfAllowed();
    mediaSession = setupMediaSession({
      getContext: () => audioContext,
      isSounding: () => (audioEngine?.activeVoiceInfo().length ?? 0) > 0 || !!sequencer?.running,
      getName: () => currentName(),
      stop: stopAllNotes,
    });
    initLayout({
      starters: PRESETS.map(preset => ({
        name: preset.name,
        description: preset.description,
        run: () => switchTo(editorView, null, preset.doc, { opened: `the ${preset.name} starter` }),
      })),
      onStop: stopAllNotes,
    });
    const steadyButton = document.getElementById('steady-note');
    // (the keyboard keeps the focus, so the keys play on)
    steadyButton?.addEventListener('pointerdown', (e) => e.preventDefault());
    steadyButton?.addEventListener('click', () => steady.toggle());
    showOctave();

    initClaudePanel({ getDoc: getDocumentText, setDoc: setDocumentText });

    // Latency, voices and load under "playing"
    startPerfLine(document.getElementById('perf-line'), {
      getContext: () => audioContext,
      getEngine: () => audioEngine,
    });
    // Offline and installable; a new release says so quietly
    registerServiceWorker({
      onUpdated: () => showNotice('HOT MIX has been updated.', {
        timeout: 10000,
        actions: [{ label: 'reload', run: () => location.reload() }],
      }),
    });
    // Released documents: the saved one from an earlier release says so;
    // an earlier release's page says what it is
    if (sharePayload(location.hash) === null) {
      if (savedRelease !== null) offerEarlierRelease(savedRelease, 'Your instrument');
      sayArchivedRelease();
    }
    // Leaving the page keeps a state to rewind to
    const keepState = () => rewind.record(getDocumentText(), rewindMeta('left'));
    window.addEventListener('pagehide', keepState);
    document.addEventListener('visibilitychange', () => { if (document.hidden) keepState(); });

    // A link pasted into a tab that already has HOT MIX open
    openShareLink(editorView);
    window.addEventListener('hashchange', () => openShareLink(editorView));
  } catch (error) {
    console.error('Error during initialization:', error);
  }
});
