/**
 * The short form's names (CL-65): a component written without a name
 * (`oscillator`, `lowpass 800`) is given one from the name pool by the
 * parser. The editor shows it faintly at the end of the header line, so it
 * can be referred to; it is never written into the text.
 *
 * Names come from the last parse; the app dispatches refreshSectionColors
 * after each one, and this picks it up too.
 */
import { ViewPlugin, Decoration, WidgetType } from '@codemirror/view';
import { foldedRanges } from '@codemirror/language';
import { refreshSectionColors } from './section-colors.js';

class AutoNameWidget extends WidgetType {
  constructor(name) {
    super();
    this.name = name;
  }

  eq(other) {
    return other.name === this.name;
  }

  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-auto-name';
    span.textContent = this.name;
    return span;
  }

  ignoreEvent() {
    return false;
  }
}

/** The decorations for a parse result's auto names, as [{ pos, name }] */
export function autoNamePlacements(result, doc) {
  const out = [];
  for (const { line, name } of result?.autoNames || []) {
    if (line > doc.lines) continue;
    const text = doc.line(line);
    // Before a trailing comment, after the header's own words
    const comment = /\s#/.exec(text.text);
    let end = comment ? comment.index : text.text.length;
    while (end > 0 && /\s/.test(text.text[end - 1])) end--;
    out.push({ pos: text.from + end, name });
  }
  return out;
}

/** Whether pos falls inside a folded range (its end included: a name there
 * would otherwise show after the fold's placeholder) */
export function insideFold(folded, pos) {
  let inside = false;
  folded.between(pos, pos, (from, to) => { if (from < pos && pos <= to) inside = true; });
  return inside;
}

export function autoNameHints(getParseResult) {
  const build = (view) => {
    const folded = foldedRanges(view.state);
    const marks = autoNamePlacements(getParseResult(), view.state.doc)
      .filter(({ pos }) => !insideFold(folded, pos))
      .map(({ pos, name }) => Decoration.widget({ widget: new AutoNameWidget(name), side: 1 }).range(pos));
    return Decoration.set(marks, true);
  };

  return ViewPlugin.fromClass(class {
    constructor(view) { this.decorations = build(view); }
    update(update) {
      const refreshed = update.transactions.some(tr => tr.effects.some(e => e.is(refreshSectionColors)))
        || foldedRanges(update.startState) !== foldedRanges(update.state);
      if (refreshed) this.decorations = build(update.view);
      else if (update.docChanged) this.decorations = this.decorations.map(update.changes);
    }
  }, { decorations: (plugin) => plugin.decorations });
}
