import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseAuthAdapter } from "../src/index.js";
function setup() {
  const calls = [];
  const user = { uid: "auth-uid-1", email: "internal-alias@hidden.invalid" };
  const auth = { currentUser: user };
  const sdk = {
    async signInWithEmailAndPassword(instance, email, password) {
      calls.push(["signIn", instance, email, password]); instance.currentUser = user; return { user };
    },
    async signOut(instance) { calls.push(["signOut", instance]); instance.currentUser = null; },
    onAuthStateChanged(instance, next) { calls.push(["subscribe", instance]); next(instance.currentUser); return () => {}; },
    EmailAuthProvider: { credential(email, password) { calls.push(["credential", email, password]); return { email, password }; } },
    async reauthenticateWithCredential(providerUser, credential) { calls.push(["reauth", providerUser.uid, credential]); },
    async updatePassword(providerUser, password) { calls.push(["updatePassword", providerUser.uid, password]); }
  };
  return { adapter: createFirebaseAuthAdapter({ auth, sdk }), auth, calls, user };
}
test("Firebase Auth adapter returns UID only and keeps alias inside adapter", async () => {
  const { adapter, calls, auth } = setup();
  const result = await adapter.signInWithEmailAndPassword({ virtualEmail: "internal-alias@hidden.invalid", password: "secret" });
  assert.deepEqual(result, { uid: "auth-uid-1" });
  assert.equal(Object.hasOwn(result, "email"), false);
  assert.equal(calls[0][0], "signIn");
  assert.equal(auth.currentUser.uid, "auth-uid-1");
});
test("Firebase Auth adapter supports current user, state subscription and sign-out", async () => {
  const { adapter, auth } = setup();
  assert.deepEqual(await adapter.getCurrentProviderUser(), { uid: "auth-uid-1" });
  let observed;
  assert.equal(typeof adapter.subscribeToAuthState((user) => { observed = user; }), "function");
  assert.deepEqual(observed, { uid: "auth-uid-1" });
  await adapter.signOut();
  assert.equal(await adapter.getCurrentProviderUser(), null);
});
test("Firebase Auth adapter reauthenticates and updates only the current user", async () => {
  const { adapter, calls } = setup();
  await adapter.reauthenticateCurrentUser({ currentPassword: "current" });
  await adapter.updateCurrentUserPassword({ newPassword: "next" });
  assert.equal(calls.some((call) => call[0] === "reauth" && call[1] === "auth-uid-1"), true);
  assert.equal(calls.some((call) => call[0] === "updatePassword" && call[1] === "auth-uid-1"), true);
});
test("Firebase Auth adapter requires SDK functions and current user for password mutation", async () => {
  assert.throws(() => createFirebaseAuthAdapter({ auth: {}, sdk: {} }), /Firebase Auth SDK method required/);
  const { adapter, auth } = setup();
  auth.currentUser = null;
  await assert.rejects(() => adapter.reauthenticateCurrentUser({ currentPassword: "x" }), /AUTHENTICATED_PROVIDER_USER_REQUIRED/);
  await assert.rejects(() => adapter.updateCurrentUserPassword({ newPassword: "x" }), /AUTHENTICATED_PROVIDER_USER_REQUIRED/);
});
