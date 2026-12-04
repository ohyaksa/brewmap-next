import { createFirebaseAuthScopedHostCreatePendingStore } from "./firebase-auth-pending-store.mjs";
import { createHostSessionIdIssuer } from "./host-session-id-issuer.mjs";
import { createHostSessionHttpClient } from "./host-session-http-client.mjs";
import { createHostManualStartCoordinator } from "./host-manual-start.mjs";

/**
 * Composes the approved Manual Start issuer, UID-pinned IndexedDB store,
 * authenticated HTTP client and single-flight coordinator for the settled
 * Firebase Auth user. This creates no route, schema or Firestore entity.
 */
export function createFirebaseAuthScopedHostManualStart({
  auth,
  baseUrl = "",
  indexedDBProvider = globalThis.indexedDB,
  cryptoProvider = globalThis.crypto,
  fetchImpl = globalThis.fetch,
  now,
} = {}) {
  const settledUser = auth?.currentUser;
  if (!settledUser?.uid || typeof settledUser.getIdToken !== "function") {
    throw new Error("HOST_CREATE_FIREBASE_AUTH_NOT_READY");
  }
  const pinnedUid = settledUser.uid;
  const pendingStore = createFirebaseAuthScopedHostCreatePendingStore({
    auth,
    indexedDBProvider,
    cryptoProvider,
    ...(now === undefined ? {} : { now }),
  });
  const httpClient = createHostSessionHttpClient({
    baseUrl,
    fetchImpl,
    getIdToken: async () => {
      const currentUser = auth.currentUser;
      if (!currentUser || currentUser.uid !== pinnedUid ||
          typeof currentUser.getIdToken !== "function") {
        throw new Error("HOST_CREATE_AUTH_SCOPE_CHANGED");
      }
      return currentUser.getIdToken();
    },
  });
  const coordinator = createHostManualStartCoordinator({
    idIssuer: createHostSessionIdIssuer({ cryptoProvider }),
    pendingStore,
    httpClient,
  });
  return Object.freeze({
    coordinator,
    listRecoverable: coordinator.listRecoverable,
    close: pendingStore.close,
    authUid: pinnedUid,
  });
}
