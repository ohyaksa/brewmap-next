import {
  encodeFirestoreOperationKey,
  encodeFirestoreSequenceKey,
} from "../../database/src/firestore-rest-transaction-client.mjs";
import {
  createOpenHostSessionGate,
  evaluateHostSessionGate,
} from "./host-session-gate.mjs";

import {verifyStoppedTimerSnapshot} from "./timer-authority-service.mjs";
import {requireAccountRecordScope,accountOwnsRecord} from "../../database/src/account-record-scope.mjs";

const EXTENSION_ID = "BM-SDB-RAE";
const EXTENSION_VERSION = "1.0.0";
const extensionVersion=field=>field==="owner_user_id"?"1.1.0":EXTENSION_VERSION;
const CONFIRMED = "SERVER_CONFIRMED";
const GATE_OPEN = "OPEN";

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredText(value, code) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value) {
    throw fail(code);
  }
  return value;
}

function requiredDocumentId(value, code = "BREW_SESSION_DOCUMENT_ID_INVALID") {
  const id = requiredText(value, code);
  if (id === "." || id === ".." || id.includes("/")) throw fail(code);
  return id;
}

function integer(value, code, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) throw fail(code);
  return value;
}

function readValue(value) {
  if (!value || typeof value !== "object") throw fail("FIRESTORE_VALUE_INVALID");
  if (Object.hasOwn(value, "stringValue")) return value.stringValue;
  if (Object.hasOwn(value, "integerValue")) {
    const result = Number(value.integerValue);
    if (!Number.isSafeInteger(result)) throw fail("FIRESTORE_INTEGER_UNSAFE");
    return result;
  }
  if (Object.hasOwn(value, "doubleValue")) {
    const result = Number(value.doubleValue);
    if (!Number.isFinite(result)) throw fail("FIRESTORE_DOUBLE_INVALID");
    return result;
  }
  if (Object.hasOwn(value, "booleanValue")) return value.booleanValue;
  if (Object.hasOwn(value, "nullValue")) return null;
  if (Object.hasOwn(value, "mapValue")) return readFields(value.mapValue?.fields || {});
  if (Object.hasOwn(value, "arrayValue")) {
    return (value.arrayValue?.values || []).map(readValue);
  }
  if (Object.hasOwn(value, "timestampValue")) return value.timestampValue;
  throw fail("FIRESTORE_VALUE_TYPE_UNSUPPORTED");
}

function readFields(fields) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw fail("FIRESTORE_FIELDS_INVALID");
  }
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, readValue(value)]));
}

function writeValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw fail("FIRESTORE_WRITE_NUMBER_INVALID");
    if (Number.isSafeInteger(value)) return { integerValue: String(value) };
    return { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(writeValue) } };
  if (value && typeof value === "object") return { mapValue: { fields: writeFields(value) } };
  throw fail("FIRESTORE_WRITE_VALUE_INVALID");
}

function writeFields(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw fail("FIRESTORE_WRITE_FIELDS_INVALID");
  }
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, writeValue(value)]));
}

function documentFields(document) {
  if (!document || typeof document !== "object" || typeof document.name !== "string") {
    throw fail("FIRESTORE_DOCUMENT_INVALID");
  }
  return readFields(document.fields || {});
}

function firestoreDocumentName(projectId, databaseId, relativePath) {
  requiredText(projectId, "FIRESTORE_PROJECT_ID_REQUIRED");
  requiredText(databaseId, "FIRESTORE_DATABASE_ID_REQUIRED");
  requiredText(relativePath, "FIRESTORE_DOCUMENT_PATH_REQUIRED");
  const segments = relativePath.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw fail("FIRESTORE_DOCUMENT_PATH_INVALID");
  }
  return "projects/" + projectId + "/databases/" + databaseId +
    "/documents/" + segments.join("/");
}

const ownerMatches=(record,ownerId,field="owner_actor_id")=>record?.[field]===ownerId&&!Object.hasOwn(record,field==="owner_actor_id"?"owner_user_id":"owner_actor_id");
function mapHead(document, sessionId, ownerId, ownerField="owner_actor_id") {
  if (!document) return null;
  const fields = documentFields(document);
  const result = {
    sessionId: fields.brew_session_id,
    ...(ownerField==="owner_user_id"?{ownerUserId:fields.owner_user_id}:{ownerActorId:fields.owner_actor_id}),
    status: fields.status,
    lastSequence: fields.last_sequence,
    elapsedBeforeCurrentRunMs: fields.elapsed_before_current_run_ms,
    runningSinceServerUtcMs: fields.running_since_server_utc_ms,
    lastConfirmedServerUtcMs: fields.last_confirmed_server_utc_ms,
  };
  if (fields.extension_id !== EXTENSION_ID || fields.extension_version !== extensionVersion(ownerField) ||
      fields.brew_session_id !== sessionId || !ownerMatches(fields,ownerId,ownerField) ||
      fields.authority !== CONFIRMED ||
      !["IDLE", "RUNNING", "PAUSED", "STOPPED"].includes(result.status)) {
    throw fail("TIMER_HEAD_UNVERIFIED");
  }
  integer(result.lastSequence, "TIMER_HEAD_SEQUENCE_INVALID");
  integer(result.elapsedBeforeCurrentRunMs, "TIMER_HEAD_ELAPSED_INVALID");
  if (result.runningSinceServerUtcMs !== null) integer(result.runningSinceServerUtcMs, "TIMER_HEAD_RUNNING_TIME_INVALID");
  if (result.lastConfirmedServerUtcMs !== null) integer(result.lastConfirmedServerUtcMs, "TIMER_HEAD_CONFIRMED_TIME_INVALID");
  return result;
}

function mapEvent(document, sessionId,ownerField="owner_actor_id") {
  const fields = documentFields(document);
  const event = {
    sessionId: fields.brew_session_id,
    eventId: fields.event_id,
    sequence: fields.sequence,
    type: fields.event_type,
    serverConfirmedAtMs: fields.server_confirmed_at_utc_ms,
    authority: fields.authority,
    operationId: fields.operation_id,
  };
  if (fields.extension_id !== EXTENSION_ID || fields.extension_version !== extensionVersion(ownerField) ||
      event.sessionId !== sessionId || event.authority !== CONFIRMED ||
      !["START", "PAUSE", "RESUME", "STOP"].includes(event.type)) {
    throw fail("TIMER_EVENT_UNVERIFIED");
  }
  requiredText(event.eventId, "TIMER_EVENT_ID_INVALID");
  requiredText(event.operationId, "TIMER_EVENT_OPERATION_ID_INVALID");
  integer(event.sequence, "TIMER_EVENT_SEQUENCE_INVALID", 1);
  const key = document.name.split("/").at(-1);
  if (key !== encodeFirestoreSequenceKey(event.sequence)) throw fail("TIMER_EVENT_KEY_SEQUENCE_MISMATCH");
  integer(event.serverConfirmedAtMs, "TIMER_EVENT_TIME_INVALID");
  return event;
}

function mapOperation(document, sessionId, scopeId, ownerField="owner_actor_id",authenticatedOwnerId=scopeId) {
  const fields = documentFields(document);
  const operation = {
    ownerId: authenticatedOwnerId,
    sessionId: fields.brew_session_id,
    operationId: fields.operation_id,
    canonicalRequest: fields.canonical_request,
    requestFingerprint: fields.request_fingerprint,
    result: fields.result,
  };
  if (fields.extension_id !== EXTENSION_ID || fields.extension_version !== extensionVersion(ownerField) ||
      operation.sessionId !== sessionId || !ownerMatches(fields,scopeId,ownerField)) {
    throw fail("TIMER_OPERATION_UNVERIFIED");
  }
  requiredText(operation.operationId, "TIMER_OPERATION_ID_INVALID");
  if (document.name.split("/").at(-1) !== encodeFirestoreOperationKey(operation.operationId)) {
    throw fail("TIMER_OPERATION_KEY_MISMATCH");
  }
  requiredText(operation.canonicalRequest, "TIMER_OPERATION_CANONICAL_INVALID");
  if (typeof operation.requestFingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(operation.requestFingerprint)) {
    throw fail("TIMER_OPERATION_FINGERPRINT_INVALID");
  }
  if (!operation.result || typeof operation.result !== "object" ||
      fields.command !== operation.result.command ||
      fields.expected_sequence !== operation.result.expectedSequence) {
    throw fail("TIMER_OPERATION_RESULT_INVALID");
  }
  return operation;
}

function mapGate(document, sessionId, scopeId, ownerField="owner_actor_id") {
  if (!document) throw fail("HOST_SESSION_GATE_UNAVAILABLE");
  const fields = documentFields(document);
  if (fields.extension_id !== EXTENSION_ID || fields.extension_version !== extensionVersion(ownerField) ||
      fields.brew_session_id !== sessionId || !ownerMatches(fields,scopeId,ownerField)) {
    throw fail("HOST_SESSION_GATE_UNVERIFIED");
  }
  if (!["OPEN", "START_COMMITTED", "CANCEL_COMMITTED"].includes(fields.status)) {
    throw fail("HOST_SESSION_GATE_STATE_INVALID");
  }
  integer(fields.gate_revision, "HOST_SESSION_GATE_REVISION_INVALID", 0);
  const logical = Object.freeze({
    ownerScopeId: scopeId,
    sessionId: fields.brew_session_id,
    status: fields.status,
    winnerKind: fields.winner_kind,
    winningOperationId: fields.winning_operation_id,
    requestFingerprint: fields.request_fingerprint,
    committedAtMs: fields.committed_at_server_utc_ms,
    result: fields.result,
  });
  return {
    exists: true,
    status: fields.status,
    revision: fields.gate_revision,
    updateTime: document.updateTime,
    fields,
    logical,
  };
}

function serializeGate(nextGate, scopeId, sessionId, revision, ownerField="owner_actor_id") {
  return {
    extension_id: EXTENSION_ID,
    extension_version: extensionVersion(ownerField),
    brew_session_id: sessionId,
    [ownerField]: scopeId,
    gate_revision: integer(revision, "HOST_SESSION_GATE_REVISION_INVALID", 0),
    status: nextGate.status,
    winner_kind: nextGate.winnerKind,
    winning_operation_id: nextGate.winningOperationId,
    request_fingerprint: nextGate.requestFingerprint,
    committed_at_server_utc_ms: nextGate.committedAtMs,
    result: nextGate.result,
  };
}

function serializeHead(head, scopeId, ownerField="owner_actor_id") {
  return {
    extension_id: EXTENSION_ID,
    extension_version: extensionVersion(ownerField),
    brew_session_id: head.sessionId,
    [ownerField]: scopeId,
    authority: CONFIRMED,
    status: head.status,
    last_sequence: integer(head.lastSequence, "TIMER_HEAD_SEQUENCE_INVALID"),
    elapsed_before_current_run_ms: integer(head.elapsedBeforeCurrentRunMs, "TIMER_HEAD_ELAPSED_INVALID"),
    running_since_server_utc_ms: head.runningSinceServerUtcMs,
    last_confirmed_server_utc_ms: head.lastConfirmedServerUtcMs,
    updated_at_server_utc_ms: integer(head.lastConfirmedServerUtcMs ?? 0, "TIMER_HEAD_UPDATED_TIME_INVALID"),
  };
}

function serializeEvent(event, scopeId, ownerField="owner_actor_id") {
  return {
    extension_id: EXTENSION_ID,
    extension_version: extensionVersion(ownerField),
    brew_session_id: event.sessionId,
    [ownerField]: scopeId,
    event_id: event.eventId,
    sequence: integer(event.sequence, "TIMER_EVENT_SEQUENCE_INVALID", 1),
    event_type: event.type,
    server_confirmed_at_utc_ms: integer(event.serverConfirmedAtMs, "TIMER_EVENT_TIME_INVALID"),
    authority: CONFIRMED,
    operation_id: event.operationId,
  };
}

function serializeOperation(operation,scopeId=operation.ownerId,ownerField="owner_actor_id") {
  return {
    extension_id: EXTENSION_ID,
    extension_version: extensionVersion(ownerField),
    brew_session_id: operation.sessionId,
    [ownerField]: scopeId,
    operation_id: operation.operationId,
    canonical_request: operation.canonicalRequest,
    request_fingerprint: operation.requestFingerprint,
    command: operation.result.command,
    expected_sequence: operation.result.expectedSequence,
    result: operation.result,
    committed_at_server_utc_ms: integer(operation.result.serverNowUtcMs, "TIMER_OPERATION_COMMIT_TIME_INVALID"),
  };
}

/**
 * Transaction-scoped HostSessionGate writer helpers for the BrewSession service.
 *
 * These helpers never start their own transaction. The Host/BrewSession service
 * must pass the exact REST transaction object that also creates BrewSession or
 * commits its Host Cancel result/event. This keeps OPEN initialization and
 * Cancel arbitration on the same serialization boundary as Timer START.
 */
export function createFirestoreRestHostSessionGateTransactionPort({
  projectId,
  databaseId = "(default)",
} = {}) {
  requiredText(projectId, "FIRESTORE_PROJECT_ID_REQUIRED");
  requiredText(databaseId, "FIRESTORE_DATABASE_ID_REQUIRED");

  const gatePath = (sessionDocumentId) =>
    "brew_sessions/" + requiredDocumentId(sessionDocumentId, "BREW_SESSION_DOCUMENT_ID_REQUIRED") +
    "/host_session_gate/current";

  function requireTransaction(transaction) {
    if (typeof transaction?.getDocument !== "function" ||
        typeof transaction?.stageWrite !== "function") {
      throw new TypeError("HOST_SESSION_GATE_TRANSACTION_REQUIRED");
    }
    return transaction;
  }

  function stageGate(transaction, sessionDocumentId, sessionId, ownerScopeId, nextGate, revision, previousDocument,ownerField="owner_actor_id") {
    const relativePath = gatePath(sessionDocumentId);
    const name = firestoreDocumentName(projectId, databaseId, relativePath);
    const data = serializeGate(nextGate, ownerScopeId, sessionId, revision,ownerField);
    const write = {
      update: { name, fields: writeFields(data) },
      currentDocument: previousDocument
        ? { updateTime: previousDocument.updateTime }
        : { exists: false },
    };
    if (previousDocument && typeof previousDocument.updateTime !== "string") {
      throw fail("FIRESTORE_UPDATE_TIME_MISSING");
    }
    transaction.stageWrite(write);
  }

  return Object.freeze({
    /**
     * Read and verify the shared Gate using the caller-owned transaction.
     * This is used only for exact Host/BrewSession create replay; it never writes.
     */
    async readHostSessionGate({ transaction, sessionId, sessionDocumentId, ownerScopeId,ownerField="owner_actor_id" } = {}) {
      requireTransaction(transaction);
      requiredText(ownerScopeId, "OWNER_SCOPE_ID_REQUIRED");
      requiredText(sessionDocumentId, "BREW_SESSION_DOCUMENT_ID_REQUIRED");
      const document = await transaction.getDocument({
        documentPath: gatePath(sessionDocumentId),
      });
      return mapGate(document, sessionId, ownerScopeId,ownerField).logical;
    },

    /**
     * Call inside the same transaction that creates the BrewSession document.
     * This method stages exactly one OPEN Gate and never invents an existing one.
     */
    stageOpenGate({ transaction, sessionId, sessionDocumentId, ownerScopeId,ownerField="owner_actor_id" } = {}) {
      requireTransaction(transaction);
      requiredText(ownerScopeId, "OWNER_SCOPE_ID_REQUIRED");
      requiredText(sessionDocumentId, "BREW_SESSION_DOCUMENT_ID_REQUIRED");
      const logical = createOpenHostSessionGate({ ownerScopeId, sessionId });
      stageGate(transaction, sessionDocumentId, sessionId, ownerScopeId, logical, 0, null,ownerField);
      return logical;
    },

    /**
     * Call before staging any writes in the Host Cancel transaction. The caller
     * must use a trusted server UTC and persist its own Host Cancel result/event
     * in this same transaction. Exact replay returns the stored Gate result
     * without staging another Gate write.
     */
    async stageHostCancel({
      transaction,
      sessionId,
      sessionDocumentId,
      ownerScopeId,
      ownerField="owner_actor_id",
      operationId,
      requestFingerprint,
      committedAtMs,
      result,
    } = {}) {
      requireTransaction(transaction);
      requiredText(ownerScopeId, "OWNER_SCOPE_ID_REQUIRED");
      requiredText(sessionDocumentId, "BREW_SESSION_DOCUMENT_ID_REQUIRED");
      const document = await transaction.getDocument({
        documentPath: gatePath(sessionDocumentId),
      });
      const current = mapGate(document, sessionId, ownerScopeId,ownerField);
      const decision = evaluateHostSessionGate({
        gate: current.logical,
        ownerScopeId,
        sessionId,
        action: "HOST_CANCEL",
        operationId,
        requestFingerprint,
        committedAtMs,
        result,
      });
      if (!decision.allowed) {
        const error = new Error("HostSessionGate rejected Host Cancel");
        error.code = decision.winnerKind === "TIMER_START"
          ? "TIMER_START_WON"
          : "HOST_CANCEL_REJECTED";
        throw error;
      }
      if (decision.replay) return decision;
      if (!decision.nextGate || decision.nextGate.status !== "CANCEL_COMMITTED") {
        throw fail("HOST_SESSION_GATE_CANCEL_TRANSITION_INVALID");
      }
      stageGate(
        transaction,
        sessionDocumentId,
        sessionId,
        ownerScopeId,
        decision.nextGate,
        current.revision + 1,
        document,
        ownerField,
      );
      return decision;
    },
  });
}

export function createFirestoreRestTimerPersistence({
  client,
  projectId,
  databaseId = "(default)",
  getAuthenticatedUid,
  resolveOwnerActorInTransaction,
  resolveAccountRecordScopeInTransaction,
  now = () => Date.now(),
  hostCancelGateIntegrationVerified = false,
} = {}) {
  if (typeof client?.runTransaction !== "function") throw new TypeError("FIRESTORE_REST_TRANSACTION_CLIENT_REQUIRED");
  requiredText(projectId, "FIRESTORE_PROJECT_ID_REQUIRED");
  requiredText(databaseId, "FIRESTORE_DATABASE_ID_REQUIRED");
  if (typeof getAuthenticatedUid !== "function") throw new TypeError("VERIFIED_FIREBASE_UID_PROVIDER_REQUIRED");
  if (typeof resolveOwnerActorInTransaction !== "function"&&typeof resolveAccountRecordScopeInTransaction!=="function") {
    throw new TypeError("OWNER_ACTOR_TRANSACTION_RESOLVER_REQUIRED");
  }
  const sessionPath = (sessionDocumentId) =>
    "brew_sessions/" + requiredDocumentId(sessionDocumentId, "BREW_SESSION_DOCUMENT_ID_REQUIRED");
  const headPath = (sessionDocumentId) => sessionPath(sessionDocumentId) + "/timer_lifecycle/current";
  const eventCollectionParent = (sessionDocumentId) => sessionPath(sessionDocumentId);
  const eventPath = (sessionDocumentId, sequence) =>
    sessionPath(sessionDocumentId) + "/timer_lifecycle_events/" + encodeFirestoreSequenceKey(sequence);
  const operationPath = (sessionDocumentId, operationId) =>
    sessionPath(sessionDocumentId) + "/timer_operations/" + encodeFirestoreOperationKey(operationId);
  const gatePath = (sessionDocumentId) => sessionPath(sessionDocumentId) + "/host_session_gate/current";

  function queryEvents(tx, sessionDocumentId) {
    return tx.runQuery({
      parentDocumentPath: eventCollectionParent(sessionDocumentId),
      collectionId: "timer_lifecycle_events",
      structuredQuery: {
        from: [{ collectionId: "timer_lifecycle_events" }],
        orderBy: [{ field: { fieldPath: "sequence" }, direction: "ASCENDING" }],
      },
    });
  }

  async function verifyOwnerAndSession(tx, ownerId, sessionId) {
    const authUid = requiredText(await getAuthenticatedUid(), "AUTHENTICATED_UID_REQUIRED");
    const account=typeof resolveAccountRecordScopeInTransaction==="function"?requireAccountRecordScope(await resolveAccountRecordScopeInTransaction({tx,authUid}),authUid):null;
    if(account&&account.ownerUserId!==ownerId)throw fail("SESSION_ACCESS_DENIED");
    const identity = account??await resolveOwnerActorInTransaction({ tx, authUid });
    if (!account&&(!identity || identity.authUid !== authUid ||
        typeof identity.ownerUserId !== "string" || !identity.ownerUserId ||
        typeof identity.ownerActorId !== "string" || !identity.ownerActorId ||
        identity.ownerActorId !== ownerId ||
        identity.lifecycleStatus !== "ACTIVE" ||
        identity.identityMappingVerified !== true ||
        identity.actorOwnershipVerified !== true ||
        identity.oneToOneVerified !== true)) {
      throw fail("OWNER_ACTOR_MAPPING_UNVERIFIED");
    }
    if (!account&&identity.actorStatusVerified !== true) throw fail("ACTOR_STATUS_UNVERIFIED");

    // The composite resolver is the sole Actor Master reader. Do not perform
    // a second actors/{actor_id} read in the Timer persistence adapter.

    // Logical BrewSession ID is also the Firestore document ID.
    const logicalSessionId = requiredDocumentId(sessionId, "SESSION_ID_REQUIRED");
    const sessionDocument = await tx.getDocument({
      documentPath: sessionPath(logicalSessionId),
    });
    if (!sessionDocument) throw fail("BREW_SESSION_NOT_FOUND");
    const sessionFields = documentFields(sessionDocument);
    const sessionDocumentId = sessionDocument.name.split("/documents/").at(-1);
    if (sessionDocumentId !== "brew_sessions/" + logicalSessionId ||
        sessionFields.brew_session_id !== logicalSessionId ||
        !(account?accountOwnsRecord(sessionFields,account,{requirePrivate:false}):ownerMatches(sessionFields,identity.ownerActorId))) {
      throw fail("SESSION_ACCESS_DENIED");
    }
    return Object.freeze({
      authUid,
      ownerUserId: identity.ownerUserId,
      ownerScopeId: account&&Object.hasOwn(sessionFields,"owner_user_id")?account.ownerUserId:account?account.legacyRecordOwnerId:identity.ownerActorId,
      ownerField: account&&Object.hasOwn(sessionFields,"owner_user_id")?"owner_user_id":"owner_actor_id",
      sessionDocument,
      sessionDocumentId: logicalSessionId,
    });
  }

  async function readSnapshot(tx, sessionId, sessionDocumentId, scopeId,ownerField="owner_actor_id") {
    const headDocument = await tx.getDocument({ documentPath: headPath(sessionDocumentId) });
    const eventDocuments = await queryEvents(tx, sessionDocumentId);
    if(headDocument&&!ownerMatches(documentFields(headDocument),scopeId,ownerField))throw fail("TIMER_HEAD_OWNER_MISMATCH");
    const head = mapHead(headDocument, sessionId,scopeId,ownerField);
    const events = eventDocuments.map((document) => {
      const event = mapEvent(document, sessionId,ownerField);
      if (!ownerMatches(documentFields(document),scopeId,ownerField)) throw fail("TIMER_EVENT_OWNER_MISMATCH");
      return event;
    });
    events.sort((left, right) => left.sequence - right.sequence);
    return Object.freeze({
      sessionId,
      head,
      headDocument,
      events,
      authoritativeLastSequence: head?.lastSequence ?? 0,
      serverNowUtcMs: integer(now(), "TIMER_SERVER_TIME_INVALID"),
    });
  }

  function stageSet(tx, relativePath, data, previousDocument) {
    const name = firestoreDocumentName(projectId, databaseId, relativePath);
    const write = {
      update: { name, fields: writeFields(data) },
      currentDocument: previousDocument
        ? { updateTime: previousDocument.updateTime }
        : { exists: false },
    };
    if (previousDocument && typeof previousDocument.updateTime !== "string") {
      throw fail("FIRESTORE_UPDATE_TIME_MISSING");
    }
    tx.stageWrite(write);
  }

  async function resolveAuthenticatedOwnerId() {
    const authUid = requiredText(await getAuthenticatedUid(), "AUTHENTICATED_UID_REQUIRED");
    const run = await client.runTransaction(async (restTx) => {
      if(typeof resolveAccountRecordScopeInTransaction==="function")return requireAccountRecordScope(await resolveAccountRecordScopeInTransaction({tx:restTx,authUid}),authUid).ownerUserId;
      const identity = await resolveOwnerActorInTransaction({
        tx: restTx,
        authUid,
      });
      if (!identity || identity.authUid !== authUid ||
          typeof identity.ownerUserId !== "string" || !identity.ownerUserId ||
          typeof identity.ownerActorId !== "string" || !identity.ownerActorId ||
          identity.lifecycleStatus !== "ACTIVE" || identity.oneToOneVerified !== true) {
        throw fail("OWNER_ACTOR_MAPPING_UNVERIFIED");
      }
      return identity.ownerActorId;
    });
    return requiredText(run.result, "OWNER_ACTOR_ID_REQUIRED");
  }

  async function readConsistentLifecycle({ ownerId, sessionId } = {}) {
    requiredText(ownerId, "OWNER_ACTOR_ID_REQUIRED");
    requiredText(sessionId, "SESSION_ID_REQUIRED");
    const run = await client.runTransaction(async (restTx) => {
      const owner = await verifyOwnerAndSession(restTx, ownerId, sessionId);
      return readSnapshot(restTx, sessionId, owner.sessionDocumentId, owner.ownerScopeId,owner.ownerField);
    });
    return run.result;
  }

  // Result persistence reuses the existing identity/session checks and full
  // lifecycle replay inside its own transaction; this method never writes.
  async function readStoppedSessionInTransaction(restTx,{ownerId,sessionId}){
    const owner=await verifyOwnerAndSession(restTx,ownerId,sessionId);
    const snapshot=await readSnapshot(restTx,sessionId,owner.sessionDocumentId,owner.ownerScopeId,owner.ownerField);
    const terminal=verifyStoppedTimerSnapshot(snapshot,sessionId);
    const gate=mapGate(await restTx.getDocument({documentPath:gatePath(owner.sessionDocumentId)}),sessionId,owner.ownerScopeId,owner.ownerField).logical;
    if(gate.status!=="START_COMMITTED"||gate.winnerKind!=="TIMER_START"||gate.winningOperationId!==snapshot.events[0]?.operationId||gate.committedAtMs!==snapshot.events[0]?.serverConfirmedAtMs)throw fail("RESULT_GATE_UNVERIFIED");
    return Object.freeze({session:documentFields(owner.sessionDocument),...(owner.ownerField==="owner_user_id"?{ownerUserId:owner.ownerScopeId}:{ownerActorId:owner.ownerScopeId}),terminal});
  }
  async function runLifecycleTransaction(scope, work) {
    const ownerId = requiredText(scope?.ownerId, "OWNER_ACTOR_ID_REQUIRED");
    const sessionId = requiredText(scope?.sessionId, "SESSION_ID_REQUIRED");
    if (typeof work !== "function") throw new TypeError("LIFECYCLE_TRANSACTION_WORK_REQUIRED");

    const run = await client.runTransaction(async (restTx) => {
      let verifiedOwner = null;
      let sessionVerified = false;
      let currentSnapshot = null;
      let gateDocument = null;
      let gateState = null;

      const tx = Object.freeze({
        async assertSessionOwner({ ownerId: requestedOwnerId, sessionId: requestedSessionId }) {
          if (requestedOwnerId !== ownerId || requestedSessionId !== sessionId) {
            throw fail("SESSION_ACCESS_DENIED");
          }
          verifiedOwner = await verifyOwnerAndSession(restTx, ownerId, sessionId);
          sessionVerified = true;
          return Object.freeze({
            authorized: true,
            ownerScopeId: verifiedOwner.ownerScopeId,
          });
        },
        async readOperation({ ownerId: requestedOwnerId, sessionId: requestedSessionId, operationId }) {
          if (!sessionVerified || requestedOwnerId !== ownerId || requestedSessionId !== sessionId) {
            throw fail("TIMER_TRANSACTION_SCOPE_NOT_VERIFIED");
          }
          requiredText(operationId, "TIMER_OPERATION_ID_REQUIRED");
          const document = await restTx.getDocument({
            documentPath: operationPath(verifiedOwner.sessionDocumentId, operationId),
          });
          return document ? mapOperation(document, sessionId, verifiedOwner.ownerScopeId,verifiedOwner.ownerField,ownerId) : null;
        },
        async readConsistentLifecycle() {
          if (!sessionVerified || !verifiedOwner) throw fail("TIMER_TRANSACTION_SCOPE_NOT_VERIFIED");
          currentSnapshot = await readSnapshot(restTx, sessionId, verifiedOwner.sessionDocumentId, verifiedOwner.ownerScopeId,verifiedOwner.ownerField);
          return currentSnapshot;
        },
        async readHostSessionGate() {
          if (!sessionVerified || !verifiedOwner || !currentSnapshot) {
            throw fail("HOST_SESSION_GATE_SCOPE_NOT_VERIFIED");
          }
          if (!gateState) {
            gateDocument = await restTx.getDocument({ documentPath: gatePath(verifiedOwner.sessionDocumentId) });
            gateState = mapGate(gateDocument, sessionId, verifiedOwner.ownerScopeId,verifiedOwner.ownerField);
          }
          return gateState.logical;
        },
        async commitLifecycleTransition({ event, head, operation, gateTransition }) {
          if (!sessionVerified || !verifiedOwner || !currentSnapshot || !gateState) {
            throw fail("TIMER_TRANSACTION_SCOPE_NOT_VERIFIED");
          }
          if (operation?.ownerId !== ownerId || operation?.sessionId !== sessionId ||
              operation?.ownerScopeId !== verifiedOwner.ownerScopeId ||
              event?.sessionId !== sessionId || head?.sessionId !== sessionId) {
            throw fail("TIMER_TRANSACTION_SCOPE_MISMATCH");
          }
          if (event.sequence !== currentSnapshot.authoritativeLastSequence + 1) {
            throw fail("TIMER_EVENT_SEQUENCE_MISMATCH");
          }
          if (!gateTransition || gateTransition.allowed !== true) {
            throw fail("HOST_SESSION_GATE_TRANSITION_REJECTED");
          }

          const nextGate = gateTransition.nextGate ?? null;
          if (event.type === "START") {
            if (hostCancelGateIntegrationVerified !== true) {
              throw fail("HOST_CANCEL_GATE_WRITER_UNVERIFIED");
            }
            if (!nextGate || nextGate.status !== "START_COMMITTED" ||
                nextGate.winnerKind !== "TIMER_START" ||
                nextGate.ownerScopeId !== verifiedOwner.ownerScopeId ||
                nextGate.sessionId !== sessionId ||
                nextGate.winningOperationId !== operation.operationId ||
                nextGate.requestFingerprint !== operation.requestFingerprint) {
              throw fail("HOST_SESSION_GATE_START_TRANSITION_INVALID");
            }
          } else if (nextGate !== null) {
            throw fail("HOST_SESSION_GATE_NON_START_MUTATION_REJECTED");
          }

          // All reads are complete before the first staged write.
          if (nextGate) {
            stageSet(
              restTx,
              gatePath(verifiedOwner.sessionDocumentId),
              serializeGate(nextGate, verifiedOwner.ownerScopeId, sessionId, gateState.revision + 1,verifiedOwner.ownerField),
              gateDocument,
            );
          }
          stageSet(restTx, eventPath(verifiedOwner.sessionDocumentId, event.sequence), serializeEvent(event, verifiedOwner.ownerScopeId,verifiedOwner.ownerField), null);
          stageSet(restTx, headPath(verifiedOwner.sessionDocumentId), serializeHead(head, verifiedOwner.ownerScopeId,verifiedOwner.ownerField), currentSnapshot.headDocument);
          stageSet(restTx, operationPath(verifiedOwner.sessionDocumentId, operation.operationId), serializeOperation(operation,verifiedOwner.ownerScopeId,verifiedOwner.ownerField), null);
        },
      });
      return work(tx);
    });

    return run.result;
  }

  return Object.freeze({
    resolveAuthenticatedOwnerId,
    readConsistentLifecycle,
    readStoppedSessionInTransaction,
    runLifecycleTransaction,
  });
}
