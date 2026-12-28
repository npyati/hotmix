/**
 * A pattern in the panel: a row of its steps (Nick, Dec 23). Each cell
 * shows its note, or nothing for a rest, with marks for an accent, a
 * slide, a chance and a step's own values. A cell lights while its step
 * plays. Clicking a step finds its line; clicking an empty step writes
 * one there, as the text is the instrument.
 */
import { DEFAULT_PATTERN_STEPS } from '../dsl/pattern.js';
import { stepName } from '../dsl/timing.js';

/** What each cell shows, from the parsed pattern */
export function stepCells(pattern) {
  const byIndex = new Map(pattern.hits.map(h => [h.index, h]));
  const cells = [];
  for (let index = 0; index < (pattern.steps ?? DEFAULT_PATTERN_STEPS); index++) {
    const hit = byIndex.get(index);
    cells.push({
      index,
      number: index + 1,
      line: hit?.line ?? null,
      note: hit?.pitch ?? null,
      chord: hit?.chord ?? null,
      accent: !!hit?.accent,
      slide: !!hit?.slide,
      chance: hit?.chance ?? null,
      locked: !!hit?.values?.length,
      beat: index % 4 === 0,
    });
  }
  return cells;
}

/**
 * Where a new step goes: after the last step before it, else after the
 * pattern's settings. Returns { after, text } (after: the line to insert
 * below; text without its newline). The note is the nearest step's, else c3.
 */
export function newStepLine(pattern, index, lineText) {
  const before = pattern.hits.filter(h => h.index < index).at(-1);
  const near = before ?? pattern.hits.find(h => h.index > index);
  const pitch = near?.pitch ?? 'c3';
  const settings = ['stepsLine', 'stepLine', 'swingLine', 'gateLine', 'glideLine'].map(k => pattern[k]).filter(Boolean);
  const after = before?.line ?? Math.max(pattern.line, ...settings.filter(l => !pattern.hits.some(h => h.line < l)));
  const sample = pattern.hits[0]?.line ?? settings[0];
  const indent = sample ? (/^\s*/.exec(lineText(sample))?.[0] || '  ') : '  ';
  return { after, text: `${indent}${index + 1} ${pitch}` };
}

/**
 * The row as a panel card. `onStep(cell)` is called on a click;
 * `playing()` returns the lines of the steps sounding now.
 */
export function renderStepRow(pattern, { onStep = () => {}, playing = () => new Set() } = {}) {
  const card = document.createElement('div');
  card.className = 'controls-section module-card module-trigger pattern-card';
  const header = document.createElement('h2');
  const name = document.createElement('span');
  name.className = 'module-name';
  name.textContent = `pattern ${pattern.name}`;
  header.append(name);
  const meta = document.createElement('span');
  meta.className = 'pattern-meta';
  meta.textContent = `${pattern.steps} steps of ${stepName(pattern.step)}${pattern.swing ? `, swing ${pattern.swing}` : ''}`;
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
    note.textContent = cell.note ?? '';
    const marks = document.createElement('span');
    marks.className = 'step-marks';
    marks.textContent = [cell.accent ? '>' : '', cell.slide ? '~' : '', cell.chance != null ? `${cell.chance}%` : '', cell.locked ? '•' : '']
      .filter(Boolean).join(' ');
    button.append(number, note, marks);
    const described = [`step ${cell.number}`, cell.note ? `${cell.note}${cell.chord ? ` ${cell.chord}` : ''}` : 'rest',
      cell.accent && 'accent', cell.slide && 'slide', cell.chance != null && `chance ${cell.chance}`, cell.locked && 'its own values']
      .filter(Boolean).join(', ');
    button.setAttribute('aria-label', described);
    button.title = cell.note ? described : `step ${cell.number}: rest (click to write a note here)`;
    button.addEventListener('click', () => onStep(cell));
    if (cell.line) cellsByLine.set(cell.line, button);
    row.append(button);
  }
  card.append(row);

  // Light the steps that sound, for as long as the card is shown
  let shown = false;
  const frame = () => {
    if (card.isConnected) shown = true;
    else if (shown) return;
    const now = playing();
    for (const [line, button] of cellsByLine) button.classList.toggle('playing', now.has(line));
    requestAnimationFrame(frame);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(frame);
  return card;
}
