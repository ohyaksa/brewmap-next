import test from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import {
  getAuth, connectAuthEmulator, createUserWithEmailAndPassword,
  deleteUser, EmailAuthProvider, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, reauthenticateWithCredential, updatePassword
} from "firebase/auth";
import { randomUUID } from "node:crypto";
import { createFirebaseAuthAdapter } from "../src/index.js";

test("Firebase Auth adapter signs in, restores current UID, reauthenticates and updates password in Auth Emulator", async () => {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.ok(host, "FIREBASE_AUTH_EMULATOR_HOST must be set by firebase emulators:exec");
  const app = initializeApp({
    apiKey: "demo-api-key",
    authDomain: "localhost",
    projectId: "demo-brewmap-next"
  }, `brewmap-auth-test-${randomUUID()}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${host}`, { disableWarnings: true });
  const email = `emulator-${randomUUID()}@brewmap.local`;
  const originalPassword = "Brewmap-123";
  const updatedPassword = "Brewmap-456";
  try {
    await createUserWithEmailAndPassword(auth, email, originalPassword);
    const adapter = createFirebaseAuthAdapter({
      auth,
      sdk: {
        signInWithEmailAndPassword,
        signOut,
        onAuthStateChanged,
        reauthenticateWithCredential,
        updatePassword,
        EmailAuthProvider
      }
    });
    await adapter.signOut();
    const signedIn = await adapter.signInWithEmailAndPassword({ virtualEmail: email, password: originalPassword });
    assert.ok(signedIn.uid);
    assert.equal((await adapter.getCurrentProviderUser()).uid, signedIn.uid);
    await adapter.reauthenticateCurrentUser({ currentPassword: originalPassword });
    await adapter.updateCurrentUserPassword({ newPassword: updatedPassword });
    await adapter.signOut();
    const signedInAgain = await adapter.signInWithEmailAndPassword({ virtualEmail: email, password: updatedPassword });
    assert.equal(signedInAgain.uid, signedIn.uid);
  } finally {
    if (auth.currentUser) await deleteUser(auth.currentUser).catch(() => {});
    await deleteApp(app);
  }
});
