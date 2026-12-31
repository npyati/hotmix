/**
 * A pattern in the panel: a row of its steps (Nick, Dec 23). Each cell
 * shows its note, or nothing for a rest, with marks for an accent, a
 * slide, a chance and a step's own values. A cell lights while its step
 * plays. Clicking a step finds its line; clicking an empty step writes
 * one there, as the text is the instrument.
 *
 * A pattern that plays others shows what that comes to as well: each
 * pattern's notes on a line, for one time round. It is only for looking:
 * a note goes to the line that made it.
 */
import { DEFAULT_PATTERN_STEPS } from '../dsl/pattern.js';
import { turnEvents } from '../dsl/pattern-turns.js';
import { followed } from '../dsl/follow.js';
import { stepName } from '../dsl/timing.js';

const inWords = (v) => `${v.kind === 'variable' ? v.name : `${v.component}.${v.attribute}`} ${v.text}`;

/** What each cell shows, from the parsed pattern */
export function stepCells(pattern) {
  const byIndex = new Map(pattern.hits.map(h => [h.index, h]));
  const moves = new Map(pattern.moves.map(h => [h.index, h]));
  const cells = [];
  for (let index = 0; index < (pattern.steps ?? DEFAULT_PATTERN_STEPS); index++) {
    const hit = byIndex.get(index);
    const move = moves.get(index);
    cells.push({
      index,
      number: index + 1,
      line: hit?.line ?? move?.line ?? null,
      note: hit?.pitch ?? null,
      chord: hit?.chord ?? null,
      accent: !!hit?.accent,
      slide: !!hit?.slide,
      chance: hit?.chance ?? null,
      locked: !!hit?.values?.length,
      moves: move ? move.values.map(inWords).join(', ') : null,
      beat: index % 4 === 0,
    });
  }
  return cells;
}

/**
 * Where a new step goes: after the last step before it, else after the
 * pattern's settings. Returns { after, text } (after: the line to insert
 * below; text without its newline). It is the nearest step's note, or what
 * that one sets in a pattern that only moves settings, else c3.
 */
export function newStepLine(pattern, index, lineText) {
  const written = pattern.hits.length ? pattern.hits : pattern.moves;
  const before = written.filter(h => h.index < index).at(-1);
  const near = before ?? written.find(h => h.index > index);
  const text = near?.moves ? near.values.map(inWords).join(' ') : near?.pitch ?? 'c3';
  const settings = ['stepsLine', 'stepLine', 'swingLine', 'gateLine', 'glideLine'].map(k => pattern[k]).filter(Boolean);
  // (after the line that uses the module, for a step a module wrote)
  const after = before?.after?.own ?? before?.line ?? Math.max(pattern.line, ...settings.filter(l => !written.some(h => h.line < l)));
  // The pattern's first line has its indentation
  let indent = '';
  for (let l = pattern.line + 1; l <= pattern.endLine && !indent; l++) indent = /^(\s+)[^\s#]/.exec(lineText(l) ?? '')?.[1] ?? '';
  indent ||= '  ';
  return { after, text: `${indent}${index + 1} ${text}` };
}

/**
 * The row as a panel card. `onStep(cell)` is called on a click;
 * `playing()` returns the lines of the steps sounding now.
 */
export function renderStepRow(pattern, { onStep = () => {}, playing = () => new Set(), waves = {} } = {}) {
  const card = document.createElement('div');
  card.className = 'controls-section module-card module-trigger pattern-card';
  const header = document.createElement('h2');
  const name = document.createElement('span');
  name.className = 'module-name';
  name.textContent = `pattern ${pattern.name}`;
  header.append(name);
  const meta = document.createElement('span');
  meta.className = 'pattern-meta';
  const { steps, step } = pattern.whole ?? pattern;
  meta.textContent = `${steps} steps of ${stepName(step)}${pattern.swing ? `, swing ${pattern.swing}` : ''}`;
  header.append(meta);
  card.append(header);

  const row = document.createElement('div');
  row.className = 'step-row';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', `steps of ${pattern.name}`);
  const cellsByLine = new Map();
  for (const cell of stepCells(pattern)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'step-cell';
    button.classList.toggle('on', !!cell.note);
    button.classList.toggle('beat', cell.beat);
    button.classList.toggle('accent', cell.accent);
    button.classList.toggle('slide', cell.slide);
    button.classList.toggle('locked', cell.locked);
    const number = document.createElement('span');
    number.className = 'step-number';
    number.textContent = String(cell.number);
    const note = document.createElement('span');
    note.className = 'step-note';
    note.textContent = cell.note ?? cell.moves ?? '';
    button.classList.toggle('moves', !!cell.moves && !cell.note);
    const marks = document.createElement('span');
    marks.className = 'step-marks';
    marks.textContent = [cell.accent ? '>' : '', cell.slide ? '~' : '', cell.chance != null ? `${cell.chance}%` : '', cell.locked ? '•' : '']
      .filter(Boolean).join(' ');
    button.append(number, note, marks);
    const described = [`step ${cell.number}`, cell.note ? `${cell.note}${cell.chord ? ` ${cell.chord}` : ''}`  : cell.moves ? 'no note' : 'rest', cell.moves && `sets ${cell.moves}`,
      cell.accent && 'accent', cell.slide && 'slide', cell.chance != null && `chance ${cell.chance}`, cell.locked && 'its own values']
      .filter(Boolean).join(', ');
    button.setAttribute('aria-label', described);
    button.title = cell.note || cell.moves ? described : `step ${cell.number}: rest (click to write a note here)`;
    button.addEventListener('click', () => onStep(cell));
    if (cell.line) cellsByLine.set(cell.line, [...(cellsByLine.get(cell.line) ?? []), button]);
    row.append(button);
  }
  if (pattern.hits.length || pattern.moves.length || !pattern.changes.length) card.append(row);
  if (pattern.changes.length && pattern.whole?.made) card.append(playedView(pattern, cellsByLine, onStep, waves));

  // Light the steps that sound, for as long as the card is shown
  let shown = false;
  const frame = () => {
    if (card.isConnected) shown = true;
    else if (shown) return;
    const now = playing();
    for (const [line, buttons] of cellsByLine) for (const b of buttons) b.classList.toggle('playing', now.has(line));
    requestAnimationFrame(frame);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(frame);
  return card;
}

/**
 * What a pattern made from others plays on its nth time round, by the
 * pattern each note is written in: [{ name, notes }], times in its steps.
 * `waves` ({ reading, tempo }) is what notes that follow an lfo read.
 */
export function playedRows(pattern, n = 0, waves = {}) {
  const { turn, step } = pattern.whole;
  const rows = new Map();
  for (const written of turnEvents(turn, n, null, 0, 1 / step)) {
    const event = followed(written, n * turn.length + written.start * step, waves);
    if (!rows.has(event.pattern)) rows.set(event.pattern, []);
    rows.get(event.pattern).push(event);
  }
  return [...rows].map(([name, notes]) => ({ name, notes }));
}

function playedView(pattern, buttonsByLine, onStep, waves) {
  const { turn, steps } = pattern.whole;
  const element = (tag, name, text = '') => Object.assign(document.createElement(tag), { className: name, textContent: text });
  const view = element('div', 'played');
  const head = element('div', 'played-head');
  const label = element('span', 'played-time');
  const body = element('div', 'played-rows');
  const own = new Map([...buttonsByLine].map(([line, buttons]) => [line, [...buttons]]));
  let n = 0;
  const draw = () => {
    label.textContent = turn.varies ? `time ${n + 1}` : 'every time';
    buttonsByLine.clear();
    for (const [line, buttons] of own) buttonsByLine.set(line, [...buttons]);
    const rows = playedRows(pattern, n, waves);
    body.replaceChildren(...rows.map(({ name, notes }) => {
      const row = element('div', 'played-row');
      const lane = element('div', 'played-lane');
      for (const note of notes) {
        const button = element('button', 'played-note');
        button.type = 'button';
        button.style.left = `${note.start / steps * 100}%`;
        button.style.width = `${Math.min(note.duration, steps - note.start) / steps * 100}%`;
        button.title = `${note.pitch}${note.chord ? ` ${note.chord}` : ''}, step ${Math.round(note.start * 100) / 100 + 1}`
          + Object.values(note.held ?? {}).map(v => `, ${inWords(v)}`).join('')
          + (note.follow ?? []).map(f => `, ${f.what} follows ${f.lfo}`).join('')
          + `${note.chance != null ? `, chance ${Math.round(note.chance)}` : ''} (from pattern ${name})`;
        button.setAttribute('aria-label', button.title);
        button.addEventListener('click', () => onStep({ line: note.line }));
        if (!buttonsByLine.has(note.line)) buttonsByLine.set(note.line, []);
        buttonsByLine.get(note.line).push(button);
        lane.append(button);
      }
      row.append(element('span', 'played-name', name), lane);
      return row;
    }));
    if (!rows.length) body.append(element('span', 'played-time', 'nothing plays this time'));
  };
  head.append(element('span', '', 'plays'), label);
  if (turn.varies) {
    for (const [text, by, title] of [['‹', -1, 'The time before'], ['›', 1, 'The next time']]) {
      const button = element('button', 'played-turn', text);
      button.type = 'button';
      button.title = title;
      button.setAttribute('aria-label', title);
      button.addEventListener('click', () => { n = Math.max(0, n + by); draw(); });
      head.append(button);
    }
  }
  view.append(head, body);
  draw();
  return view;
}
