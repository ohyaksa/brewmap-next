const REQUIRED_AUTH_METHODS = [
  "signInWithEmailAndPassword",
  "signOut",
  "onAuthStateChanged",
  "reauthenticateWithCredential",
  "updatePassword"
];
function requireSdk(sdk) {
  for (const method of REQUIRED_AUTH_METHODS) {
    if (typeof sdk?.[method] !== "function") throw new TypeError(`Firebase Auth SDK method required: ${method}`);
  }
  if (!sdk?.EmailAuthProvider || typeof sdk.EmailAuthProvider.credential !== "function") {
    throw new TypeError("Firebase EmailAuthProvider.credential is required");
  }
}
function publicProviderUser(user) {
  return user?.uid ? Object.freeze({ uid: user.uid }) : null;
}
/**
 * Firebase modular-SDK adapter. Virtual alias and raw Firebase User objects
 * never leave this adapter; outward identity is the UID only.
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
      return publicProviderUser(result.user);
    },
    async signOut() {
      return sdk.signOut(auth);
    },
    async getCurrentProviderUser() {
      return publicProviderUser(auth.currentUser);
    },
    subscribeToAuthState(callback, onError = () => {}) {
      if (typeof callback !== "function") throw new TypeError("Auth state callback is required");
      return sdk.onAuthStateChanged(
        auth,
        (user) => callback(publicProviderUser(user)),
        onError
      );
    },
    async reauthenticateCurrentUser({ currentPassword }) {
      const user = requireCurrentUser();
      if (typeof currentPassword !== "string" || !currentPassword) throw new TypeError("Current password is required");
      const credential = sdk.EmailAuthProvider.credential(user.email, currentPassword);
      return sdk.reauthenticateWithCredential(user, credential);
    },
    async updateCurrentUserPassword({ newPassword }) {
      const user = requireCurrentUser();
      if (typeof newPassword !== "string" || !newPassword) throw new TypeError("New password is required");
      return sdk.updatePassword(user, newPassword);
    }
  });
}
