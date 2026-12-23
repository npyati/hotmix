/**
 * A pattern step's own values (a parameter lock, src/dsl/pattern.js): the
 * note it starts reads the instrument through a copy of the store where
 * those variables and settings have the step's values. Everything else
 * in the copy is the document's. The copy is made from whatever store the
 * note would read (the document's, or a named instrument's), so a lock
 * works the same on any sound.
 *
 * A lock is { key, variables: { name: value }, settings: [{ component,
 * attribute, value }] }.
 */
import { InstanceStore } from '../dsl/instance-store.js';

/** Put a value in place of a stored attribute, keeping its modulation */
function replaced(stored, value) {
  if (stored && typeof stored === 'object' && !stored.type &&
      (Object.hasOwn(stored, 'value') || Object.hasOwn(stored, 'modulation'))) {
    return { ...stored, value };
  }
  return value;
}

export function lockedStore(store, lock) {
  if (!lock) return store;
  const locked = Object.assign(new InstanceStore(), store);
  locked.lock = lock;

  const names = Object.keys(lock.variables || {});
  if (names.length) {
    const global = { ...store.variables.global };
    for (const name of names) {
      global[name] = { ...(global[name] || {}), value: lock.variables[name], formula: undefined };
    }
    locked.variables = { ...store.variables, global };
    // The step's value wins over a pad held down that sets the same one
    locked.heldVariable = (name) => (names.includes(name) ? undefined : store.heldVariable(name));
  }

  if (lock.settings?.length) {
    const components = { global: { ...store.components.global }, triggers: { ...store.components.triggers } };
    for (const { component: name, attribute, value } of lock.settings) {
      const info = store.nameRegistry.get(name);
      const original = store.getComponent(name);
      if (!info || !original) continue;
      const bucket = store._getComponentStorageKey(info.type);
      const copy = { ...original, attributes: { ...original.attributes, [attribute]: replaced(original.attributes[attribute], value) } };
      if (info.scopeKey && components.triggers[info.scopeKey]) {
        const trigger = components.triggers[info.scopeKey];
        components.triggers[info.scopeKey] = {
          ...trigger,
          components: { ...trigger.components, [bucket]: { ...trigger.components[bucket], [name]: copy } },
        };
      } else {
        components.global[bucket] = { ...components.global[bucket], [name]: copy };
      }
    }
    locked.components = components;
  }
  return locked;
}
