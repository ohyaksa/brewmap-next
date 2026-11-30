const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function requiredText(value, code) {
  if (typeof value !== "string" || value.length === 0 || value !== value.trim()) {
    throw fail(code);
  }
  return value;
}

export function validateFirestoreDocumentId(value, label = "SESSION_ID") {
  const id = requiredText(value, label + "_INVALID");

  // Firestore document IDs are single path segments and must be valid Unicode.
  for (let index = 0; index < id.length; index += 1) {
    const unit = id.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = id.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw fail(label + "_INVALID_UNICODE");
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw fail(label + "_INVALID_UNICODE");
    }
  }

  const byteLength = new TextEncoder().encode(id).byteLength;
  if (byteLength > 1500) throw fail(label + "_TOO_LONG");
  if (id === "." || id === ".." || id.includes("/") || /^__[\\s\\S]*__$/.test(id)) {
    throw fail(label + "_INVALID_DOCUMENT_SEGMENT");
  }
  return id;
}

export function validateHostOperationId(value) {
  const id = requiredText(value, "HOST_OPERATION_ID_INVALID");
  if (id.length > 128 || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw fail("HOST_OPERATION_ID_INVALID");
  }
  return id;
}

/**
 * Creates opaque client-generated identifiers. The platform CSPRNG is mandatory:
 * no Math.random(), timestamp, counter, or weak-random fallback is permitted.
 */
export function createHostSessionIdIssuer({
  cryptoProvider = globalThis.crypto,
} = {}) {
  if (typeof cryptoProvider?.randomUUID !== "function") {
    throw new TypeError("HOST_SESSION_CSPRNG_UNAVAILABLE");
  }

  const issuedIds = new Set();

  function generate() {
    const uuid = cryptoProvider.randomUUID();
    if (typeof uuid !== "string" || !UUID_V4.test(uuid)) {
      throw fail("HOST_SESSION_CSPRNG_OUTPUT_INVALID");
    }
    const normalized = uuid.toLowerCase();
    const sessionId = validateFirestoreDocumentId("bs_" + normalized);
    const operationId = validateHostOperationId("op_" + normalized);
    if (sessionId === operationId || issuedIds.has(sessionId) || issuedIds.has(operationId)) {
      throw fail("HOST_SESSION_ID_COLLISION");
    }
    issuedIds.add(sessionId);
    issuedIds.add(operationId);
    return Object.freeze({ sessionId, operationId });
  }

  return Object.freeze({ generate });
}
