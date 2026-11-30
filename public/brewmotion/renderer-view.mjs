/**
 * Immutable Host view boundary for BrewMotion.
 *
 * The Host owns domain state. Renderer receives a detached, deeply frozen
 * JSON-like snapshot and cannot mutate Host-owned objects through nested refs.
 * A new Host view object represents a new revision; reusing and mutating an
 * existing view object is outside the contract.
 */
function cloneValue(value, active) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Renderer view numbers must be finite");
    return value;
  }
  if (typeof value !== "object") throw new TypeError("Renderer view must contain only JSON-compatible values");
  if (active.has(value)) throw new TypeError("Renderer view cannot contain circular references");
  active.add(value);
  try {
    if (Array.isArray(value)) return Object.freeze(value.map(item => cloneValue(item, active)));
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Renderer view objects must be plain records");
    }
    const clone = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") throw new TypeError("Renderer view keys must be strings");
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        throw new TypeError("Renderer view cannot contain accessor properties");
      }
      if (!descriptor.enumerable) continue;
      Object.defineProperty(clone, key, {
        value: cloneValue(descriptor.value, active),
        enumerable: true,
        configurable: false,
        writable: false
      });
    }
    return Object.freeze(clone);
  } finally {
    active.delete(value);
  }
}

export function createImmutableRendererView(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new TypeError("A plain Host view object is required");
  }
  return cloneValue(source, new WeakSet());
}
