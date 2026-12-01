import {
  validateFirestoreDocumentId,
  validateHostOperationId,
} from "./host-session-id-issuer.mjs";

const STORE_VERSION = 1;
const DATABASE_NAME_PREFIX = "brewmap-host-operations-v2-";
const DEFAULT_STORE_NAME = "pending_host_creates";

function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function isPlainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function canonicalize(value, active = new Set(), path = "$") {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw fail("HOST_CREATE_PAYLOAD_NUMBER_INVALID");
    return value;
  }
  if (typeof value !== "object") throw fail("HOST_CREATE_PAYLOAD_NOT_JSON");
  if (active.has(value)) throw fail("HOST_CREATE_PAYLOAD_CIRCULAR");
  active.add(value);

  let result;
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw fail("HOST_CREATE_PAYLOAD_ARRAY_INVALID");
    const keys = Reflect.ownKeys(value).filter((key) => key !== "length");
    if (keys.length !== value.length) throw fail("HOST_CREATE_PAYLOAD_ARRAY_SPARSE_OR_EXTENDED");
    result = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw fail("HOST_CREATE_PAYLOAD_ARRAY_ELEMENT_INVALID");
      }
      result.push(canonicalize(descriptor.value, active, path + "[" + index + "]"));
    }
  } else {
    if (!isPlainRecord(value)) throw fail("HOST_CREATE_PAYLOAD_OBJECT_INVALID");
    result = {};
    for (const key of Reflect.ownKeys(value).sort((a, b) => String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)) {
      if (typeof key !== "string") throw fail("HOST_CREATE_PAYLOAD_SYMBOL_KEY");
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw fail("HOST_CREATE_PAYLOAD_PROPERTY_INVALID");
      }
      Object.defineProperty(result, key, {
        value: canonicalize(descriptor.value, active, path + "." + key),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  active.delete(value);
  return result;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

async function sha256Hex(value, cryptoProvider) {
  if (typeof cryptoProvider?.subtle?.digest !== "function") {
    throw new TypeError("HOST_CREATE_FINGERPRINT_CRYPTO_UNAVAILABLE");
  }
  const bytes = new TextEncoder().encode(value);
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

async function verifyStoredRecord(record, cryptoProvider) {
  if (!isPlainRecord(record) || record.recordVersion !== STORE_VERSION ||
      !["PREPARED", "SUBMITTED", "COMMITTED"].includes(record.state)) {
    throw fail("HOST_CREATE_PENDING_RECORD_CORRUPT");
  }
  try {
    validateFirestoreDocumentId(record.sessionId);
    validateHostOperationId(record.operationId);
    validClockValue(record.createdAtMs, "HOST_CREATE_PENDING_RECORD_CORRUPT");
    if (record.state === "PREPARED") {
      if (record.lastAttemptAtMs !== null || record.committedAtMs !== null) {
        throw fail("HOST_CREATE_PENDING_RECORD_CORRUPT");
      }
    } else {
      validClockValue(record.lastAttemptAtMs, "HOST_CREATE_PENDING_RECORD_CORRUPT");
      if (record.state === "COMMITTED") {
        validClockValue(record.committedAtMs, "HOST_CREATE_PENDING_RECORD_CORRUPT");
      } else if (record.committedAtMs !== null) {
        throw fail("HOST_CREATE_PENDING_RECORD_CORRUPT");
      }
    }
    const payload = record.requestPayload;
    if (!isPlainRecord(payload) ||
        Object.keys(payload).sort().join("|") !== "operationId|sessionDraft|sessionId" ||
        payload.sessionId !== record.sessionId ||
        payload.operationId !== record.operationId ||
        !isPlainRecord(payload.sessionDraft)) {
      throw fail("HOST_CREATE_PENDING_RECORD_CORRUPT");
    }
    const forbiddenIdentityKeys = [
      "owner_actor_id", "ownerActorId", "owner_user_id", "ownerUserId",
      "owner_scope_id", "ownerScopeId", "actor_id", "actorId", "auth_uid", "authUid",
    ];
    if (forbiddenIdentityKeys.some((key) => Object.hasOwn(payload.sessionDraft, key))) {
      throw fail("HOST_CREATE_PENDING_RECORD_CORRUPT");
    }
    const semanticPayload = canonicalize({
      sessionId: payload.sessionId,
      sessionDraft: payload.sessionDraft,
    });
    const fingerprint = "sha256:" + await sha256Hex(JSON.stringify(semanticPayload), cryptoProvider);
    if (record.payloadFingerprint !== fingerprint) {
      throw fail("HOST_CREATE_PENDING_FINGERPRINT_MISMATCH");
    }
    return deepFreeze(record);
  } catch (error) {
    if (error?.code === "HOST_CREATE_PENDING_FINGERPRINT_MISMATCH") throw error;
    throw fail("HOST_CREATE_PENDING_RECORD_CORRUPT");
  }
}

function validClockValue(value, code) {
  if (!Number.isSafeInteger(value) || value < 0) throw fail(code);
  return value;
}

function validateAuthUid(value) {
  // Firebase Auth UIDs are opaque 1–128 character identifiers. They are only
  // hashed into the local database namespace; Firestore document-path rules
  // must not be imposed on them here.
  if (typeof value !== "string" || value.length === 0 || value.length > 128) {
    throw fail("HOST_CREATE_AUTH_UID_INVALID");
  }
  return value;
}

function assertCurrentAuthUid(authUid, getAuthenticatedUid) {
  let currentUid;
  try {
    currentUid = getAuthenticatedUid();
  } catch {
    throw fail("HOST_CREATE_AUTH_CONTEXT_UNAVAILABLE");
  }
  if (currentUid !== authUid) throw fail("HOST_CREATE_AUTH_SCOPE_CHANGED");
}

function openDatabase(indexedDBProvider, databaseName, storeName) {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDBProvider.open(databaseName, STORE_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName, { keyPath: "sessionId" });
      }
    };
    request.onerror = () => reject(request.error || fail("HOST_CREATE_STORE_OPEN_FAILED"));
    request.onblocked = () => reject(fail("HOST_CREATE_STORE_OPEN_BLOCKED"));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function transact(db, storeName, mode, action) {
  return new Promise((resolve, reject) => {
    let tx;
    let result;
    let actionError = null;
    try {
      tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const abort = (error) => {
        actionError = error || fail("HOST_CREATE_STORE_TRANSACTION_ABORTED");
        try { tx.abort(); } catch {}
      };
      action(store, (value) => { result = value; }, abort);
    } catch (error) {
      try { tx?.abort(); } catch {}
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(actionError || tx.error || fail("HOST_CREATE_STORE_TRANSACTION_FAILED"));
    tx.onabort = () => reject(actionError || tx.error || fail("HOST_CREATE_STORE_TRANSACTION_ABORTED"));
  });
}

/**
 * Durable local Host Create operation store.
 *
 * Each instance is permanently scoped to one Firebase Auth UID. Its IndexedDB
 * database name is derived from a SHA-256 namespace hash; the raw UID is never
 * persisted in the database name, records, or Host Create request payload.
 *
 * This is a local account-mix-up guard, not an authorization boundary. The
 * server must still resolve the verified Auth UID through IdentityCrosswalk,
 * USER_ACCOUNT and the authoritative Actor resolver before Host Create.
 *
 * The object store is browser-local operational state, not a Firestore entity,
 * collection, or BM-SDB schema change. A successful prepare() transaction is
 * required before the caller sends the first Host Create request.
 *
 * The old unscoped "brewmap-host-operations" database is deliberately not read,
 * migrated, or deleted: its records have no proven account owner and cannot be
 * safely assigned to a Firebase Auth UID.
 */
export function createIndexedDbHostCreatePendingStore({
  indexedDBProvider = globalThis.indexedDB,
  cryptoProvider = globalThis.crypto,
  authUid,
  getAuthenticatedUid,
  storeName = DEFAULT_STORE_NAME,
  now = () => Date.now(),
} = {}) {
  if (typeof indexedDBProvider?.open !== "function") {
    throw new TypeError("HOST_CREATE_INDEXEDDB_UNAVAILABLE");
  }
  if (typeof now !== "function") throw new TypeError("HOST_CREATE_CLOCK_REQUIRED");
  const scopedAuthUid = validateAuthUid(authUid);
  if (typeof getAuthenticatedUid !== "function") {
    throw new TypeError("HOST_CREATE_AUTH_UID_PROVIDER_REQUIRED");
  }
  assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);

  let databasePromise;
  function db() {
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    if (!databasePromise) {
      databasePromise = (async () => {
        const namespaceHash = await sha256Hex(
          "BrewMap Host Create Pending Store namespace v2\n" + scopedAuthUid,
          cryptoProvider
        );
        assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
        return openDatabase(
          indexedDBProvider,
          DATABASE_NAME_PREFIX + namespaceHash,
          storeName
        );
      })().catch((error) => {
        databasePromise = null;
        throw error;
      });
    }
    return databasePromise;
  }

  async function get(sessionId) {
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    validateFirestoreDocumentId(sessionId);
    const database = await db();
    const record = await transact(database, storeName, "readonly", (store, setResult, abort) => {
      const request = store.get(sessionId);
      request.onsuccess = () => {
        try {
          assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
        } catch (error) {
          abort(error);
          return;
        }
        setResult(request.result || null);
      };
    });
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    const verified = record ? await verifyStoredRecord(record, cryptoProvider) : null;
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    return verified;
  }

  async function prepare(input = {}) {
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    if (!isPlainRecord(input)) throw fail("HOST_CREATE_PENDING_INPUT_INVALID");
    const normalizedInput = canonicalize(input);
    const inputKeys = Object.keys(normalizedInput).sort();
    if (inputKeys.length !== 3 ||
        inputKeys[0] !== "operationId" ||
        inputKeys[1] !== "sessionDraft" ||
        inputKeys[2] !== "sessionId") {
      throw fail("HOST_CREATE_PENDING_INPUT_INVALID");
    }
    const { sessionId, operationId, sessionDraft } = normalizedInput;
    validateFirestoreDocumentId(sessionId);
    validateHostOperationId(operationId);
    if (!isPlainRecord(sessionDraft)) throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
    const forbiddenIdentityKeys = [
      "owner_actor_id", "ownerActorId", "owner_user_id", "ownerUserId",
      "owner_scope_id", "ownerScopeId", "actor_id", "actorId", "auth_uid", "authUid",
    ];
    if (forbiddenIdentityKeys.some((key) => Object.hasOwn(sessionDraft, key))) {
      throw fail("HOST_SESSION_OWNER_INJECTION_REJECTED");
    }

    const requestPayload = canonicalize({ sessionId, operationId, sessionDraft });
    // DEC-12B semantic identity deliberately excludes operationId.
    const semanticPayload = canonicalize({ sessionId, sessionDraft });
    const serialized = JSON.stringify(semanticPayload);
    const payloadFingerprint = "sha256:" + await sha256Hex(serialized, cryptoProvider);
    const createdAtMs = validClockValue(now(), "HOST_CREATE_CLOCK_INVALID");
    const record = Object.freeze({
      recordVersion: STORE_VERSION,
      sessionId,
      operationId,
      requestPayload,
      payloadFingerprint,
      state: "PREPARED",
      createdAtMs,
      lastAttemptAtMs: null,
      committedAtMs: null,
    });

    const database = await db();
    try {
      assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
      await transact(database, storeName, "readwrite", (store, setResult, abort) => {
        assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
        const request = store.add(record);
        request.onsuccess = () => {
          try {
            assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
          } catch (error) {
            abort(error);
            return;
          }
          setResult(Object.freeze({ status: "CREATED", record: deepFreeze(record) }));
        };
      });
      assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
      return Object.freeze({ status: "CREATED", record: deepFreeze(record) });
    } catch (error) {
      // DEC-12B: operationId is correlation-only. Same Session ID and exact
      // request payload may reuse the existing local pending record.
      if (error?.name !== "ConstraintError") throw error;
      const existing = await get(sessionId);
      if (existing && existing.payloadFingerprint === payloadFingerprint &&
          existing.requestPayload?.sessionId === sessionId) {
        return Object.freeze({
          status: existing.state === "COMMITTED" ? "ALREADY_COMMITTED" : "EXISTING",
          record: deepFreeze(existing),
        });
      }
      throw fail("HOST_CREATE_PENDING_SESSION_CONFLICT");
    }
  }

  async function markSubmitted(sessionId) {
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    validateFirestoreDocumentId(sessionId);
    const verifiedBeforeWrite = await get(sessionId);
    if (!verifiedBeforeWrite) throw fail("HOST_CREATE_PENDING_NOT_FOUND");
    const timestamp = validClockValue(now(), "HOST_CREATE_CLOCK_INVALID");
    const database = await db();
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    const result = await transact(database, storeName, "readwrite", (store, setResult, abort) => {
      const read = store.get(sessionId);
      read.onsuccess = () => {
        try {
          assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
        } catch (error) {
          abort(error);
          return;
        }
        const current = read.result;
        if (!current) { abort(fail("HOST_CREATE_PENDING_NOT_FOUND")); return; }
        if (current.payloadFingerprint !== verifiedBeforeWrite.payloadFingerprint ||
            canonicalJson(current.requestPayload) !== canonicalJson(verifiedBeforeWrite.requestPayload)) {
          abort(fail("HOST_CREATE_PENDING_RECORD_CHANGED"));
          return;
        }
        if (current.state === "COMMITTED") { setResult(current); return; }
        if (!["PREPARED", "SUBMITTED"].includes(current.state)) {
          abort(fail("HOST_CREATE_PENDING_STATE_INVALID"));
          return;
        }
        const updated = { ...current, state: "SUBMITTED", lastAttemptAtMs: timestamp };
        const write = store.put(updated);
        write.onsuccess = () => setResult(updated);
      };
    });
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    return deepFreeze(result);
  }

  async function markCommitted(sessionId, confirmation) {
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    validateFirestoreDocumentId(sessionId);
    if (!confirmation || confirmation.sessionId !== sessionId ||
        !["OPEN", "START_COMMITTED", "CANCEL_COMMITTED"].includes(confirmation.gateStatus) ||
        typeof confirmation.replay !== "boolean") {
      throw fail("HOST_CREATE_COMMIT_CONFIRMATION_UNVERIFIED");
    }
    const verifiedBeforeWrite = await get(sessionId);
    if (!verifiedBeforeWrite) throw fail("HOST_CREATE_PENDING_NOT_FOUND");
    const timestamp = validClockValue(now(), "HOST_CREATE_CLOCK_INVALID");
    const database = await db();
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    const result = await transact(database, storeName, "readwrite", (store, setResult, abort) => {
      const read = store.get(sessionId);
      read.onsuccess = () => {
        try {
          assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
        } catch (error) {
          abort(error);
          return;
        }
        const current = read.result;
        if (!current) { abort(fail("HOST_CREATE_PENDING_NOT_FOUND")); return; }
        if (current.payloadFingerprint !== verifiedBeforeWrite.payloadFingerprint ||
            canonicalJson(current.requestPayload) !== canonicalJson(verifiedBeforeWrite.requestPayload)) {
          abort(fail("HOST_CREATE_PENDING_RECORD_CHANGED"));
          return;
        }
        if (current.state === "COMMITTED") { setResult(current); return; }
        if (current.state !== "SUBMITTED") {
          abort(fail("HOST_CREATE_PENDING_STATE_INVALID"));
          return;
        }
        const updated = { ...current, state: "COMMITTED", committedAtMs: timestamp };
        const write = store.put(updated);
        write.onsuccess = () => setResult(updated);
      };
    });
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    return deepFreeze(result);
  }

  async function listRecoverable() {
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    const database = await db();
    const rows = await transact(database, storeName, "readonly", (store, setResult) => {
      const request = store.getAll();
      request.onsuccess = () => setResult(request.result || []);
    });
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    const verifiedRows = await Promise.all(rows.map((row) => verifyStoredRecord(row, cryptoProvider)));
    assertCurrentAuthUid(scopedAuthUid, getAuthenticatedUid);
    return Object.freeze(verifiedRows
      .filter((row) => ["PREPARED", "SUBMITTED"].includes(row.state))
      .sort((left, right) => left.createdAtMs - right.createdAtMs));
  }

  async function close() {
    if (!databasePromise) return;
    const database = await databasePromise;
    database.close();
    databasePromise = null;
  }

  return Object.freeze({ prepare, get, markSubmitted, markCommitted, listRecoverable, close });
}
