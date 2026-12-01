import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import {
  createHostSessionIdIssuer,
  validateFirestoreDocumentId,
} from "../../tools/host-session-client/src/host-session-id-issuer.mjs";
import { assertBrewSessionDocumentId } from "../../tools/timer-authority/src/brew-session-document-locator.mjs";
import {
  createIndexedDbHostCreatePendingStore,
} from "../../tools/host-session-client/src/host-create-pending-store.mjs";
import {
  createFirebaseAuthScopedHostCreatePendingStore,
} from "../../tools/host-session-client/src/firebase-auth-pending-store.mjs";

const validSessionDraft = (parameters = {}) => ({
  brew_type: "single",
  device_id: "DEV-BLUE-BOTTLE-DRIPPER",
  plan_snapshot: { parameters, pour_events: [] },
});

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

class FakeRequest {}

class FakeObjectStore {
  constructor(transaction, rows) {
    this.transaction = transaction;
    this.rows = rows;
  }
  get(key) {
    return this.transaction.request(() => clone(this.rows.get(key)));
  }
  getAll() {
    return this.transaction.request(() => [...this.rows.values()].map(clone));
  }
  add(value) {
    return this.transaction.request(() => {
      if (this.rows.has(value.sessionId)) {
        const error = new Error("ConstraintError");
        error.name = "ConstraintError";
        throw error;
      }
      this.rows.set(value.sessionId, clone(value));
      return value.sessionId;
    });
  }
  put(value) {
    return this.transaction.request(() => {
      this.rows.set(value.sessionId, clone(value));
      return value.sessionId;
    });
  }
}

class FakeTransaction {
  constructor(rows) {
    this.rows = rows;
    this.pending = 0;
    this.finished = false;
    this.error = null;
  }
  objectStore() {
    return new FakeObjectStore(this, this.rows);
  }
  request(action) {
    const request = new FakeRequest();
    this.pending += 1;
    queueMicrotask(() => {
      if (this.finished) return;
      try {
        request.result = action();
        request.onsuccess?.();
      } catch (error) {
        request.error = error;
        request.onerror?.();
        this.abort(error);
      } finally {
        this.pending -= 1;
        this.completeWhenIdle();
      }
    });
    return request;
  }
  completeWhenIdle() {
    if (this.finished || this.pending !== 0) return;
    queueMicrotask(() => {
      if (this.finished || this.pending !== 0) return;
      this.finished = true;
      this.oncomplete?.();
    });
  }
  abort(error = new Error("AbortError")) {
    if (this.finished) return;
    this.error = error;
    this.finished = true;
    queueMicrotask(() => this.onabort?.());
  }
}

class FakeDatabase {
  constructor(state) {
    this.state = state;
    this.objectStoreNames = {
      contains: (name) => this.state.stores.has(name),
    };
  }
  createObjectStore(name, { keyPath }) {
    if (keyPath !== "sessionId") throw new Error("UNEXPECTED_KEY_PATH");
    this.state.stores.set(name, new Map());
  }
  transaction(storeName) {
    const rows = this.state.stores.get(storeName);
    if (!rows) throw new Error("OBJECT_STORE_NOT_FOUND");
    return new FakeTransaction(rows);
  }
  close() {}
}

class FakeIndexedDB {
  constructor() {
    this.databases = new Map();
  }
  open(name, version) {
    const request = new FakeRequest();
    queueMicrotask(() => {
      let state = this.databases.get(name);
      const isNew = !state;
      if (!state) {
        state = { version, stores: new Map() };
        this.databases.set(name, state);
      }
      request.result = new FakeDatabase(state);
      if (isNew) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}

function createStore({
  indexedDBProvider = new FakeIndexedDB(),
  authUid = "auth-user-a",
  now = (() => {
    let value = 1000;
    return () => value++;
  })(),
} = {}) {
  let currentAuthUid = authUid;
  const store = createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider: webcrypto,
    authUid,
    getAuthenticatedUid: () => currentAuthUid,
    now,
  });
  return {
    indexedDBProvider,
    store,
    setAuthenticatedUid(value) { currentAuthUid = value; },
  };
}

const uuidA = "11111111-1111-4111-8111-111111111111";
const uuidB = "22222222-2222-4222-8222-222222222222";
const uuidC = "33333333-3333-4333-8333-333333333333";
const uuidD = "44444444-4444-4444-8444-444444444444";

test("Host Session ID issuer uses separate prefixed CSPRNG UUIDv4 values", () => {
  const values = [uuidA, uuidB, uuidC, uuidD];
  const issuer = createHostSessionIdIssuer({
    cryptoProvider: { randomUUID: () => values.shift() },
  });
  const first = issuer.generate();
  const second = issuer.generate();
  assert.equal(first.sessionId, "bs_" + uuidA);
  assert.equal(first.operationId, "op_" + uuidB);
  assert.notEqual(first.sessionId, first.operationId);
  assert.match(first.sessionId, /^bs_[0-9a-f-]{36}$/);
  assert.match(first.operationId, /^op_[0-9a-f-]{36}$/);
  assert.ok(Object.isFrozen(first));
  assert.equal(second.sessionId, "bs_" + uuidC);
});

test("Host Session ID issuer fails closed without CSPRNG or with invalid UUID output", () => {
  assert.throws(() => createHostSessionIdIssuer({ cryptoProvider: {} }), /HOST_SESSION_CSPRNG_UNAVAILABLE/);
  const issuer = createHostSessionIdIssuer({ cryptoProvider: { randomUUID: () => "not-a-uuid" } });
  assert.throws(() => issuer.generate(), /HOST_SESSION_CSPRNG_OUTPUT_INVALID/);
  const repeated = createHostSessionIdIssuer({ cryptoProvider: { randomUUID: () => uuidA } });
  repeated.generate();
  assert.throws(() => repeated.generate(), /HOST_SESSION_ID_COLLISION/);
});

test("Firestore document ID validation enforces UTF-8 and path-segment rules", () => {
  assert.equal(validateFirestoreDocumentId("a".repeat(1500)), "a".repeat(1500));
  assert.throws(() => validateFirestoreDocumentId("a".repeat(1501)), /TOO_LONG/);
  for (const invalid of ["", " padded", "padded ", ".", "..", "a/b", "__reserved__", "\uD800", "\uDC00"]) {
    assert.throws(() => validateFirestoreDocumentId(invalid));
  }
  assert.equal(validateFirestoreDocumentId("한".repeat(500)), "한".repeat(500));
});

test("Host Session ID issuer and Option A persistence use identical Firestore document-ID validation", () => {
  const valid = [
    "bs_" + uuidA,
    "a".repeat(1500),
    "한".repeat(500),
    "emoji-" + "☕".repeat(250),
  ];
  const invalid = [
    "",
    " ",
    " padded",
    "padded ",
    ".",
    "..",
    "a/b",
    "__reserved__",
    "\uD800",
    "\uDC00",
    "a".repeat(1501),
    "한".repeat(501),
  ];
  for (const value of valid) {
    assert.equal(validateFirestoreDocumentId(value), value);
    assert.equal(assertBrewSessionDocumentId(value), value);
  }
  for (const value of invalid) {
    assert.throws(() => validateFirestoreDocumentId(value));
    assert.throws(() => assertBrewSessionDocumentId(value));
  }
});

test("Firebase Auth composition binds the Pending Store to the settled currentUser UID", async () => {
  const indexedDBProvider = new FakeIndexedDB();
  const auth = { currentUser: null };
  assert.throws(
    () => createFirebaseAuthScopedHostCreatePendingStore({
      auth,
      indexedDBProvider,
      cryptoProvider: webcrypto,
    }),
    /HOST_CREATE_FIREBASE_AUTH_NOT_READY/
  );

  auth.currentUser = { uid: "uid/with/slash" };
  assert.throws(
    () => createFirebaseAuthScopedHostCreatePendingStore({
      auth,
      indexedDBProvider,
      cryptoProvider: webcrypto,
    }),
    /HOST_CREATE_FIREBASE_AUTH_UID_INVALID/
  );

  auth.currentUser = { uid: "firebase-user-a" };
  const accountAStore = createFirebaseAuthScopedHostCreatePendingStore({
    auth,
    indexedDBProvider,
    cryptoProvider: webcrypto,
    now: () => 1000,
  });
  const prepared = await accountAStore.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  });
  assert.equal(prepared.status, "CREATED");

  // Firebase Auth switches the currentUser object; the old Store handle
  // remains pinned to A and fails closed rather than reading through as B.
  auth.currentUser = { uid: "firebase-user-b" };
  await assert.rejects(
    accountAStore.listRecoverable(),
    /HOST_CREATE_AUTH_SCOPE_CHANGED/
  );

  const accountBStore = createFirebaseAuthScopedHostCreatePendingStore({
    auth,
    indexedDBProvider,
    cryptoProvider: webcrypto,
    now: () => 2000,
  });
  assert.equal(await accountBStore.get(prepared.record.sessionId), null);
  assert.equal((await accountBStore.listRecoverable()).length, 0);

  auth.currentUser = { uid: "firebase-user-a" };
  const accountAAfterReauth = createFirebaseAuthScopedHostCreatePendingStore({
    auth,
    indexedDBProvider,
    cryptoProvider: webcrypto,
    now: () => 3000,
  });
  const recovered = await accountAAfterReauth.get(prepared.record.sessionId);
  assert.equal(recovered.sessionId, prepared.record.sessionId);

  await accountAStore.close();
  await accountBStore.close();
  await accountAAfterReauth.close();
});

test("Pending Store requires a live authenticated UID scope", () => {
  const indexedDBProvider = new FakeIndexedDB();
  assert.throws(
    () => createIndexedDbHostCreatePendingStore({ indexedDBProvider }),
    /HOST_CREATE_AUTH_UID_INVALID/
  );
  assert.throws(
    () => createIndexedDbHostCreatePendingStore({ indexedDBProvider, authUid: "auth-user-a" }),
    /HOST_CREATE_AUTH_UID_PROVIDER_REQUIRED/
  );
  assert.throws(
    () => createIndexedDbHostCreatePendingStore({
      indexedDBProvider,
      authUid: "auth-user-a",
      getAuthenticatedUid: () => null,
    }),
    /HOST_CREATE_AUTH_SCOPE_CHANGED/
  );
  assert.throws(
    () => createIndexedDbHostCreatePendingStore({
      indexedDBProvider,
      authUid: "x".repeat(129),
      getAuthenticatedUid: () => "x".repeat(129),
    }),
    /HOST_CREATE_AUTH_UID_INVALID/
  );
});

test("Pending Store treats Auth UID as an opaque 1-128 character value, not a Firestore path", async () => {
  const indexedDBProvider = new FakeIndexedDB();
  const authUid = "uid/with/segments..";
  const store = createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider: webcrypto,
    authUid,
    getAuthenticatedUid: () => authUid,
  });
  const prepared = await store.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  });
  assert.equal(prepared.status, "CREATED");
  await store.close();
});

test("Pending Store namespaces records by Auth UID without persisting identity in payload", async () => {
  const indexedDBProvider = new FakeIndexedDB();
  const legacyRows = new Map([["legacy-session", {
    sessionId: "legacy-session",
    state: "PREPARED",
  }]]);
  indexedDBProvider.databases.set("brewmap-host-operations", {
    version: 1,
    stores: new Map([["pending_host_creates", legacyRows]]),
  });

  let currentAuthUid = "auth-user-a";
  const accountA = createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider: webcrypto,
    authUid: "auth-user-a",
    getAuthenticatedUid: () => currentAuthUid,
  });
  const preparedA = await accountA.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  });
  assert.equal(preparedA.status, "CREATED");
  assert.equal(Object.hasOwn(preparedA.record, "authUid"), false);
  assert.equal(Object.hasOwn(preparedA.record, "ownerUserId"), false);
  assert.equal(Object.hasOwn(preparedA.record.requestPayload, "authUid"), false);
  assert.equal(Object.hasOwn(preparedA.record.requestPayload.sessionDraft, "authUid"), false);

  const accountADatabaseName = [...indexedDBProvider.databases.keys()]
    .find((name) => name.startsWith("brewmap-host-operations-v2-"));
  assert.ok(accountADatabaseName);
  assert.ok(!accountADatabaseName.includes("auth-user-a"));

  currentAuthUid = "auth-user-b";
  const accountB = createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider: webcrypto,
    authUid: "auth-user-b",
    getAuthenticatedUid: () => currentAuthUid,
  });
  assert.equal(await accountB.get(preparedA.record.sessionId), null);
  assert.equal((await accountB.listRecoverable()).length, 0);

  const preparedB = await accountB.prepare({
    sessionId: "bs_" + uuidC,
    operationId: "op_" + uuidD,
    sessionDraft: validSessionDraft({ grind: "15" }),
  });
  assert.equal(preparedB.status, "CREATED");
  assert.equal((await accountB.listRecoverable()).length, 1);

  currentAuthUid = "auth-user-a";
  const accountAAfterReload = createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider: webcrypto,
    authUid: "auth-user-a",
    getAuthenticatedUid: () => currentAuthUid,
  });
  const recoveredA = await accountAAfterReload.listRecoverable();
  assert.equal(recoveredA.length, 1);
  assert.equal(recoveredA[0].sessionId, preparedA.record.sessionId);

  // Legacy unscoped records remain untouched and are never auto-assigned to A or B.
  assert.equal(legacyRows.size, 1);
  assert.equal(legacyRows.has("legacy-session"), true);

  await accountA.close();
  await accountB.close();
  await accountAAfterReload.close();
});

test("Pending Store invalidates stale handles on logout and account switch", async () => {
  const { store, setAuthenticatedUid } = createStore();
  const prepared = await store.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  });
  await store.markSubmitted(prepared.record.sessionId);

  setAuthenticatedUid(null);
  await assert.rejects(store.get(prepared.record.sessionId), /HOST_CREATE_AUTH_SCOPE_CHANGED/);
  await assert.rejects(store.listRecoverable(), /HOST_CREATE_AUTH_SCOPE_CHANGED/);
  await assert.rejects(store.markSubmitted(prepared.record.sessionId), /HOST_CREATE_AUTH_SCOPE_CHANGED/);
  await assert.rejects(store.markCommitted(prepared.record.sessionId, {
    sessionId: prepared.record.sessionId,
    gateStatus: "OPEN",
    replay: false,
  }), /HOST_CREATE_AUTH_SCOPE_CHANGED/);
  await assert.rejects(store.prepare({
    sessionId: "bs_" + uuidC,
    operationId: "op_" + uuidD,
    sessionDraft: validSessionDraft({ grind: "15" }),
  }), /HOST_CREATE_AUTH_SCOPE_CHANGED/);

  setAuthenticatedUid("auth-user-b");
  await assert.rejects(store.listRecoverable(), /HOST_CREATE_AUTH_SCOPE_CHANGED/);

  // The same authenticated account can resume its own pending work after re-login.
  setAuthenticatedUid("auth-user-a");
  assert.equal((await store.listRecoverable()).length, 1);
  await store.close();
});

test("Pending store persists PREPARED before exposing a recoverable request and supports state transitions", async () => {
  const { store } = createStore();
  const prepared = await store.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft({ water: 360, grind: "14" }),
  });
  assert.equal(prepared.status, "CREATED");
  assert.equal(prepared.record.state, "PREPARED");
  assert.match(prepared.record.payloadFingerprint, /^sha256:[0-9a-f]{64}$/);

  const stored = await store.get(prepared.record.sessionId);
  assert.equal(stored.state, "PREPARED");
  assert.deepEqual(stored.requestPayload.sessionDraft, validSessionDraft({ grind: "14", water: 360 }));

  await assert.rejects(store.markCommitted(prepared.record.sessionId, {
    sessionId: prepared.record.sessionId,
    gateStatus: "OPEN",
    replay: false,
  }), /HOST_CREATE_PENDING_STATE_INVALID/);

  const submitted = await store.markSubmitted(prepared.record.sessionId);
  assert.equal(submitted.state, "SUBMITTED");
  assert.ok(Number.isSafeInteger(submitted.lastAttemptAtMs));
  assert.equal((await store.listRecoverable()).length, 1);

  const committed = await store.markCommitted(prepared.record.sessionId, {
    sessionId: prepared.record.sessionId,
    gateStatus: "OPEN",
    replay: false,
  });
  assert.equal(committed.state, "COMMITTED");
  assert.ok(Number.isSafeInteger(committed.committedAtMs));
  assert.equal((await store.listRecoverable()).length, 0);

  // State transitions are monotonic: a late markSubmitted cannot downgrade COMMITTED.
  assert.equal((await store.markSubmitted(prepared.record.sessionId)).state, "COMMITTED");
  const duplicateAfterCommit = await store.prepare({
    sessionId: prepared.record.sessionId,
    operationId: "op_33333333-3333-4333-8333-333333333333",
    sessionDraft: validSessionDraft({ grind: "14", water: 360 }),
  });
  assert.equal(duplicateAfterCommit.status, "ALREADY_COMMITTED");
  await store.close();
});

test("Pending store follows DEC-12B: operationId changes do not alter semantic fingerprint", async () => {
  const { store } = createStore();
  const sessionId = "bs_" + uuidA;
  const first = await store.prepare({
    sessionId,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft({ grind: "14", water: 360 }),
  });
  const retry = await store.prepare({
    sessionId,
    operationId: "op_33333333-3333-4333-8333-333333333333",
    sessionDraft: validSessionDraft({ water: 360, grind: "14" }),
  });
  assert.equal(first.status, "CREATED");
  assert.equal(retry.status, "EXISTING");
  assert.equal(retry.record.operationId, "op_" + uuidB);
  assert.equal(retry.record.payloadFingerprint, first.record.payloadFingerprint);
  await store.close();
});

test("Pending store rejects a changed payload for an existing Session ID without overwrite", async () => {
  const { store } = createStore();
  const sessionId = "bs_" + uuidA;
  await store.prepare({
    sessionId,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  });
  await assert.rejects(store.prepare({
    sessionId,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft({ grind: "15" }),
  }), /HOST_CREATE_PENDING_SESSION_CONFLICT/);
  assert.equal((await store.get(sessionId)).requestPayload.sessionDraft.brew_type, "single");
  await store.close();
});

test("Pending store survives store recreation and lists PREPARED / SUBMITTED for recovery", async () => {
  const indexedDBProvider = new FakeIndexedDB();
  const first = createStore({ indexedDBProvider }).store;
  const a = await first.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  });
  await first.markSubmitted(a.record.sessionId);
  await first.close();

  const restarted = createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider: webcrypto,
    authUid: "auth-user-a",
    getAuthenticatedUid: () => "auth-user-a",
    now: () => 2000,
  });
  const recoverable = await restarted.listRecoverable();
  assert.equal(recoverable.length, 1);
  assert.equal(recoverable[0].sessionId, a.record.sessionId);
  assert.equal(recoverable[0].operationId, "op_" + uuidB);
  assert.equal(recoverable[0].state, "SUBMITTED");
  await restarted.close();
});


test("Pending recovery fails closed when the stored request fingerprint is corrupt", async () => {
  const indexedDBProvider = new FakeIndexedDB();
  const store = createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider: webcrypto,
    authUid: "auth-user-a",
    getAuthenticatedUid: () => "auth-user-a",
    now: () => 1000,
  });
  const prepared = await store.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  });
  const scopedDatabaseName = [...indexedDBProvider.databases.keys()]
    .find((name) => name.startsWith("brewmap-host-operations-v2-"));
  assert.ok(scopedDatabaseName);
  assert.ok(!scopedDatabaseName.includes("auth-user-a"));
  const rows = indexedDBProvider.databases
    .get(scopedDatabaseName)
    .stores.get("pending_host_creates");
  const corrupted = clone(rows.get(prepared.record.sessionId));
  corrupted.requestPayload.sessionDraft.brew_type = "AEROPRESS";
  rows.set(prepared.record.sessionId, corrupted);

  await assert.rejects(store.listRecoverable(), /HOST_CREATE_PENDING_FINGERPRINT_MISMATCH/);
  await store.close();
});

test("Pending store rejects owner injection, non-JSON payloads and unavailable fingerprint crypto", async () => {
  const { store } = createStore();
  await assert.rejects(store.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: { owner_actor_id: "attacker" },
  }), /HOST_SESSION_OWNER_INJECTION_REJECTED/);
  const circular = {};
  circular.self = circular;
  await assert.rejects(store.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: circular,
  }), /HOST_CREATE_PAYLOAD_CIRCULAR/);
  await store.close();

  const noCryptoStore = createIndexedDbHostCreatePendingStore({
    indexedDBProvider: new FakeIndexedDB(),
    cryptoProvider: {},
    authUid: "auth-user-a",
    getAuthenticatedUid: () => "auth-user-a",
    now: () => 1000,
  });
  await assert.rejects(noCryptoStore.prepare({
    sessionId: "bs_" + uuidA,
    operationId: "op_" + uuidB,
    sessionDraft: validSessionDraft(),
  }), /HOST_CREATE_FINGERPRINT_CRYPTO_UNAVAILABLE/);
});
