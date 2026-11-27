function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}

function sameValue(left, right) {
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right));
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
      return Object.freeze({
        status: outcome,
        record: deserialize(snapshot)
      });
    }
  });
}
