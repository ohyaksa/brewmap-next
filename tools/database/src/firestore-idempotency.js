function stable(value, active = new WeakSet()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("IDEMPOTENCY_PAYLOAD_NUMBER_INVALID");
    return value;
  }
  if (typeof value !== "object") {
    throw new TypeError("IDEMPOTENCY_PAYLOAD_NOT_JSON_COMPATIBLE");
  }
  if (active.has(value)) throw new TypeError("IDEMPOTENCY_PAYLOAD_CIRCULAR");
  active.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) {
        throw new TypeError("IDEMPOTENCY_PAYLOAD_ARRAY_NOT_PLAIN");
      }
      const ownKeys = Reflect.ownKeys(value);
      if (ownKeys.some((key) => typeof key === "symbol")) {
        throw new TypeError("IDEMPOTENCY_PAYLOAD_SYMBOL_KEY");
      }
      const elementKeys = ownKeys.filter((key) => key !== "length");
      if (elementKeys.length !== value.length) {
        throw new TypeError("IDEMPOTENCY_PAYLOAD_ARRAY_SPARSE_OR_EXTENDED");
      }
      const output = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !descriptor.enumerable ||
            !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
          throw new TypeError("IDEMPOTENCY_PAYLOAD_ARRAY_ELEMENT_INVALID");
        }
        output.push(stable(descriptor.value, active));
      }
      return output;
    }
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("IDEMPOTENCY_PAYLOAD_OBJECT_NOT_PLAIN");
    }
    const entries = [];
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") throw new TypeError("IDEMPOTENCY_PAYLOAD_SYMBOL_KEY");
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        throw new TypeError("IDEMPOTENCY_PAYLOAD_ACCESSOR");
      }
      if (!descriptor.enumerable) throw new TypeError("IDEMPOTENCY_PAYLOAD_NON_ENUMERABLE");
      entries.push([key, stable(descriptor.value, active)]);
    }
    entries.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    return Object.fromEntries(entries);
  } finally {
    active.delete(value);
  }
}

function canonicalString(value) {
  return JSON.stringify(stable(value));
}

function sameValue(left, right) {
  return canonicalString(left) === canonicalString(right);
}

/**
 * Atomic, idempotent create for an existing domain document.
 *
 * The caller must supply an already-approved document locator and stable ID.
 * This helper creates no operation collection, extra field, or new entity.
 * Repeating the same ID + payload returns the existing record; reusing the ID
 * with a different payload fails closed.
 */
export function createFirestoreIdempotentDocumentWriter({
  db,
  sdk,
  document,
  serialize,
  deserialize
}) {
  if (!db) throw new TypeError("Firestore instance is required");
  if (typeof sdk?.runTransaction !== "function") {
    throw new TypeError("Firestore SDK requires runTransaction()");
  }
  if (typeof sdk?.getDoc !== "function") {
    throw new TypeError("Firestore SDK requires getDoc()");
  }
  if (typeof document !== "function") {
    throw new TypeError("An approved document locator is required");
  }
  if (typeof serialize !== "function" || typeof deserialize !== "function") {
    throw new TypeError("Physical record serializers are required");
  }

  return Object.freeze({
    async createOnce({ id, record }) {
      if (typeof id !== "string" || !id.trim()) {
        throw new TypeError("A stable, caller-approved document ID is required");
      }
      if (!record || typeof record !== "object" || Array.isArray(record)) {
        throw new TypeError("record must be an object");
      }

      const ref = document({ db, id });
      const data = serialize(record);
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("IDEMPOTENCY_SERIALIZER_CONTRACT_INVALID");
      }
      try {
        canonicalString(data);
      } catch (error) {
        throw new Error("IDEMPOTENCY_SERIALIZER_CONTRACT_INVALID", { cause: error });
      }

      const outcome = await sdk.runTransaction(db, async (transaction) => {
        const existing = await transaction.get(ref);
        if (existing.exists()) {
          if (!sameValue(existing.data(), data)) {
            throw new Error("IDEMPOTENCY_CONFLICT");
          }
          return "EXISTING";
        }
        transaction.set(ref, data);
        return "CREATED";
      });

      const snapshot = await sdk.getDoc(ref);
      if (!snapshot.exists()) throw new Error("IDEMPOTENT_WRITE_NOT_VISIBLE");
      if (!sameValue(snapshot.data(), data)) throw new Error("IDEMPOTENT_WRITE_POSTCONDITION_FAILED");
      return Object.freeze({
        status: outcome,
        record: deserialize(snapshot)
      });
    }
  });
}
