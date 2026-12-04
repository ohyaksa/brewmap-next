import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseAuthScopedHostManualStart } from "../../tools/host-session-client/src/firebase-auth-host-manual-start.mjs";

test("Firebase Host Manual Start composition requires a settled Auth user", () => {
  assert.throws(
    () => createFirebaseAuthScopedHostManualStart({ auth: { currentUser: null } }),
    /HOST_CREATE_FIREBASE_AUTH_NOT_READY/,
  );
  assert.throws(
    () => createFirebaseAuthScopedHostManualStart({ auth: { currentUser: { uid: "uid" } } }),
    /HOST_CREATE_FIREBASE_AUTH_NOT_READY/,
  );
});

test("Firebase Host Manual Start composition rejects unavailable IndexedDB before any request", () => {
  const calls = [];
  const auth = { currentUser: { uid: "user-a", getIdToken: async () => "token-a" } };
  assert.throws(
    () => createFirebaseAuthScopedHostManualStart({
      auth,
      indexedDBProvider: {},
      cryptoProvider: { randomUUID: () => "11111111-1111-4111-8111-111111111111" },
      fetchImpl: async (...args) => { calls.push(args); throw new Error("MUST_NOT_FETCH"); },
    }),
    /HOST_CREATE_INDEXEDDB_UNAVAILABLE/,
  );
  assert.equal(calls.length, 0);
});
