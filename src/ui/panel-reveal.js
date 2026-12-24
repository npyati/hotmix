/**
 * Panel to text: which line of the document a click in the panel stands
 * for (Nick, Dec 24: "clicking into a component in the panel scrolls to
 * its spot in the text"). A preference, off unless chosen.
 *
 * panelQuery() reads the clicked element's card (a component or a key,
 * pad or master section) and, on a control, its attribute. panelLine()
 * finds that in the parse's source map: the attribute's own line where
 * the text writes it, else its card's header line.
 */

/** { section, attribute } source-map queries for an element in the panel, or null */
export function panelQuery(el) {
  const card = el?.closest?.('[data-component-name], [data-section-name]');
  if (!card) return null;
  const section = card.dataset.componentName
    ? { kind: 'component', name: card.dataset.componentName }
    : { kind: 'trigger', scopeKey: card.dataset.sectionName };
  const attr = el.closest('[data-attr]')?.dataset.attr;
  const attribute = attr && card.contains(el.closest('[data-attr]'))
    ? { kind: 'attribute', attribute: attr, owner: section }
    : null;
  return { section, attribute };
}

/** The line (1-based) for a panelQuery, or null where the text has none */
export function panelLine(sourceMap, query) {
  if (!sourceMap || !query) return null;
  return (query.attribute && sourceMap.nodeToLine(query.attribute))
    ?? sourceMap.nodeToLine(query.section)
    ?? null;
}
