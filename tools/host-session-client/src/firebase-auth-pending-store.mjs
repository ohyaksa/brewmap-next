import { createIndexedDbHostCreatePendingStore } from "./host-create-pending-store.mjs";
import { assertFirebaseAuthUidDocumentId } from "../../database/src/user-account-actor-binding.mjs";

/**
 * Firebase Modular SDK composition for the browser-local Host Create Pending Store.
 *
 * Call only after Firebase Auth initialization has completed and auth.currentUser
 * is the settled active user. The returned store is pinned to that UID and
 * checks auth.currentUser again before each operation, so a later sign-out or
 * account switch invalidates the old handle.
 *
 * This adapter only scopes local pending data. It does not prove Owner/Actor
 * identity and does not authorize a Host Create request. The server remains
 * responsible for verifying the Firebase ID token and resolving the
 * IdentityCrosswalk → USER_ACCOUNT → authoritative Actor chain.
 */
export function createFirebaseAuthScopedHostCreatePendingStore({
  auth,
  indexedDBProvider = globalThis.indexedDB,
  cryptoProvider = globalThis.crypto,
  storeName,
  now,
} = {}) {
  if (!auth || typeof auth !== "object") {
    throw new TypeError("HOST_CREATE_FIREBASE_AUTH_INSTANCE_REQUIRED");
  }

  const currentUser = auth.currentUser;
  if (!currentUser?.uid) {
    throw new Error("HOST_CREATE_FIREBASE_AUTH_NOT_READY");
  }
  // Match the server-side Sidecar preflight exactly: the verified UID is used
  // as the deterministic IdentityCrosswalk document ID, so Firestore
  // single-segment / reserved-name constraints must be enforced here too.
  const authUid = assertFirebaseAuthUidDocumentId(
    currentUser.uid,
    "HOST_CREATE_FIREBASE_AUTH_UID_INVALID",
  );

  return createIndexedDbHostCreatePendingStore({
    indexedDBProvider,
    cryptoProvider,
    authUid,
    getAuthenticatedUid: () => auth.currentUser?.uid ?? null,
    ...(storeName === undefined ? {} : { storeName }),
    ...(now === undefined ? {} : { now }),
  });
}
