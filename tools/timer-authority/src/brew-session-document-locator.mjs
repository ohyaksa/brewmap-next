function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function requiredText(value, code) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw fail(code);
  }
  return value;
}

// DEC-00 approved Option A: the physical document ID is the logical BrewSession ID.
// Firestore document IDs are single path segments, at most 1,500 UTF-8 bytes,
// and may not be "." / ".." or match the reserved "__.*__" pattern.
// Round-tripping through UTF-8 also rejects lone UTF-16 surrogates.
export function assertBrewSessionDocumentId(value, code = "BREW_SESSION_ID_INVALID") {
  const id = requiredText(value, code);
  let roundTrip;
  let byteLength;
  try {
    const bytes = new TextEncoder().encode(id);
    byteLength = bytes.length;
    roundTrip = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw fail(code);
  }
  if (id === "." || id === ".." || id.includes("/") ||
      /^__[\s\S]*__$/.test(id) || byteLength > 1500 || roundTrip !== id) {
    throw fail(code);
  }
  return id;
}

export function resolveApprovedBrewSessionDocumentIdInTransaction({
  tx, sessionId, ownerUserId, ownerActorId,
} = {}) {
  if (typeof tx?.getDocument !== "function" || typeof tx?.stageWrite !== "function") {
    throw fail("HOST_SESSION_REST_TRANSACTION_REQUIRED");
  }
  const logicalId = assertBrewSessionDocumentId(sessionId);
  requiredText(ownerUserId, "OWNER_USER_ID_REQUIRED");
  requiredText(ownerActorId, "ACTOR_ID_INVALID");
  return Object.freeze({
    mappingVerified: true,
    sessionId: logicalId,
    brewSessionId: logicalId,
    documentId: logicalId,
    ownerActorId,
  });
}
