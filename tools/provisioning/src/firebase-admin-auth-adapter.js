function requiredText(value, code) {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value) {
    throw new TypeError(code);
  }
  return value;
}

function toAuthUser(record) {
  if (!record || typeof record.uid !== "string" || record.uid.length === 0 ||
      typeof record.email !== "string" || record.email.length === 0 ||
      typeof record.disabled !== "boolean") {
    throw new Error("AUTH_USER_RECORD_UNVERIFIED");
  }
  // Return only the fields needed by the provisioning boundary. Never forward
  // provider metadata, password hashes, tokens, claims, or raw UserRecord data.
  return Object.freeze({
    uid: record.uid,
    email: record.email,
    disabled: record.disabled
  });
}

function isUserNotFound(error) {
  return error?.code === "auth/user-not-found";
}

/**
 * Firebase Admin Auth adapter for the trusted server-side Provisioning boundary.
 *
 * This module does not initialize Firebase Admin or select credentials/project.
 * The caller must inject a correctly scoped Auth instance. Auth Emulator
 * integration is enabled by the official FIREBASE_AUTH_EMULATOR_HOST setting.
 */
export function createFirebaseAdminAuthProvisioningAdapter({ auth } = {}) {
  for (const method of ["getUser", "getUserByEmail", "createUser", "updateUser"]) {
    if (typeof auth?.[method] !== "function") {
      throw new TypeError("FIREBASE_ADMIN_AUTH_ADAPTER_REQUIRED:" + method);
    }
  }

  async function getUserByUid(uid) {
    requiredText(uid, "AUTH_UID_REQUIRED");
    try {
      return toAuthUser(await auth.getUser(uid));
    } catch (error) {
      if (isUserNotFound(error)) return null;
      throw error;
    }
  }

  async function findByEmail(email) {
    requiredText(email, "AUTH_EMAIL_REQUIRED");
    try {
      return toAuthUser(await auth.getUserByEmail(email));
    } catch (error) {
      if (isUserNotFound(error)) return null;
      throw error;
    }
  }

  async function createUser(input = {}) {
    const uid = requiredText(input.uid, "AUTH_UID_REQUIRED");
    const email = requiredText(input.email, "AUTH_EMAIL_REQUIRED");
    if (typeof input.password !== "string" || input.password.length === 0) {
      throw new TypeError("AUTH_PASSWORD_REQUIRED");
    }
    if (input.disabled !== true) {
      throw new TypeError("PROVISIONING_AUTH_MUST_START_DISABLED");
    }
    // Explicitly allow only the fields required by this provisioning contract.
    const record = await auth.createUser({
      uid,
      email,
      password: input.password,
      disabled: true
    });
    const mapped = toAuthUser(record);
    if (mapped.uid !== uid || mapped.email !== email || mapped.disabled !== true) {
      throw new Error("AUTH_CREATE_RESULT_UNVERIFIED");
    }
    return mapped;
  }

  async function setDisabled({ uid, disabled } = {}) {
    requiredText(uid, "AUTH_UID_REQUIRED");
    if (typeof disabled !== "boolean") throw new TypeError("AUTH_DISABLED_BOOLEAN_REQUIRED");
    return toAuthUser(await auth.updateUser(uid, { disabled }));
  }

  return Object.freeze({
    getUserByUid,
    findByEmail,
    createUser,
    setDisabled
  });
}
