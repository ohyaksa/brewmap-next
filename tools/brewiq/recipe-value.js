/**
 * Strict JSON-value utilities shared by BrewIQ's domain and repository ports.
 * Provider-specific values must be normalized by an explicit approved mapper.
 */
export function cloneJsonValue(value, label = "value", ancestors = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(label + " contains a non-finite number");
    return value;
  }
  if (typeof value !== "object") {
    throw new TypeError(label + " contains a non-JSON value");
  }
  if (ancestors.has(value)) throw new TypeError(label + " contains a circular reference");
  ancestors.add(value);

  let copy;
  if (Array.isArray(value)) {
    const names = Object.getOwnPropertyNames(value);
    if (names.length !== value.length + 1 || Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError(label + " contains an extended or symbolic array");
    }
    copy = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.hasOwn(value, index)) throw new TypeError(label + " contains a sparse array");
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw new TypeError(label + " contains an accessor or hidden array item");
      }
      copy.push(cloneJsonValue(descriptor.value, label + "[" + index + "]", ancestors));
    }
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(label + " must contain only plain JSON objects");
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new TypeError(label + " contains symbol properties");
    }
    copy = {};
    for (const key of Object.getOwnPropertyNames(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw new TypeError(label + " contains an accessor or hidden property");
      }
      Object.defineProperty(copy, key, {
        value: cloneJsonValue(descriptor.value, label + "." + key, ancestors),
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
  }

  ancestors.delete(value);
  return copy;
}

export function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function canonicalJson(value) {
  const safe = cloneJsonValue(value, "canonical input");
  return canonicalize(safe);
}
