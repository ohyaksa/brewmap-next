import { normalizeUserId, createVirtualEmailAlias } from "./identity.js";
import { validateUserPassword } from "./password-policy.js";

const PASSWORD_CHANGE_ALLOWED_STATES = new Set(["ACTIVE", "PENDING_ACTIVATION"]);
const SAFE_AUTH_ERROR_CODES = new Set([
  "AUTH_TEMPORARILY_THROTTLED",
  "NETWORK_ERROR",
  "REAUTHENTICATION_REQUIRED",
  "REAUTHENTICATION_FAILED",
  "PASSWORD_CHANGE_RESULT_UNKNOWN"
]);

function codedError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function normalizedProviderCode(error, fallback) {
  const providerCode = typeof error?.code === "string" ? error.code : "";
  const map = {
    "auth/too-many-requests": "AUTH_TEMPORARILY_THROTTLED",
    "auth/network-request-failed": "NETWORK_ERROR",
    "auth/requires-recent-login": "REAUTHENTICATION_REQUIRED",
    "auth/invalid-credential": "INVALID_CREDENTIALS",
    "auth/invalid-login-credentials": "INVALID_CREDENTIALS",
    "auth/user-not-found": "INVALID_CREDENTIALS",
    "auth/wrong-password": "INVALID_CREDENTIALS"
  };
  const normalized = map[providerCode] || providerCode;
  return SAFE_AUTH_ERROR_CODES.has(normalized) ? normalized : fallback;
}

function requireCoreAdapters({ auth, aliasDomain }) {
  for (const method of ["signInWithEmailAndPassword", "signOut"]) {
    if (typeof auth?.[method] !== "function") throw codedError(`AUTH_ADAPTER_REQUIRED:${method}`);
  }
  if (typeof aliasDomain !== "string" || !aliasDomain.trim()) {
    throw codedError("AUTH_ALIAS_DOMAIN_REQUIRED");
  }
  try {
    // Validate the explicit configuration against the existing identity contract
    // at construction time, without exposing the generated alias.
    createVirtualEmailAlias("validation", aliasDomain);
  } catch {
    throw codedError("AUTH_ALIAS_DOMAIN_INVALID");
  }
}

function requirePasswordChangeAdapters({ auth, accountState, audit }) {
  const required = [
    [auth, "getCurrentProviderUser"],
    [auth, "reauthenticateCurrentUser"],
    [auth, "updateCurrentUserPassword"],
    [accountState, "getOwnAccountLifecycleStatus"],
    [audit, "appendPasswordChanged"]
  ];
  for (const [adapter, method] of required) {
    if (typeof adapter?.[method] !== "function") {
      throw codedError(`AUTH_ADAPTER_REQUIRED:${method}`);
    }
  }
}

/**
 * Provider-independent application service core.
 * Firebase SDK, physical account-state lookup, and existing Audit persistence
 * remain injected adapters and are intentionally not implemented here.
 */
export function createAuthService({ auth, accountState, audit, aliasDomain }) {
  requireCoreAdapters({ auth, aliasDomain });

  return Object.freeze({
    async signInWithPassword(input) {
      let normalizedUserId;
      let virtualEmail;
      try {
        normalizedUserId = normalizeUserId(input?.userId);
        virtualEmail = createVirtualEmailAlias(normalizedUserId, aliasDomain);
      } catch {
        throw codedError("INVALID_CREDENTIALS");
      }

      if (typeof input?.password !== "string" || input.password.length === 0) {
        throw codedError("INVALID_CREDENTIALS");
      }

      let providerUser;
      try {
        providerUser = await auth.signInWithEmailAndPassword({
          virtualEmail,
          password: input.password
        });
      } catch (error) {
        throw codedError(normalizedProviderCode(error, "INVALID_CREDENTIALS"));
      }

      if (!providerUser?.uid || typeof providerUser.uid !== "string") {
        throw codedError("INVALID_CREDENTIALS");
      }

      // Deliberately do not call validateUserPassword() during ordinary login.
      // The internal virtual email alias never leaves this service.
      return Object.freeze({ uid: providerUser.uid, userId: normalizedUserId });
    },

    async signOut() {
      try {
        await auth.signOut();
      } catch {
        throw codedError("SIGN_OUT_FAILED");
      }
    },

    async changeOwnPassword(input) {
      requirePasswordChangeAdapters({ auth, accountState, audit });
      let currentUser;
      try {
        currentUser = await auth.getCurrentProviderUser();
      } catch {
        throw codedError("SESSION_UNAVAILABLE");
      }
      if (!currentUser?.uid || typeof currentUser.uid !== "string") {
        throw codedError("UNAUTHENTICATED");
      }

      let lifecycleStatus;
      try {
        lifecycleStatus = await accountState.getOwnAccountLifecycleStatus({ uid: currentUser.uid });
      } catch {
        throw codedError("ACCOUNT_STATE_UNAVAILABLE");
      }
      if (!PASSWORD_CHANGE_ALLOWED_STATES.has(lifecycleStatus)) {
        throw codedError("ACCOUNT_NOT_ELIGIBLE");
      }

      if (input?.newPassword !== input?.confirmNewPassword) {
        throw codedError("PASSWORD_CONFIRMATION_MISMATCH");
      }
      try {
        validateUserPassword(input?.newPassword);
      } catch {
        throw codedError("USER_PASSWORD_LENGTH_MUST_BE_6_TO_12");
      }
      if (typeof input?.currentPassword !== "string" || input.currentPassword.length === 0) {
        throw codedError("REAUTHENTICATION_FAILED");
      }

      try {
        await auth.reauthenticateCurrentUser({ currentPassword: input.currentPassword });
      } catch (error) {
        throw codedError(normalizedProviderCode(error, "REAUTHENTICATION_FAILED"));
      }

      try {
        await auth.updateCurrentUserPassword({ newPassword: input.newPassword });
      } catch (error) {
        // Once the provider update has been submitted, an unclassified/network
        // error is treated as unknown. Never replay this mutation automatically.
        const code = normalizedProviderCode(error, "PASSWORD_CHANGE_RESULT_UNKNOWN");
        throw codedError(code === "NETWORK_ERROR" ? "PASSWORD_CHANGE_RESULT_UNKNOWN" : code);
      }

      try {
        // The adapter maps this non-secret intent to the existing Audit schema.
        await audit.appendPasswordChanged({ uid: currentUser.uid });
        return Object.freeze({
          status: "PASSWORD_CHANGED",
          credentialChanged: true,
          auditRecorded: true
        });
      } catch {
        // Credential change is already confirmed; this is not a password-change
        // failure and must be reconciled as an Audit-only pending result.
        return Object.freeze({
          status: "PASSWORD_CHANGED_AUDIT_PENDING",
          credentialChanged: true,
          auditRecorded: false
        });
      }
    }
  });
}
