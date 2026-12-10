import { createFirestoreRestHostSessionGateTransactionPort } from "./firestore-rest-timer-persistence.mjs";
import { assertFirebaseAuthUidDocumentId } from "../../database/src/user-account-actor-binding.mjs";
import { isServerCalculatedHostResolver } from "../../database/src/calculated-host-session-resolver.mjs";
import {requireAccountRecordScope,accountOwnsRecord} from "../../database/src/account-record-scope.mjs";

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

function assertFirestoreDocumentPath(value) {
  const path = requiredText(value, "BREW_SESSION_DEVICE_LOCATOR_INVALID");
  const segments = path.split("/");
  if (path.startsWith("/") || segments.length < 2 || segments.length % 2 !== 0 ||
      segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw fail("BREW_SESSION_DEVICE_LOCATOR_INVALID");
  }
  return path;
}

async function assertCanonicalDeviceReference(transaction, record, getDeviceMasterDocumentPath) {
  const deviceId = requiredDocumentId(record?.device_id, "BREW_SESSION_DEVICE_REFERENCE_INVALID");
  if (typeof getDeviceMasterDocumentPath !== "function") {
    throw fail("BREW_SESSION_DEVICE_LOCATOR_UNCONFIGURED");
  }
  const documentPath = assertFirestoreDocumentPath(getDeviceMasterDocumentPath({ deviceId, record }));
  const device = await transaction.getDocument({ documentPath });
  if (!device) throw fail("BREW_SESSION_DEVICE_REFERENCE_NOT_FOUND");
  const storedPath = device.name?.split("/documents/").at(-1);
  if (storedPath !== documentPath || device.fields?.device_id?.stringValue !== deviceId) {
    throw fail("BREW_SESSION_DEVICE_REFERENCE_INVALID");
  }
}

function actorFields(document) {
  const fields = document?.fields || {};
  return {
    actorId: fields.actor_id?.stringValue,
    actorType: fields.actor_type?.stringValue,
    status: fields.status?.stringValue,
  };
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
  resolveAccountRecordScopeInTransaction,
  mapBrewSessionDraft,
  validateBrewSessionRecord,
  getDeviceMasterDocumentPath,
  resolveCalculatedSessionRecord,
} = {}) {
  if (typeof client?.runTransaction !== "function") {
    throw new TypeError("FIRESTORE_REST_TRANSACTION_CLIENT_REQUIRED");
  }
  requiredText(projectId, "FIRESTORE_PROJECT_ID_REQUIRED");
  // Explicitly isolated until the production Host locator/config is separately approved.
  if (resolveCalculatedSessionRecord !== undefined && (typeof resolveCalculatedSessionRecord !== "function" || (projectId !== "demo-brewmap-next" && !(projectId === "brewmap-next" && databaseId === "(default)" && isServerCalculatedHostResolver(resolveCalculatedSessionRecord))))) throw fail("CALCULATED_HOST_ISOLATED_ONLY");
  requiredText(databaseId, "FIRESTORE_DATABASE_ID_REQUIRED");
  if (typeof getAuthenticatedUid !== "function") {
    throw new TypeError("VERIFIED_FIREBASE_UID_PROVIDER_REQUIRED");
  }
  if (typeof resolveOwnerActorInTransaction !== "function"&&typeof resolveAccountRecordScopeInTransaction!=="function") {
    throw new TypeError("APPROVED_OWNER_ACTOR_RESOLVER_REQUIRED");
  }
  // BrewSession mapper/validator are required only for Host Create.
  // Host Cancel can safely operate on an existing, already mapped Session.

  const gatePort = createFirestoreRestHostSessionGateTransactionPort({
    projectId,
    databaseId,
  });

  const sessionPath = (sessionId) =>
    "brew_sessions/" + requiredDocumentId(sessionId, "BREW_SESSION_DOCUMENT_ID_REQUIRED");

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
    if(typeof resolveAccountRecordScopeInTransaction==="function")return requireAccountRecordScope(await resolveAccountRecordScopeInTransaction({tx,authUid}),authUid);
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
    if (identity.actorStatusVerified !== true) throw fail("ACTOR_STATUS_UNVERIFIED");

    // The composite resolver is the sole Actor Master reader. It verifies
    // actors/{actor_id}, actor_id, actor_type and exact status "active"
    // inside this same caller-owned Firestore transaction.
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
    // BM-00-DEC-20261201-001: logical brew_session_id is the Firestore
    // document ID. No alias, injected locator, or secondary mapping is used.
    requireTransaction(tx);
    const logicalId = requiredDocumentId(sessionId, "SESSION_ID_REQUIRED");
    requiredDocumentId(identity?.ownerActorId??identity?.ownerUserId, "OWNER_SCOPE_ID_REQUIRED");
    return logicalId;
  }

  function assertMappedBrewSession(record, sessionId, ownerScopeId,ownerField="owner_actor_id") {
    if (typeof mapBrewSessionDraft !== "function" ||
        typeof validateBrewSessionRecord !== "function") {
      throw fail("HOST_SESSION_BREW_SESSION_MAPPER_UNAVAILABLE");
    }
    if (!record || typeof record !== "object" || Array.isArray(record) ||
        record.brew_session_id !== sessionId ||
        record[ownerField] !== ownerScopeId||Object.hasOwn(record,ownerField==="owner_user_id"?"owner_actor_id":"owner_user_id")) {
      throw fail("BREW_SESSION_PHYSICAL_MAPPING_INVALID");
    }
    for (const forbidden of ["authUid", "auth_uid", "ownerUserId", "external_identity_ref"]) {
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
      let selectedOwner=null;
      const getTransactionIdentity = async () => {
        if (!transactionIdentity) transactionIdentity = await resolveActor(restTx, authUid);
        return transactionIdentity;
      };
      const tx = Object.freeze({
        ...(typeof resolveAccountRecordScopeInTransaction==="function"?{async resolveAccountOwner({sessionId}){
          const identity=await getTransactionIdentity();
          const existing=await restTx.getDocument({documentPath:sessionPath(sessionId)});
          const record=existing?decodeFields(existing.fields||{}):null;
          if(record&&(!accountOwnsRecord(record,identity,{requirePrivate:false})||record.brew_session_id!==sessionId))throw fail("SESSION_ACCESS_DENIED");
          const ownerField=record&&Object.hasOwn(record,"owner_actor_id")?"owner_actor_id":"owner_user_id";
          const ownerScopeId=ownerField==="owner_user_id"?identity.ownerUserId:identity.legacyRecordOwnerId;
          selectedOwner={ownerField,ownerScopeId};return {...identity,ownerScopeId};
        }}:{}),
        async resolveOwnerActor() {
          return getTransactionIdentity();
        },

        async createBrewSession({ sessionId, operationId, ownerActorId, ownerUserId,sessionDraft } = {}) {
          // DEC-12B: operationId is correlation-only. Host Create replay identity
          // is the logical sessionId plus exact canonical mapped BrewSession record.
          requiredText(operationId, "HOST_CREATE_OPERATION_ID_REQUIRED");
          const identity = await getTransactionIdentity();
          const account=typeof resolveAccountRecordScopeInTransaction==="function";
          if (account?(!selectedOwner||ownerUserId!==identity.ownerUserId||ownerActorId!==undefined):identity.ownerActorId !== requiredText(ownerActorId, "OWNER_ACTOR_ID_REQUIRED")) {
            throw fail("SESSION_CREATE_OWNER_SCOPE_MISMATCH");
          }
          const documentId = await resolveSessionDocument(restTx, sessionId, identity);
          const path = sessionPath(documentId);
          const existing = await restTx.getDocument({ documentPath: path });
          const ownerField=account?selectedOwner.ownerField:"owner_actor_id",ownerScopeId=account?selectedOwner.ownerScopeId:ownerActorId;
          if(account&&existing&&!accountOwnsRecord(decodeFields(existing.fields||{}),identity,{requirePrivate:false}))throw fail("SESSION_ACCESS_DENIED");
          if(account&&!resolveCalculatedSessionRecord&&ownerField!=="owner_user_id")throw fail("LEGACY_SESSION_REPLAY_REQUIRES_CALCULATED_RESOLVER");
          const record = assertMappedBrewSession(
            resolveCalculatedSessionRecord ? await resolveCalculatedSessionRecord({transaction:restTx,sessionId,...(account?{accountOwner:identity}:{ownerActorId}),sessionDraft,existingRecord:existing?decodeFields(existing.fields || {}):null}) : mapBrewSessionDraft({ sessionId,...(account?{ownerUserId}:{ownerActorId}),sessionDraft }),
            sessionId,
            ownerScopeId,ownerField,
          );
          if (existing) {
            const existingFields = decodeFields(existing.fields || {});
            // Different operationIds still replay when the mapped record is
            // semantically identical; no Create operation marker is persisted.
            if (!sameValue(existingFields, record)) throw fail("BREW_SESSION_IDEMPOTENCY_CONFLICT");
            replayGate = await gatePort.readHostSessionGate({
              transaction: restTx,
              sessionId,
              sessionDocumentId: documentId,
              ownerScopeId,ownerField,
            });
            createReplay = true;
            return Object.freeze({
              sessionId,
              sessionDocumentId: documentId,
              replay: true,
              existingGate: replayGate,
            });
          }

          // Canonical Device Master validation and the Session/Gate writes share
          // this exact transaction. A missing or mismatched reference aborts all writes.
          await assertCanonicalDeviceReference(restTx, record, getDeviceMasterDocumentPath);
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
          const expected=selectedOwner??{ownerScopeId:identity.ownerScopeId,ownerField:"owner_actor_id"};
          if (expected.ownerScopeId !== ownerScopeId) throw fail("SESSION_CREATE_GATE_OWNER_MISMATCH");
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
            ownerScopeId,ownerField:expected.ownerField,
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
          const fields = decodeFields(sessionDocument.fields || {}),account=typeof resolveAccountRecordScopeInTransaction==="function";
          if (sessionDocument.name!==firestoreDocumentName(projectId,databaseId,sessionPath(documentId))||fields.brew_session_id !== sessionId ||
              !(account?accountOwnsRecord(fields,identity,{requirePrivate:false}):fields.owner_actor_id===identity.ownerActorId&&!Object.hasOwn(fields,"owner_user_id"))) {
            throw fail("SESSION_ACCESS_DENIED");
          }
          verifiedScope = Object.freeze({
            authorized: true,
            sessionId,
            ownerScopeId: account?(Object.hasOwn(fields,"owner_user_id")?identity.ownerUserId:identity.legacyRecordOwnerId):identity.ownerScopeId,
            ...(account?{ownerField:Object.hasOwn(fields,"owner_user_id")?"owner_user_id":"owner_actor_id"}:{}),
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
            ...input,ownerField:verifiedScope.ownerField??"owner_actor_id",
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
