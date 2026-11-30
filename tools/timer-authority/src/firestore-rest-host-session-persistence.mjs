import { createFirestoreRestHostSessionGateTransactionPort } from "./firestore-rest-timer-persistence.mjs";
import { assertFirebaseAuthUidDocumentId } from "../../database/src/user-account-actor-binding.mjs";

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

function requiredDocumentId(value, code) {
  const id = requiredText(value, code);
  if (id === "." || id === ".." || id.includes("/")) throw fail(code);
  return id;
}

// Firestore document IDs are single path segments, at most 1,500 UTF-8 bytes,
// and may not be "." / ".." or match the reserved "__.*__" pattern.
// Round-tripping through UTF-8 also rejects lone UTF-16 surrogates.
function requiredFirestoreDocumentId(value, code) {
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

function resolveApprovedBrewSessionDocumentIdInTransaction({
  tx, sessionId, ownerUserId, ownerActorId,
} = {}) {
  if (typeof tx?.getDocument !== "function" || typeof tx?.stageWrite !== "function") {
    throw fail("HOST_SESSION_REST_TRANSACTION_REQUIRED");
  }
  const logicalId = requiredFirestoreDocumentId(sessionId, "BREW_SESSION_ID_INVALID");
  requiredText(ownerUserId, "OWNER_USER_ID_REQUIRED");
  const actorId = requiredDocumentId(ownerActorId, "ACTOR_ID_INVALID");
  return Object.freeze({
    mappingVerified: true,
    sessionId: logicalId,
    brewSessionId: logicalId,
    documentId: logicalId,
    ownerActorId: actorId,
  });
}

function firestoreDocumentName(projectId, databaseId, relativePath) {
  return "projects/" + projectId + "/databases/" + databaseId + "/documents/" + relativePath;
}

function encodeValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw fail("BREW_SESSION_NUMBER_INVALID");
    return Number.isSafeInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encodeValue) } };
  }
  if (value && typeof value === "object" &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return { mapValue: { fields: encodeFields(value) } };
  }
  throw fail("BREW_SESSION_VALUE_UNSUPPORTED");
}

function encodeFields(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw fail("BREW_SESSION_RECORD_INVALID");
  }
  const fields = {};
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined) throw fail("BREW_SESSION_UNDEFINED_FIELD:" + key);
    fields[key] = encodeValue(value);
  }
  return fields;
}

function decodeValue(value) {
  if (Object.hasOwn(value, "stringValue")) return value.stringValue;
  if (Object.hasOwn(value, "integerValue")) return Number(value.integerValue);
  if (Object.hasOwn(value, "doubleValue")) return Number(value.doubleValue);
  if (Object.hasOwn(value, "booleanValue")) return value.booleanValue;
  if (Object.hasOwn(value, "nullValue")) return null;
  if (Object.hasOwn(value, "arrayValue")) return (value.arrayValue.values || []).map(decodeValue);
  if (Object.hasOwn(value, "mapValue")) return decodeFields(value.mapValue.fields || {});
  throw fail("BREW_SESSION_STORED_VALUE_UNSUPPORTED");
}

function decodeFields(fields) {
  return Object.fromEntries(Object.entries(fields || {}).map(([key, value]) => [key, decodeValue(value)]));
}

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
 * 02 physical adapter for the 03_4 HostSessionAuthority logical writer.
 *
 * All physical identity and BrewSession locators are mandatory injected
 * dependencies until their persisted mappings are backed by approved evidence.
 * The official Actor document path and BrewSession collection are fixed by the
 * approved baseline; no identity-mapping collection/field is invented here.
 */
export function createFirestoreRestHostSessionPersistence({
  client,
  projectId,
  databaseId = "(default)",
  getAuthenticatedUid,
  resolveOwnerActorInTransaction,
  resolveBrewSessionDocumentIdInTransaction = resolveApprovedBrewSessionDocumentIdInTransaction,
  mapBrewSessionDraft,
  validateBrewSessionRecord,
} = {}) {
  if (typeof client?.runTransaction !== "function") {
    throw new TypeError("FIRESTORE_REST_TRANSACTION_CLIENT_REQUIRED");
  }
  requiredText(projectId, "FIRESTORE_PROJECT_ID_REQUIRED");
  requiredText(databaseId, "FIRESTORE_DATABASE_ID_REQUIRED");
  if (typeof getAuthenticatedUid !== "function") {
    throw new TypeError("VERIFIED_FIREBASE_UID_PROVIDER_REQUIRED");
  }
  if (typeof resolveOwnerActorInTransaction !== "function") {
    throw new TypeError("APPROVED_OWNER_ACTOR_RESOLVER_REQUIRED");
  }
  if (typeof resolveBrewSessionDocumentIdInTransaction !== "function") {
    throw new TypeError("APPROVED_BREW_SESSION_LOCATOR_REQUIRED");
  }
  if (typeof mapBrewSessionDraft !== "function" ||
      typeof validateBrewSessionRecord !== "function") {
    throw new TypeError("APPROVED_BREW_SESSION_MAPPER_AND_VALIDATOR_REQUIRED");
  }

  const gatePort = createFirestoreRestHostSessionGateTransactionPort({
    projectId,
    databaseId,
  });

  const sessionPath = (documentId) =>
    "brew_sessions/" + requiredFirestoreDocumentId(documentId, "BREW_SESSION_DOCUMENT_ID_REQUIRED");

  function requireTransaction(tx) {
    if (typeof tx?.getDocument !== "function" || typeof tx?.stageWrite !== "function") {
      throw fail("HOST_SESSION_REST_TRANSACTION_REQUIRED");
    }
    return tx;
  }

  async function getVerifiedAuthUidBeforeTransaction() {
    // The injected provider must return the UID from a successfully verified
    // Firebase ID token. Capture and validate it once before opening a
    // retryable Firestore transaction; never reacquire it inside the callback.
    return assertFirebaseAuthUidDocumentId(
      await getAuthenticatedUid(),
      "AUTHENTICATED_UID_INVALID",
    );
  }

  async function resolveActor(tx, authUid) {
    requireTransaction(tx);
    const identity = await resolveOwnerActorInTransaction({ tx, authUid });
    if (!identity || identity.authUid !== authUid ||
        typeof identity.ownerUserId !== "string" || !identity.ownerUserId ||
        typeof identity.ownerActorId !== "string" || !identity.ownerActorId ||
        identity.lifecycleStatus !== "ACTIVE" ||
        identity.identityMappingVerified !== true ||
        identity.actorOwnershipVerified !== true ||
        identity.oneToOneVerified !== true) {
      throw fail("OWNER_ACTOR_MAPPING_UNVERIFIED");
    }
    if (identity.actorStatusVerified !== true) {
      throw fail("ACTOR_STATUS_UNVERIFIED");
    }

    // The composite resolver is the sole Actor Master physical reader. It
    // verifies the Actor locator, actor_id, actor_type and status within this
    // exact caller-owned transaction. Do not repeat the read through a second,
    // independently hard-coded actors/{actorId} path here.
    const actorId = requiredDocumentId(identity.ownerActorId, "ACTOR_ID_INVALID");

    return Object.freeze({
      authUid,
      ownerUserId: identity.ownerUserId,
      ownerActorId: actorId,
      ownerScopeId: actorId,
      lifecycleStatus: "ACTIVE",
      oneToOneVerified: true,
    });
  }

  async function resolveSessionDocument(tx, sessionId, identity) {
    const logicalId = requiredFirestoreDocumentId(sessionId, "BREW_SESSION_ID_INVALID");
    const locator = await resolveBrewSessionDocumentIdInTransaction({
      tx,
      sessionId: logicalId,
      ownerUserId: identity.ownerUserId,
      ownerActorId: identity.ownerActorId,
    });
    if (!locator || locator.mappingVerified !== true ||
        locator.sessionId !== logicalId ||
        locator.brewSessionId !== logicalId ||
        locator.documentId !== logicalId ||
        locator.ownerActorId !== identity.ownerActorId) {
      throw fail("BREW_SESSION_LOCATOR_UNVERIFIED");
    }
    return requiredDocumentId(locator.documentId, "BREW_SESSION_DOCUMENT_ID_INVALID");
  }

  function assertMappedBrewSession(record, sessionId, ownerActorId) {
    if (!record || typeof record !== "object" || Array.isArray(record) ||
        record.brew_session_id !== sessionId ||
        record.owner_actor_id !== ownerActorId) {
      throw fail("BREW_SESSION_PHYSICAL_MAPPING_INVALID");
    }
    for (const forbidden of ["authUid", "auth_uid", "ownerUserId", "owner_user_id", "external_identity_ref"]) {
      if (Object.hasOwn(record, forbidden)) throw fail("BREW_SESSION_IDENTITY_FIELD_REJECTED");
    }
    const validation = validateBrewSessionRecord(record);
    if (!validation || validation.valid !== true) {
      throw fail("BREW_SESSION_SCHEMA_VALIDATION_FAILED");
    }
    return record;
  }

  async function runCreateBrewSessionTransaction(work) {
    if (typeof work !== "function") throw new TypeError("HOST_CREATE_TRANSACTION_WORK_REQUIRED");
    const authUid = await getVerifiedAuthUidBeforeTransaction();
    const run = await client.runTransaction(async (restTx) => {
      let transactionIdentity = null;
      let createReplay = false;
      let replayGate = null;
      const getTransactionIdentity = async () => {
        if (!transactionIdentity) transactionIdentity = await resolveActor(restTx, authUid);
        return transactionIdentity;
      };
      const tx = Object.freeze({
        async resolveOwnerActor() {
          return getTransactionIdentity();
        },

        async createBrewSession({ sessionId, operationId, ownerActorId, sessionDraft } = {}) {
          // DEC-12B: operationId is correlation-only. Host Create replay identity
          // is the logical sessionId plus exact canonical mapped BrewSession record.
          requiredText(operationId, "HOST_CREATE_OPERATION_ID_REQUIRED");
          const identity = await getTransactionIdentity();
          if (identity.ownerActorId !== requiredText(ownerActorId, "OWNER_ACTOR_ID_REQUIRED")) {
            throw fail("SESSION_CREATE_OWNER_SCOPE_MISMATCH");
          }
          const documentId = await resolveSessionDocument(restTx, sessionId, identity);
          const path = sessionPath(documentId);
          const existing = await restTx.getDocument({ documentPath: path });
          const record = assertMappedBrewSession(
            mapBrewSessionDraft({ sessionId, ownerActorId, sessionDraft }),
            sessionId,
            ownerActorId,
          );
          if (existing) {
            const existingFields = decodeFields(existing.fields || {});
            assertMappedBrewSession(existingFields, sessionId, identity.ownerActorId);
            // Different operationIds still replay when the mapped record is
            // semantically identical; no Create operation marker is persisted.
            if (!sameValue(existingFields, record)) throw fail("BREW_SESSION_IDEMPOTENCY_CONFLICT");
            replayGate = await gatePort.readHostSessionGate({
              transaction: restTx,
              sessionId,
              sessionDocumentId: documentId,
              ownerScopeId: identity.ownerScopeId,
            });
            createReplay = true;
            return Object.freeze({
              sessionId,
              sessionDocumentId: documentId,
              replay: true,
              existingGate: replayGate,
            });
          }

          restTx.stageWrite({
            update: {
              name: firestoreDocumentName(projectId, databaseId, path),
              fields: encodeFields(record),
            },
            currentDocument: { exists: false },
          });
          return Object.freeze({ sessionId, sessionDocumentId: documentId, replay: false });
        },

        async stageOpenGate({ sessionId, sessionDocumentId, ownerScopeId } = {}) {
          const identity = await getTransactionIdentity();
          if (identity.ownerScopeId !== ownerScopeId) throw fail("SESSION_CREATE_GATE_OWNER_MISMATCH");
          if (createReplay) {
            if (!replayGate || replayGate.sessionId !== sessionId ||
                replayGate.ownerScopeId !== ownerScopeId) {
              throw fail("BREW_SESSION_CREATE_REPLAY_GATE_UNVERIFIED");
            }
            return replayGate;
          }
          const logical = gatePort.stageOpenGate({
            transaction: restTx,
            sessionId,
            sessionDocumentId,
            ownerScopeId,
          });
          return logical;
        },
      });
      return work(tx);
    });
    return run.result;
  }

  async function runHostCancelTransaction(work) {
    if (typeof work !== "function") throw new TypeError("HOST_CANCEL_TRANSACTION_WORK_REQUIRED");
    const authUid = await getVerifiedAuthUidBeforeTransaction();
    const run = await client.runTransaction(async (restTx) => {
      let verifiedScope = null;
      let stagedDecision = null;

      const tx = Object.freeze({
        async assertSessionOwner({ sessionId } = {}) {
          const identity = await resolveActor(restTx, authUid);
          const documentId = await resolveSessionDocument(restTx, sessionId, identity);
          const sessionDocument = await restTx.getDocument({
            documentPath: sessionPath(documentId),
          });
          if (!sessionDocument) throw fail("BREW_SESSION_NOT_FOUND");
          const fields = sessionDocument.fields || {};
          if (fields.brew_session_id?.stringValue !== sessionId ||
              fields.owner_actor_id?.stringValue !== identity.ownerActorId) {
            throw fail("SESSION_ACCESS_DENIED");
          }
          verifiedScope = Object.freeze({
            authorized: true,
            sessionId,
            ownerScopeId: identity.ownerScopeId,
            sessionDocumentId: documentId,
          });
          return verifiedScope;
        },

        async stageHostCancel(input = {}) {
          if (!verifiedScope || input.sessionDocumentId !== verifiedScope.sessionDocumentId ||
              input.ownerScopeId !== verifiedScope.ownerScopeId) {
            throw fail("HOST_CANCEL_SCOPE_NOT_VERIFIED");
          }
          stagedDecision = await gatePort.stageHostCancel({
            transaction: restTx,
            ...input,
          });
          return stagedDecision;
        },

        async persistHostCancelResult({ sessionId, sessionDocumentId, operationId, result } = {}) {
          if (!verifiedScope || !stagedDecision || stagedDecision.replay === true ||
              sessionId !== verifiedScope.sessionId ||
              sessionDocumentId !== verifiedScope.sessionDocumentId ||
              !stagedDecision.nextGate ||
              stagedDecision.nextGate.status !== "CANCEL_COMMITTED" ||
              !sameValue(stagedDecision.nextGate.result, result)) {
            throw fail("HOST_CANCEL_RESULT_NOT_STAGED_IN_SHARED_GATE");
          }
          if (stagedDecision.nextGate.winningOperationId !== operationId) {
            throw fail("HOST_CANCEL_OPERATION_ID_MISMATCH");
          }
          // stageHostCancel already staged the durable result in the shared
          // HostSessionGate document in this exact transaction. No second
          // Host result field/collection is introduced.
          return Object.freeze({ persisted: true, persistence: "SHARED_HOST_SESSION_GATE" });
        },
      });

      return work(tx);
    });
    return run.result;
  }

  return Object.freeze({
    runCreateBrewSessionTransaction,
    runHostCancelTransaction,
  });
}
