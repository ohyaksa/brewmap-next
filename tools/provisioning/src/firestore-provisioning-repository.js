const SAFE_ERROR_CODE = /^[A-Z0-9_]{1,64}$/;
const OWNER_USER_ID_PATTERN = /^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const REQUEST_ID_PATTERN = /^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CANONICAL_USER_ID_PATTERN = /^[a-z0-9]{4,24}$/;
const TERMINAL = new Set(["FAILED", "COMPLETED"]);
const ALLOWED_TO_FAILED = new Set(["REQUESTED", "AUTH_CREATED", "PARTIAL", "RESPONSE_UNKNOWN"]);
const ALLOWED_RECOVERABLE = new Set(["PARTIAL", "RESPONSE_UNKNOWN"]);
const ALLOWED_REQUEST_TRANSITIONS = new Map([
  ["REQUESTED", new Set(["AUTH_CREATED", "RESPONSE_UNKNOWN"])],
  ["AUTH_CREATED", new Set(["PARTIAL", "RESPONSE_UNKNOWN"])],
  ["CROSSWALK_CREATED", new Set(["PARTIAL", "RESPONSE_UNKNOWN"])],
  ["PARTIAL", new Set(["AUTH_CREATED", "CROSSWALK_CREATED", "RESPONSE_UNKNOWN"])],
  ["RESPONSE_UNKNOWN", new Set(["AUTH_CREATED", "CROSSWALK_CREATED"])]
]);

function isWellFormedUtf16(value) {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function utf8ByteLength(value) {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

function assertCanonicalOwnerUserId(value) {
  if (typeof value !== "string" || value.length !== 48 || !OWNER_USER_ID_PATTERN.test(value)) {
    throw new TypeError("OWNER_USER_ID_FORMAT_INVALID");
  }
  return value;
}

function assertProvisioningRequestId(value) {
  if (typeof value !== "string" || value.length !== 40 || !REQUEST_ID_PATTERN.test(value)) {
    throw new TypeError("REQUEST_ID_FORMAT_INVALID");
  }
  return value;
}

function assertCanonicalUserId(value) {
  if (typeof value !== "string" || value.length < 4 || value.length > 24 ||
      !CANONICAL_USER_ID_PATTERN.test(value)) {
    throw new TypeError("CANONICAL_USER_ID_INVALID");
  }
  return value;
}

function assertFirebaseAuthUidDocumentId(value) {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value ||
      !isWellFormedUtf16(value)) {
    throw new TypeError("AUTH_UID_DOCUMENT_ID_INVALID");
  }
  const codePointCount = Array.from(value).length;
  const reserved = value.length >= 4 && value.startsWith("__") && value.endsWith("__");
  if (codePointCount > 128 || utf8ByteLength(value) > 1500 ||
      value.includes("/") || value === "." || value === ".." || reserved) {
    throw new TypeError("AUTH_UID_DOCUMENT_ID_INVALID");
  }
  return value;
}

function serverNowMs(clock) {
  const value = clock();
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError("TRUSTED_SERVER_CLOCK_INVALID");
  }
  return value;
}

function assertParentRequestIdentity(account, request, { ownerUserId, requestId }) {
  if (account.owner_user_id !== ownerUserId ||
      request.owner_user_id !== ownerUserId ||
      request.request_id !== requestId) {
    throw new Error("PARENT_REQUEST_IDENTITY_MISMATCH");
  }
  const canonicalUserId = assertCanonicalUserId(account.canonical_user_id);
  if (request.canonical_user_id !== canonicalUserId) {
    throw new Error("PARENT_REQUEST_CANONICAL_ID_MISMATCH");
  }
}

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

function assertCurrentLease(account, request, {
  ownerUserId, requestId, leaseOwnerId, generation, nowMs
}) {
  if (account.owner_user_id !== ownerUserId ||
      account.active_provisioning_request_id !== requestId ||
      account.provisioning_lease_owner_id !== leaseOwnerId ||
      account.provisioning_lease_generation !== generation ||
      request.owner_user_id !== ownerUserId ||
      request.request_id !== requestId ||
      request.claim_generation !== generation) {
    throw new Error("LEASE_FENCE_MISMATCH");
  }
  const expiresAt = account.provisioning_lease_expires_at;
  if (!expiresAt || typeof expiresAt.toMillis !== "function") {
    throw new Error("LEASE_EXPIRY_INVALID");
  }
  const expiresAtMs = expiresAt.toMillis();
  if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= nowMs) {
    throw new Error("LEASE_EXPIRED");
  }
}

export function createFirestoreProvisioningRepository({
  firestore,
  timestampFromMillis,
  serverTimestamp,
  now,
  verifyNoExternalSideEffect,
  ownerUserIdFromCanonicalUserId
} = {}) {
  if (!firestore || typeof firestore.doc !== "function" ||
      typeof firestore.collectionGroup !== "function" ||
      typeof firestore.runTransaction !== "function") {
    throw new TypeError("FIRESTORE_CLIENT_REQUIRED");
  }
  if (typeof timestampFromMillis !== "function" || typeof serverTimestamp !== "function") {
    throw new TypeError("FIRESTORE_TIMESTAMP_FACTORIES_REQUIRED");
  }
  // Lease expiry must use an explicitly supplied trusted server clock.
  // There is intentionally no Date.now() fallback at this persistence boundary.
  if (typeof now !== "function") throw new TypeError("TRUSTED_SERVER_CLOCK_REQUIRED");
  if (typeof ownerUserIdFromCanonicalUserId !== "function") {
    throw new TypeError("TRUSTED_OWNER_USER_ID_ALLOCATOR_REQUIRED");
  }

  const accountRef = (ownerUserId) =>
    firestore.doc("user_accounts/" + assertCanonicalOwnerUserId(ownerUserId));
  const requestRef = (ownerUserId, requestId) =>
    firestore.doc("user_accounts/" + assertCanonicalOwnerUserId(ownerUserId) +
      "/provisioning_requests/" + assertProvisioningRequestId(requestId));
  const crosswalkRef = (authUid) =>
    firestore.doc("identity_crosswalks/" + assertFirebaseAuthUidDocumentId(authUid));


  function mapRequestSnapshot(snapshot) {
    const data = snapshot.data();
    return Object.freeze({
      requestId: data.request_id,
      ownerUserId: data.owner_user_id,
      canonicalUserId: data.canonical_user_id,
      status: data.status,
      authUid: data.auth_uid ?? null,
      attemptCount: data.attempt_count,
      claimGeneration: data.claim_generation,
      lastErrorCode: data.last_error_code ?? null,
      createdAt: data.created_at ?? null,
      updatedAt: data.updated_at ?? null,
      completedAt: data.completed_at ?? null
    });
  }

  function mapAccountSnapshot(snapshot) {
    const data = snapshot.data();
    return Object.freeze({
      ownerUserId: data.owner_user_id,
      canonicalUserId: data.canonical_user_id,
      internalAlias: data.internal_alias,
      accountLifecycleStatus: data.account_lifecycle_status,
      authUid: data.auth_uid ?? null,
      actorId: data.actor_id ?? null,
      activeProvisioningRequestId: data.active_provisioning_request_id ?? null,
      provisioningLeaseOwnerId: data.provisioning_lease_owner_id ?? null,
      provisioningLeaseExpiresAt: data.provisioning_lease_expires_at ?? null,
      provisioningLeaseGeneration: data.provisioning_lease_generation
    });
  }

  function assertCrosswalkMatches(snapshot, { ownerUserId, requestId, authUid }) {
    if (!snapshot.exists) throw new Error("CROSSWALK_NOT_FOUND");
    const data = snapshot.data();
    if (snapshot.id !== authUid ||
        data.auth_uid !== authUid ||
        data.owner_user_id !== ownerUserId ||
        data.provisioning_request_id !== requestId ||
        !data.created_at || typeof data.created_at.toMillis !== "function") {
      throw new Error("CROSSWALK_INTEGRITY_MISMATCH");
    }
    return data;
  }

  async function createOrReadRequest({ canonicalUserId, internalAlias, requestId }) {
    const canonical = assertCanonicalUserId(canonicalUserId);
    const requestKey = assertProvisioningRequestId(requestId);
    requiredText(internalAlias, "INTERNAL_ALIAS_REQUIRED");

    // Owner allocation is a trusted dependency, executed once before the
    // retryable Firestore transaction callback. No HMAC secret is held here.
    const allocatedOwnerUserId = assertCanonicalOwnerUserId(
      await ownerUserIdFromCanonicalUserId({ canonicalUserId: canonical })
    );
    const parent = accountRef(allocatedOwnerUserId);
    const child = requestRef(allocatedOwnerUserId, requestKey);
    const globalRequestIdQuery = firestore.collectionGroup("provisioning_requests")
      .where("request_id", "==", requestKey);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap, matchingRequests] = await Promise.all([
        tx.get(parent), tx.get(child), tx.get(globalRequestIdQuery)
      ]);
      const otherOwnerMatches = matchingRequests.docs.filter(
        document => document.ref.path !== child.path
      );
      if (otherOwnerMatches.length > 0) {
        throw new Error("REQUEST_ID_REUSED_FOR_DIFFERENT_USER");
      }
      if (parentSnap.exists !== requestSnap.exists) {
        throw new Error("ACCOUNT_REQUEST_PAIR_INCOMPLETE");
      }

      if (parentSnap.exists) {
        assertPathId(parentSnap, allocatedOwnerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
        assertPathId(requestSnap, requestKey, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
        const account = parentSnap.data();
        const request = requestSnap.data();
        if (account.canonical_user_id !== canonical ||
            request.canonical_user_id !== canonical) {
          throw new Error("REQUEST_ID_REUSED_FOR_DIFFERENT_USER");
        }
        assertParentRequestIdentity(account, request, {
          ownerUserId: allocatedOwnerUserId,
          requestId: requestKey
        });
        if (account.internal_alias !== internalAlias) {
          throw new Error("REQUEST_INTERNAL_ALIAS_MISMATCH");
        }
        if (account.active_provisioning_request_id !== requestKey &&
            !TERMINAL.has(request.status)) {
          throw new Error("ACCOUNT_LOCKED_BY_OTHER_REQUEST");
        }
        if (TERMINAL.has(request.status) &&
            account.active_provisioning_request_id !== null &&
            account.active_provisioning_request_id !== undefined) {
          throw new Error("TERMINAL_REQUEST_PARENT_LOCK_INCONSISTENT");
        }
        return Object.freeze({
          ownerUserId: allocatedOwnerUserId,
          canonicalUserId: canonical,
          internalAlias,
          request: mapRequestSnapshot(requestSnap),
          account: mapAccountSnapshot(parentSnap),
          replayed: true
        });
      }

      const timestamp = serverTimestamp();
      tx.create(parent, {
        owner_user_id: allocatedOwnerUserId,
        canonical_user_id: canonical,
        internal_alias: internalAlias,
        account_lifecycle_status: "PENDING_ACTIVATION",
        auth_uid: null,
        actor_id: null,
        active_provisioning_request_id: requestKey,
        provisioning_lease_owner_id: null,
        provisioning_lease_expires_at: null,
        provisioning_lease_generation: 0,
        created_at: timestamp,
        updated_at: timestamp
      });
      tx.create(child, {
        request_id: requestKey,
        owner_user_id: allocatedOwnerUserId,
        canonical_user_id: canonical,
        status: "REQUESTED",
        auth_uid: null,
        attempt_count: 0,
        claim_generation: 0,
        last_error_code: null,
        created_at: timestamp,
        updated_at: timestamp,
        completed_at: null
      });
      return Object.freeze({
        ownerUserId: allocatedOwnerUserId,
        canonicalUserId: canonical,
        internalAlias,
        request: Object.freeze({
          requestId: requestKey,
          ownerUserId: allocatedOwnerUserId,
          canonicalUserId: canonical,
          status: "REQUESTED",
          authUid: null,
          attemptCount: 0,
          claimGeneration: 0,
          lastErrorCode: null
        }),
        account: Object.freeze({
          ownerUserId: allocatedOwnerUserId,
          canonicalUserId: canonical,
          internalAlias,
          accountLifecycleStatus: "PENDING_ACTIVATION",
          authUid: null,
          actorId: null,
          activeProvisioningRequestId: requestKey,
          provisioningLeaseOwnerId: null,
          provisioningLeaseExpiresAt: null,
          provisioningLeaseGeneration: 0
        }),
        replayed: false
      });
    });
  }

  async function recordAuthCreated({
    ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
  }) {
    assertCanonicalOwnerUserId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    const verifiedUid = assertFirebaseAuthUidDocumentId(authUid);
    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      assertParentRequestIdentity(account, request, { ownerUserId, requestId });
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });

      if (request.auth_uid && request.auth_uid !== verifiedUid) {
        throw new Error("REQUEST_AUTH_UID_IMMUTABLE_CONFLICT");
      }
      if (request.status === "AUTH_CREATED" && request.auth_uid === verifiedUid) {
        return Object.freeze({ ...mapRequestSnapshot(requestSnap), replayed: true });
      }
      const allowed = ALLOWED_REQUEST_TRANSITIONS.get(request.status);
      if (!allowed?.has("AUTH_CREATED")) throw new Error("AUTH_CREATED_TRANSITION_NOT_ALLOWED");
      if (account.auth_uid !== null && account.auth_uid !== undefined) {
        throw new Error("ACCOUNT_AUTH_UID_ALREADY_LINKED");
      }

      tx.update(child, {
        auth_uid: verifiedUid,
        status: "AUTH_CREATED",
        updated_at: serverTimestamp()
      });
      return Object.freeze({
        ...mapRequestSnapshot(requestSnap),
        authUid: verifiedUid,
        status: "AUTH_CREATED",
        updatedAt: null,
        replayed: false
      });
    });
  }

  async function persistAuthUidAndCrosswalk({
    ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
  }) {
    assertCanonicalOwnerUserId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    const verifiedUid = assertFirebaseAuthUidDocumentId(authUid);
    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);
    const crosswalk = crosswalkRef(verifiedUid);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap, crosswalkSnap] = await Promise.all([
        tx.get(parent), tx.get(child), tx.get(crosswalk)
      ]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      assertParentRequestIdentity(account, request, { ownerUserId, requestId });
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      if (request.auth_uid !== verifiedUid) throw new Error("REQUEST_AUTH_UID_MISMATCH");
      if (account.actor_id !== null && account.actor_id !== undefined) {
        throw new Error("ACTOR_BINDING_OUT_OF_SCOPE");
      }

      if (crosswalkSnap.exists) {
        assertCrosswalkMatches(crosswalkSnap, { ownerUserId, requestId, authUid: verifiedUid });
        if (account.auth_uid !== verifiedUid || request.auth_uid !== verifiedUid) {
          throw new Error("CROSSWALK_REPLAY_STATE_MISMATCH");
        }
        if (request.status === "CROSSWALK_CREATED") {
          return Object.freeze({
            ...mapRequestSnapshot(requestSnap),
            status: "CROSSWALK_CREATED",
            replayed: true
          });
        }
        // T2 may have committed successfully while a later T3/Auth response
        // became ambiguous and the Request was recorded as PARTIAL/UNKNOWN.
        // An exact immutable Crosswalk replay may safely restore the derived
        // Request state to CROSSWALK_CREATED under the current lease fence.
        if (!ALLOWED_REQUEST_TRANSITIONS.get(request.status)?.has("CROSSWALK_CREATED")) {
          throw new Error("CROSSWALK_REPLAY_STATE_MISMATCH");
        }
        tx.update(child, {
          status: "CROSSWALK_CREATED",
          updated_at: serverTimestamp()
        });
        return Object.freeze({
          ...mapRequestSnapshot(requestSnap),
          status: "CROSSWALK_CREATED",
          replayed: true,
          stateRestored: true
        });
      }

      if (request.status !== "AUTH_CREATED" || account.auth_uid !== null && account.auth_uid !== undefined) {
        throw new Error("CROSSWALK_CREATE_PRECONDITION_FAILED");
      }

      // All reads are complete before any writes are staged.
      tx.create(crosswalk, {
        auth_uid: verifiedUid,
        owner_user_id: ownerUserId,
        provisioning_request_id: requestId,
        created_at: serverTimestamp()
      });
      tx.update(parent, {
        auth_uid: verifiedUid,
        updated_at: serverTimestamp()
      });
      tx.update(child, {
        status: "CROSSWALK_CREATED",
        auth_uid: verifiedUid,
        updated_at: serverTimestamp()
      });
      return Object.freeze({
        ...mapRequestSnapshot(requestSnap),
        authUid: verifiedUid,
        status: "CROSSWALK_CREATED",
        replayed: false
      });
    });
  }

  async function recordRecoverableFailure({
    ownerUserId, requestId, leaseOwnerId, claimGeneration,
    expectedStatus, nextStatus, safeErrorCode
  }) {
    assertCanonicalOwnerUserId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    if (!ALLOWED_RECOVERABLE.has(nextStatus)) {
      throw new Error("RECOVERABLE_STATUS_INVALID");
    }
    assertSafeErrorCode(safeErrorCode);
    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      assertParentRequestIdentity(account, request, { ownerUserId, requestId });
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      const sameRecoverableState = request.status === nextStatus &&
        ALLOWED_RECOVERABLE.has(nextStatus);
      if (request.status !== expectedStatus ||
          (!sameRecoverableState &&
           !ALLOWED_REQUEST_TRANSITIONS.get(expectedStatus)?.has(nextStatus))) {
        throw new Error("RECOVERABLE_STATUS_TRANSITION_NOT_ALLOWED");
      }

      tx.update(child, {
        status: nextStatus,
        last_error_code: safeErrorCode,
        updated_at: serverTimestamp()
      });
      return Object.freeze({
        ...mapRequestSnapshot(requestSnap),
        status: nextStatus,
        lastErrorCode: safeErrorCode,
        replayed: false
      });
    });
  }

  async function transitionLifecycle({
    ownerUserId, requestId, leaseOwnerId, claimGeneration, expectedStatus, nextStatus
  }) {
    assertCanonicalOwnerUserId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    const validTransition = expectedStatus === "PENDING_ACTIVATION" && nextStatus === "ACTIVATING" ||
      expectedStatus === "ACTIVATING" && nextStatus === "ACTIVE";
    if (!validTransition) throw new Error("ACCOUNT_LIFECYCLE_TRANSITION_NOT_ALLOWED");

    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      assertParentRequestIdentity(account, request, { ownerUserId, requestId });
      // Exact T3 finalization replay is valid after the original transaction
      // already cleared the lock and lease. Check this before lease fencing.
      if (account.account_lifecycle_status === "ACTIVE" &&
          expectedStatus === "ACTIVATING" && nextStatus === "ACTIVE" &&
          request.status === "COMPLETED" &&
          account.active_provisioning_request_id === null &&
          account.provisioning_lease_owner_id === null &&
          account.provisioning_lease_expires_at === null &&
          account.provisioning_lease_generation === generation &&
          request.claim_generation === generation) {
        if (!request.auth_uid || request.auth_uid !== account.auth_uid) {
          throw new Error("CROSSWALK_COMPLETED_STATE_POINTER_MISMATCH");
        }
        const completedCrosswalkSnap = await tx.get(crosswalkRef(request.auth_uid));
        assertCrosswalkMatches(completedCrosswalkSnap, {
          ownerUserId, requestId, authUid: request.auth_uid
        });
        return Object.freeze({
          ownerUserId, requestId, accountLifecycleStatus: "ACTIVE",
          requestStatus: "COMPLETED", replayed: true
        });
      }
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      if (account.account_lifecycle_status !== expectedStatus) {
        throw new Error("ACCOUNT_LIFECYCLE_EXPECTED_STATE_MISMATCH");
      }
      if (request.status !== "CROSSWALK_CREATED" || !request.auth_uid ||
          request.auth_uid !== account.auth_uid) {
        throw new Error("CROSSWALK_NOT_CONFIRMED_FOR_LIFECYCLE");
      }
      const crosswalk = crosswalkRef(request.auth_uid);
      const crosswalkSnap = await tx.get(crosswalk);
      assertCrosswalkMatches(crosswalkSnap, {
        ownerUserId, requestId, authUid: request.auth_uid
      });

      if (nextStatus === "ACTIVATING") {
        tx.update(parent, {
          account_lifecycle_status: "ACTIVATING",
          updated_at: serverTimestamp()
        });
        return Object.freeze({
          ownerUserId, requestId, accountLifecycleStatus: "ACTIVATING",
          requestStatus: "CROSSWALK_CREATED", replayed: false
        });
      }

      // Final T3 commit: Lifecycle ACTIVE, Request COMPLETED and account-lock /
      // lease cleanup are one transaction. Preserve the fencing generation.
      tx.update(parent, {
        account_lifecycle_status: "ACTIVE",
        active_provisioning_request_id: null,
        provisioning_lease_owner_id: null,
        provisioning_lease_expires_at: null,
        updated_at: serverTimestamp()
      });
      tx.update(child, {
        status: "COMPLETED",
        completed_at: serverTimestamp(),
        updated_at: serverTimestamp()
      });
      return Object.freeze({
        ownerUserId, requestId, accountLifecycleStatus: "ACTIVE",
        requestStatus: "COMPLETED", replayed: false
      });
    });
  }

  async function claim({ ownerUserId, requestId, leaseOwnerId, leaseMs }) {
    assertCanonicalOwnerUserId(ownerUserId);
    assertProvisioningRequestId(requestId);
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
      assertParentRequestIdentity(account, request, { ownerUserId, requestId });
      if (TERMINAL.has(request.status)) {
        return { acquired: false, reasonCode: "REQUEST_TERMINAL", request };
      }

      // createOrReadRequest must have established the Parent lock first.
      // Claim must not manufacture or steal that lock when it is null/foreign.
      if (account.active_provisioning_request_id !== requestId) {
        throw new Error("PARENT_REQUEST_LOCK_MISMATCH");
      }

      const parentGeneration = requiredGeneration(account.provisioning_lease_generation);
      const requestGeneration = requiredGeneration(request.claim_generation);
      if (parentGeneration !== requestGeneration) {
        throw new Error("LEASE_GENERATION_STATE_MISMATCH");
      }

      const currentOwner = account.provisioning_lease_owner_id ?? null;
      const currentExpiry = account.provisioning_lease_expires_at ?? null;
      if ((currentOwner === null) !== (currentExpiry === null)) {
        throw new Error("LEASE_STATE_INCONSISTENT");
      }
      const nowMs = serverNowMs(now);
      if (currentOwner !== null) {
        if (typeof currentExpiry.toMillis !== "function") {
          throw new Error("LEASE_EXPIRY_INVALID");
        }
        const expiryMs = currentExpiry.toMillis();
        if (!Number.isSafeInteger(expiryMs)) throw new Error("LEASE_EXPIRY_INVALID");
        if (expiryMs > nowMs) return { acquired: false, reasonCode: "LEASE_HELD" };
      }

      const generation = parentGeneration + 1;
      if (!Number.isSafeInteger(generation)) throw new Error("LEASE_GENERATION_EXHAUSTED");
      const attemptCount = request.attempt_count;
      if (!Number.isSafeInteger(attemptCount) || attemptCount < 0) throw new Error("ATTEMPT_COUNT_INVALID");

      tx.update(parent, {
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
    assertCanonicalOwnerUserId(ownerUserId);
    assertProvisioningRequestId(requestId);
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
      assertParentRequestIdentity(account, request, { ownerUserId, requestId });
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      tx.update(parent, {
        provisioning_lease_owner_id: null,
        provisioning_lease_expires_at: null,
        updated_at: serverTimestamp()
      });
      return { released: true, generation };
    });
  }

  async function markFailed({
    ownerUserId, requestId, leaseOwnerId, expectedGeneration, safeErrorCode
  }) {
    assertCanonicalOwnerUserId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(expectedGeneration);
    assertSafeErrorCode(safeErrorCode);

    // This verifier is injected only by trusted server-side Auth reconciliation.
    // It runs outside the retryable Firestore transaction and is never client input.
    if (typeof verifyNoExternalSideEffect !== "function") {
      throw new Error("SERVER_SIDE_EXTERNAL_EFFECT_VERIFIER_REQUIRED");
    }
    const proof = await verifyNoExternalSideEffect({ ownerUserId, requestId });
    if (!proof || proof.verified !== true || !Object.prototype.hasOwnProperty.call(proof, "authUid")) {
      throw new Error("FAILED_EXTERNAL_SIDE_EFFECT_UNVERIFIED");
    }
    const reconciledAuthUid = proof.authUid === null
      ? null
      : assertFirebaseAuthUidDocumentId(proof.authUid);

    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      assertParentRequestIdentity(account, request, { ownerUserId, requestId });
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      if (!ALLOWED_TO_FAILED.has(request.status)) throw new Error("FAILED_TRANSITION_NOT_ALLOWED");
      if (account.auth_uid !== null && account.auth_uid !== undefined) {
        assertFirebaseAuthUidDocumentId(account.auth_uid);
        throw new Error("FAILED_EXTERNAL_IDENTITY_STILL_LINKED");
      }

      const requestAuthUid = request.auth_uid === null || request.auth_uid === undefined
        ? null
        : assertFirebaseAuthUidDocumentId(request.auth_uid);
      if (requestAuthUid !== reconciledAuthUid) {
        throw new Error("FAILED_AUTH_RECONCILIATION_MISMATCH");
      }
      if (requestAuthUid !== null) {
        const crosswalkSnap = await tx.get(crosswalkRef(requestAuthUid));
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

  return Object.freeze({
    createOrReadRequest,
    claim,
    recordAuthCreated,
    persistAuthUidAndCrosswalk,
    recordRecoverableFailure,
    transitionLifecycle,
    release,
    markFailed
  });
}
