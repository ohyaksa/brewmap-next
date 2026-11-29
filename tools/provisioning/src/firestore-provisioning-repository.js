const SAFE_ERROR_CODE = /^[A-Z0-9_]{1,64}$/;
const TERMINAL = new Set(["FAILED", "COMPLETED"]);
const ALLOWED_TO_FAILED = new Set(["REQUESTED", "AUTH_CREATED", "PARTIAL", "RESPONSE_UNKNOWN"]);

function requiredText(value, code) {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value) {
    throw new TypeError(code);
  }
  return value;
}

function requiredGeneration(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError("LEASE_GENERATION_INVALID");
  return value;
}

function assertSafeErrorCode(value) {
  if (typeof value !== "string" || !SAFE_ERROR_CODE.test(value)) {
    throw new TypeError("SAFE_ERROR_CODE_INVALID");
  }
}

function assertPathId(snapshot, expectedId, field, code) {
  if (!snapshot.exists || snapshot.id !== expectedId || snapshot.get(field) !== expectedId) {
    throw new Error(code);
  }
}

function assertCurrentLease(account, request, { ownerUserId, requestId, leaseOwnerId, generation }) {
  if (account.owner_user_id !== ownerUserId ||
      account.active_provisioning_request_id !== requestId ||
      account.provisioning_lease_owner_id !== leaseOwnerId ||
      account.provisioning_lease_generation !== generation ||
      request.owner_user_id !== ownerUserId ||
      request.request_id !== requestId ||
      request.claim_generation !== generation) {
    throw new Error("LEASE_FENCE_MISMATCH");
  }
}

export function createFirestoreProvisioningRepository({
  firestore,
  timestampFromMillis,
  serverTimestamp,
  now = () => Date.now()
} = {}) {
  if (!firestore || typeof firestore.doc !== "function" || typeof firestore.runTransaction !== "function") {
    throw new TypeError("FIRESTORE_CLIENT_REQUIRED");
  }
  if (typeof timestampFromMillis !== "function" || typeof serverTimestamp !== "function") {
    throw new TypeError("FIRESTORE_TIMESTAMP_FACTORIES_REQUIRED");
  }
  if (typeof now !== "function") throw new TypeError("CLOCK_REQUIRED");

  const accountRef = (ownerUserId) => firestore.doc("user_accounts/" + requiredText(ownerUserId, "OWNER_USER_ID_REQUIRED"));
  const requestRef = (ownerUserId, requestId) =>
    firestore.doc("user_accounts/" + requiredText(ownerUserId, "OWNER_USER_ID_REQUIRED") +
      "/provisioning_requests/" + requiredText(requestId, "REQUEST_ID_REQUIRED"));
  const crosswalkRef = (authUid) => firestore.doc("identity_crosswalks/" + requiredText(authUid, "AUTH_UID_REQUIRED"));

  async function claim({ ownerUserId, requestId, leaseOwnerId, leaseMs }) {
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1) throw new RangeError("LEASE_DURATION_INVALID");
    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      if (request.owner_user_id !== ownerUserId ||
          request.canonical_user_id !== account.canonical_user_id) {
        throw new Error("REQUEST_ACCOUNT_IDENTITY_MISMATCH");
      }
      if (TERMINAL.has(request.status)) return { acquired: false, reasonCode: "REQUEST_TERMINAL", request };

      const activeRequestId = account.active_provisioning_request_id ?? null;
      if (activeRequestId !== null && activeRequestId !== requestId) {
        return { acquired: false, reasonCode: "ACCOUNT_LOCKED_BY_OTHER_REQUEST" };
      }

      const currentOwner = account.provisioning_lease_owner_id ?? null;
      const currentExpiry = account.provisioning_lease_expires_at ?? null;
      const nowMs = now();
      const expiryMs = currentExpiry && typeof currentExpiry.toMillis === "function" ? currentExpiry.toMillis() : 0;
      if (currentOwner !== null && expiryMs > nowMs) {
        return { acquired: false, reasonCode: "LEASE_HELD" };
      }

      const previousGeneration = requiredGeneration(account.provisioning_lease_generation);
      const generation = previousGeneration + 1;
      const attemptCount = request.attempt_count;
      if (!Number.isSafeInteger(attemptCount) || attemptCount < 0) throw new Error("ATTEMPT_COUNT_INVALID");

      tx.update(parent, {
        active_provisioning_request_id: requestId,
        provisioning_lease_owner_id: leaseOwnerId,
        provisioning_lease_expires_at: timestampFromMillis(nowMs + leaseMs),
        provisioning_lease_generation: generation,
        updated_at: serverTimestamp()
      });
      tx.update(child, {
        attempt_count: attemptCount + 1,
        claim_generation: generation,
        updated_at: serverTimestamp()
      });
      return { acquired: true, generation, attemptCount: attemptCount + 1 };
    });
  }

  async function release({ ownerUserId, requestId, leaseOwnerId, claimGeneration }) {
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      assertCurrentLease(account, request, { ownerUserId, requestId, leaseOwnerId, generation });
      tx.update(parent, {
        provisioning_lease_owner_id: null,
        provisioning_lease_expires_at: null,
        updated_at: serverTimestamp()
      });
      return { released: true, generation };
    });
  }

  async function markFailed({
    ownerUserId, requestId, leaseOwnerId, expectedGeneration,
    safeErrorCode, definitiveNoExternalSideEffect
  }) {
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(expectedGeneration);
    assertSafeErrorCode(safeErrorCode);
    if (definitiveNoExternalSideEffect !== true) {
      throw new Error("FAILED_REQUIRES_DEFINITIVE_NO_EXTERNAL_SIDE_EFFECT");
    }
    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation
      });
      if (!ALLOWED_TO_FAILED.has(request.status)) throw new Error("FAILED_TRANSITION_NOT_ALLOWED");
      if (account.auth_uid !== null && account.auth_uid !== undefined) {
        throw new Error("FAILED_EXTERNAL_IDENTITY_STILL_LINKED");
      }
      if (request.auth_uid !== null && request.auth_uid !== undefined) {
        const crosswalkSnap = await tx.get(crosswalkRef(request.auth_uid));
        if (crosswalkSnap.exists) throw new Error("FAILED_CROSSWALK_SIDE_EFFECT_EXISTS");
      }

      // Both writes are staged in this one transaction: either both commit or neither does.
      tx.update(child, {
        status: "FAILED",
        last_error_code: safeErrorCode,
        updated_at: serverTimestamp()
      });
      tx.update(parent, {
        active_provisioning_request_id: null,
        provisioning_lease_owner_id: null,
        provisioning_lease_expires_at: null,
        updated_at: serverTimestamp()
      });
      return { failed: true, requestId, generation };
    });
  }

  return Object.freeze({ claim, release, markFailed });
}
