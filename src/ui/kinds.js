/**
 * The kinds of section, by what they do, and each kind's colour: one of
 * the logo's six (--spray-*), as a name for colorValue(). The parts list
 * groups by kind, and the palette marks commands that add one.
 */
import { COMPONENT_SCHEMAS, TRIGGER_SCHEMAS, ComponentRole } from '../dsl/schemas.js';

export const KIND_INK = { sections: 'yellow', sound: 'blue', motion: 'green', filters: 'orange', effects: 'pink' };

/** A component kind's group: what makes sound, what moves values, filters, effects */
export function componentGroup(kind) {
  const role = COMPONENT_SCHEMAS[kind]?.role;
  if (role === ComponentRole.SOURCE) return 'sound';
  if (role === ComponentRole.MODULATOR) return 'motion';
  const filters = TRIGGER_SCHEMAS.master?.attributes?.filter?.acceptsComponents || [];
  return filters.includes(kind) ? 'filters' : 'effects';
}
