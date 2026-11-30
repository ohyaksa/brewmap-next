/**
 * Provider-neutral JSON snapshots for BrewMap logical domain repositories.
 * Never coerce Date/Timestamp/provider objects into JSON implicitly.
 */
export function cloneDomainValue(value, label = "value", ancestors = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError(label + " contains a non-finite number");
    return value;
  }
  if (typeof value !== "object") throw new TypeError(label + " contains a non-JSON value");
  if (ancestors.has(value)) throw new TypeError(label + " contains a cycle");
  ancestors.add(value);

  let result;
  if (Array.isArray(value)) {
    if (Object.getOwnPropertyNames(value).length !== value.length + 1 ||
        Object.getOwnPropertySymbols(value).length !== 0) {
      throw new TypeError(label + " contains an extended array");
    }
    result = [];
    for (let i = 0; i < value.length; i += 1) {
      if (!Object.hasOwn(value, i)) throw new TypeError(label + " contains a sparse array");
      const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw new TypeError(label + " contains an accessor or hidden array item");
      }
      result.push(cloneDomainValue(descriptor.value, label + "[" + i + "]", ancestors));
    }
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(label + " must contain plain JSON objects");
    }
    if (Object.getOwnPropertySymbols(value).length !== 0) {
      throw new TypeError(label + " contains symbol properties");
    }
    result = {};
    for (const key of Object.getOwnPropertyNames(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw new TypeError(label + " contains an accessor or hidden property");
      }
      Object.defineProperty(result, key, {
        value: cloneDomainValue(descriptor.value, label + "." + key, ancestors),
        enumerable: true,
        writable: true,
        configurable: true
      });
    }
  }
  ancestors.delete(value);
  return result;
}

export function deepFreezeDomainValue(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreezeDomainValue(child);
  return Object.freeze(value);
}
