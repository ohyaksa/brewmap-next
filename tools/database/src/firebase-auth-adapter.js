const REQUIRED_AUTH_METHODS = [
  "signInWithEmailAndPassword",
  "signOut",
  "onAuthStateChanged",
  "reauthenticateWithCredential",
  "updatePassword"
];

function requireSdk(sdk) {
  for (const method of REQUIRED_AUTH_METHODS) {
    if (typeof sdk?.[method] !== "function") {
      throw new TypeError(`Firebase Auth SDK method required: ${method}`);
    }
  }
  if (!sdk?.EmailAuthProvider || typeof sdk.EmailAuthProvider.credential !== "function") {
    throw new TypeError("Firebase EmailAuthProvider.credential is required");
  }
}

/**
 * Firebase modular-SDK adapter for the provider-independent Auth service.
 * The alias domain remains an explicit setting in createAuthService; this
 * adapter never creates, logs, or returns the virtual alias.
 */
export function createFirebaseAuthAdapter({ auth, sdk }) {
  if (!auth) throw new TypeError("Firebase Auth instance is required");
  requireSdk(sdk);

  function requireCurrentUser() {
    const user = auth.currentUser;
    if (!user?.uid || !user?.email) {
      const error = new Error("AUTHENTICATED_PROVIDER_USER_REQUIRED");
      error.code = "AUTHENTICATED_PROVIDER_USER_REQUIRED";
      throw error;
    }
    return user;
  }

  return Object.freeze({
    async signInWithEmailAndPassword({ virtualEmail, password }) {
      if (typeof virtualEmail !== "string" || !virtualEmail || typeof password !== "string" || !password) {
        throw new TypeError("Provider credentials are required");
      }
      const result = await sdk.signInWithEmailAndPassword(auth, virtualEmail, password);
      if (!result?.user?.uid) throw new Error("AUTH_PROVIDER_UID_MISSING");
      return result.user;
    },

    async signOut() {
      return sdk.signOut(auth);
    },

    async getCurrentProviderUser() {
      const user = auth.currentUser;
      return user?.uid ? user : null;
    },

    subscribeToAuthState(callback, onError = () => {}) {
      if (typeof callback !== "function") throw new TypeError("Auth state callback is required");
      return sdk.onAuthStateChanged(auth, callback, onError);
    },

    async reauthenticateCurrentUser({ currentPassword }) {
      const user = requireCurrentUser();
      if (typeof currentPassword !== "string" || !currentPassword) {
        throw new TypeError("Current password is required");
      }
      const credential = sdk.EmailAuthProvider.credential(user.email, currentPassword);
      return sdk.reauthenticateWithCredential(user, credential);
    },

    async updateCurrentUserPassword({ newPassword }) {
      const user = requireCurrentUser();
      if (typeof newPassword !== "string" || !newPassword) {
        throw new TypeError("New password is required");
      }
      return sdk.updatePassword(user, newPassword);
    }
  });
}
