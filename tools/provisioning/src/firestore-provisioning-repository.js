import {deriveStoredOwnerId} from "../../database/src/identity-v2-account-proof.mjs";
import {normalizeNewLoginId} from "../../database/src/identity-credential-policy-v2.mjs";
import { deriveProvisioningAuthUid } from "./identity.js";

const SAFE_ERROR_CODE = /^[A-Z0-9_]{1,64}$/;
const OWNER_USER_ID_PATTERN = /^usr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const REQUEST_ID_PATTERN = /^prv_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CANONICAL_USER_ID_PATTERN = /^[a-z0-9]{4,24}$/;
const TERMINAL = new Set(["FAILED", "COMPLETED"]);
const ALLOWED_TO_FAILED = new Set(["REQUESTED", "AUTH_CREATED", "PARTIAL", "RESPONSE_UNKNOWN"]);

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

function assertProvisioningAuthUid(requestId, authUid) {
  const expected = deriveProvisioningAuthUid(requestId);
  const verified = assertFirebaseAuthUidDocumentId(authUid);
  if (verified !== expected) throw new Error("AUTH_UID_REQUEST_DERIVATION_MISMATCH");
  return verified;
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
  verifyAuthUidForRequest,
  verifyAuthEnabled,
  isolatedV2
} = {}) {
  let v2Key=null;
  if(isolatedV2!==undefined){
    if(isolatedV2?.mode!=="isolated_test"||firestore?.projectId!=="demo-brewmap-next"||process.env.GCLOUD_PROJECT!=="demo-brewmap-next"||!/^127\\.0\\.0\\.1:\\d+$|^localhost:\\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST??"")||!(isolatedV2.keyBytes instanceof Uint8Array)||isolatedV2.keyBytes.byteLength!==32)throw Error("V2_PROVISIONING_EMULATOR_ONLY");
    v2Key=Uint8Array.from(isolatedV2.keyBytes);
  }
  const validateOwnerId=value=>v2Key&&typeof value==="string"&&value.length===48&&/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value)?value:assertCanonicalOwnerUserId(value);
  const verifyPair=(owner,canonical)=>{
    validateOwnerId(owner);
    if(!v2Key)return assertCanonicalUserId(canonical);
    if(deriveStoredOwnerId({canonicalUserId:canonical,keyBytes:v2Key})!==owner)throw Error("V2_OWNER_HMAC_MISMATCH");
    return canonical;
  };
  const verifyParent=(account,request,ids)=>{
    if(!v2Key)return assertParentRequestIdentity(account,request,ids);
    if(account.owner_user_id!==ids.ownerUserId||request.owner_user_id!==ids.ownerUserId||request.request_id!==ids.requestId||request.canonical_user_id!==account.canonical_user_id)throw Error("PARENT_REQUEST_IDENTITY_MISMATCH");
    verifyPair(ids.ownerUserId,account.canonical_user_id);
  };
  if (!firestore || typeof firestore.doc !== "function" || typeof firestore.collection !== "function" ||
      typeof firestore.runTransaction !== "function") {
    throw new TypeError("FIRESTORE_CLIENT_REQUIRED");
  }
  if (typeof timestampFromMillis !== "function" || typeof serverTimestamp !== "function") {
    throw new TypeError("FIRESTORE_TIMESTAMP_FACTORIES_REQUIRED");
  }
  // Lease expiry must use an explicitly supplied trusted server clock.
  // There is intentionally no Date.now() fallback at this persistence boundary.
  if (typeof now !== "function") throw new TypeError("TRUSTED_SERVER_CLOCK_REQUIRED");

  const accountRef = (ownerUserId) =>
    firestore.doc("user_accounts/" + validateOwnerId(ownerUserId));
  const requestRef = (ownerUserId, requestId) =>
    firestore.doc("user_accounts/" + validateOwnerId(ownerUserId) +
      "/provisioning_requests/" + assertProvisioningRequestId(requestId));
  const crosswalkRef = (authUid) =>
    firestore.doc("identity_crosswalks/" + assertFirebaseAuthUidDocumentId(authUid));

  async function claim({ ownerUserId, requestId, leaseOwnerId, leaseMs }) {
    validateOwnerId(ownerUserId);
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
      verifyParent(account, request, { ownerUserId, requestId });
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
    validateOwnerId(ownerUserId);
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
      verifyParent(account, request, { ownerUserId, requestId });
      if (TERMINAL.has(request.status)) throw new Error("TERMINAL_REQUEST_CANNOT_RELEASE");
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
    validateOwnerId(ownerUserId);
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
      verifyParent(account, request, { ownerUserId, requestId });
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


  async function createOrReadRequest({ ownerUserId, canonicalUserId, internalAlias, requestId } = {}) {
    validateOwnerId(ownerUserId);
    verifyPair(ownerUserId,canonicalUserId);
    if(v2Key&&(normalizeNewLoginId(canonicalUserId)!==canonicalUserId||internalAlias!=="id-"+Buffer.from(canonicalUserId,"utf8").toString("hex")+"@brewmap.local"))throw Error("V2_ENROLLMENT_POLICY_MISMATCH");
    assertProvisioningRequestId(requestId);
    requiredText(internalAlias, "INTERNAL_ALIAS_REQUIRED");

    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);
    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      const account = parentSnap.exists ? parentSnap.data() : null;
      const request = requestSnap.exists ? requestSnap.data() : null;
      if(v2Key){
        for(const [field,value] of [["canonical_user_id",canonicalUserId],["internal_alias",internalAlias]]){
          const matches=await tx.get(firestore.collection("user_accounts").where(field,"==",value).limit(2));
          if(matches.size!==(account?1:0)||matches.docs.some(d=>d.id!==ownerUserId))throw Error("V2_EXISTING_IDENTITY_CONFLICT");
        }
      }

      if (!account && request) throw new Error("REQUEST_PARENT_MISSING");
      if (!account && !request) {
        const now = serverTimestamp();
        const newAccount = {
          owner_user_id: ownerUserId,
          canonical_user_id: canonicalUserId,
          internal_alias: internalAlias,
          account_lifecycle_status: "PENDING_ACTIVATION",
          auth_uid: null,
          actor_id: null,
          active_provisioning_request_id: requestId,
          provisioning_lease_owner_id: null,
          provisioning_lease_expires_at: null,
          provisioning_lease_generation: 0,
          created_at: now,
          updated_at: now
        };
        const newRequest = {
          request_id: requestId,
          owner_user_id: ownerUserId,
          canonical_user_id: canonicalUserId,
          status: "REQUESTED",
          auth_uid: null,
          attempt_count: 0,
          claim_generation: 0,
          last_error_code: null,
          created_at: now,
          updated_at: now,
          completed_at: null
        };
        tx.create(parent, newAccount);
        tx.create(child, newRequest);
        return { created: true, replay: false, account: newAccount, request: newRequest };
      }

      if (account.owner_user_id !== ownerUserId ||
          account.canonical_user_id !== canonicalUserId ||
          account.internal_alias !== internalAlias) {
        throw new Error("ACCOUNT_IMMUTABLE_IDENTITY_CONFLICT");
      }

      if (request) {
        verifyParent(account, request, { ownerUserId, requestId });
        if (request.canonical_user_id !== canonicalUserId) {
          throw new Error("REQUEST_IMMUTABLE_IDENTITY_CONFLICT");
        }
        const activeRequestId = account.active_provisioning_request_id ?? null;
        if (TERMINAL.has(request.status)) {
          if (activeRequestId !== null) throw new Error("TERMINAL_REQUEST_PARENT_LOCK_CONFLICT");
        } else if (activeRequestId !== requestId) {
          throw new Error("PARENT_REQUEST_LOCK_MISMATCH");
        }
        return { created: false, replay: true, account, request };
      }

      if ((account.active_provisioning_request_id ?? null) !== null ||
          (account.provisioning_lease_owner_id ?? null) !== null ||
          (account.provisioning_lease_expires_at ?? null) !== null) {
        throw new Error("ACCOUNT_HAS_UNRESOLVED_PROVISIONING_REQUEST");
      }
      if (account.auth_uid !== null && account.auth_uid !== undefined) {
        throw new Error("ACCOUNT_ALREADY_LINKED");
      }
      if (account.account_lifecycle_status !== "PENDING_ACTIVATION") {
        throw new Error("ACCOUNT_LIFECYCLE_NOT_REQUESTABLE");
      }

      const currentGeneration = requiredGeneration(account.provisioning_lease_generation);
      const newRequest = {
        request_id: requestId,
        owner_user_id: ownerUserId,
        canonical_user_id: canonicalUserId,
        status: "REQUESTED",
        auth_uid: null,
        attempt_count: 0,
        claim_generation: currentGeneration,
        last_error_code: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
        completed_at: null
      };
      tx.create(child, newRequest);
      tx.update(parent, {
        active_provisioning_request_id: requestId,
        updated_at: serverTimestamp()
      });
      return {
        created: true,
        replay: false,
        account: { ...account, active_provisioning_request_id: requestId },
        request: newRequest
      };
    });
  }

  async function recordAuthCreated({
    ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid, internalAlias
  } = {}) {
    validateOwnerId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    const verifiedUid = assertProvisioningAuthUid(requestId, authUid);
    const verifiedAlias = requiredText(internalAlias, "INTERNAL_ALIAS_REQUIRED");

    if (typeof verifyAuthUidForRequest !== "function") {
      throw new Error("SERVER_SIDE_AUTH_UID_VERIFIER_REQUIRED");
    }
    const proof = await verifyAuthUidForRequest({
      ownerUserId,
      requestId,
      authUid: verifiedUid,
      internalAlias: verifiedAlias
    });
    if (!proof || proof.verified !== true || proof.authUid !== verifiedUid ||
        proof.email !== verifiedAlias || typeof proof.disabled !== "boolean") {
      throw new Error("AUTH_UID_REQUEST_PROVENANCE_UNVERIFIED");
    }

    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);
    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      verifyParent(account, request, { ownerUserId, requestId });
      if (account.internal_alias !== verifiedAlias) {
        throw new Error("AUTH_UID_INTERNAL_ALIAS_MISMATCH");
      }

      if (request.auth_uid === verifiedUid &&
          ["AUTH_CREATED", "CROSSWALK_CREATED"].includes(request.status)) {
        // A nonterminal replay may let the Orchestrator proceed to later work.
        // Recheck the current fence before acknowledging it to prevent stale workers
        // from crossing the external Auth boundary after lease takeover.
        assertCurrentLease(account, request, {
          ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
        });
        const parentUid = account.auth_uid === null || account.auth_uid === undefined
          ? null
          : assertFirebaseAuthUidDocumentId(account.auth_uid);
        const expectedParentUid = request.status === "AUTH_CREATED" ? null : verifiedUid;
        if (parentUid !== expectedParentUid) {
          throw new Error("AUTH_CREATED_REPLAY_PARENT_UID_CONFLICT");
        }
        return { recorded: false, replay: true };
      }
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      if (!new Set(["REQUESTED", "PARTIAL", "RESPONSE_UNKNOWN"]).has(request.status)) {
        throw new Error("AUTH_CREATED_TRANSITION_NOT_ALLOWED");
      }
      if (request.auth_uid !== null && request.auth_uid !== undefined &&
          request.auth_uid !== verifiedUid) {
        throw new Error("REQUEST_AUTH_UID_CONFLICT");
      }
      if (account.auth_uid !== null && account.auth_uid !== undefined) {
        throw new Error("ACCOUNT_AUTH_UID_ALREADY_LINKED");
      }
      tx.update(child, {
        status: "AUTH_CREATED",
        auth_uid: verifiedUid,
        last_error_code: null,
        updated_at: serverTimestamp()
      });
      return { recorded: true, replay: false };
    });
  }

  async function persistAuthUidAndCrosswalk({
    ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid
  } = {}) {
    validateOwnerId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    const verifiedUid = assertProvisioningAuthUid(requestId, authUid);
    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);
    const crosswalk = crosswalkRef(verifiedUid);
    const ownerCrosswalkQuery = firestore.collection("identity_crosswalks")
      .where("owner_user_id", "==", ownerUserId).limit(2);

    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap, crosswalkSnap, ownerCrosswalksSnap] = await Promise.all([
        tx.get(parent), tx.get(child), tx.get(crosswalk), tx.get(ownerCrosswalkQuery)
      ]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      verifyParent(account, request, { ownerUserId, requestId });

      if (request.status === "CROSSWALK_CREATED" &&
          request.auth_uid === verifiedUid &&
          account.auth_uid === verifiedUid &&
          crosswalkSnap.exists) {
        // T2 replay is nonterminal; only the current fenced worker may use it
        // as permission to continue the provisioning sequence.
        assertCurrentLease(account, request, {
          ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
        });
        const existing = crosswalkSnap.data();
        if (existing.auth_uid === verifiedUid &&
            existing.owner_user_id === ownerUserId &&
            existing.provisioning_request_id === requestId &&
            existing.created_at && typeof existing.created_at.toMillis === "function" &&
            ownerCrosswalksSnap.size === 1 && ownerCrosswalksSnap.docs[0].id === verifiedUid) {
          return { linked: false, replay: true };
        }
        throw new Error("CROSSWALK_REPLAY_CONFLICT");
      }

      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      if (request.status !== "AUTH_CREATED" || request.auth_uid !== verifiedUid) {
        throw new Error("CROSSWALK_AUTH_CREATED_STATE_REQUIRED");
      }
      if (account.auth_uid !== null && account.auth_uid !== undefined) {
        throw new Error("OWNER_ALREADY_MAPPED");
      }
      if (ownerCrosswalksSnap.size > 0) throw new Error("OWNER_ALREADY_MAPPED");
      if (crosswalkSnap.exists) throw new Error("UID_ALREADY_MAPPED");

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
        auth_uid: verifiedUid,
        status: "CROSSWALK_CREATED",
        last_error_code: null,
        updated_at: serverTimestamp()
      });
      return { linked: true, replay: false };
    });
  }

  async function transitionLifecycle({
    ownerUserId,
    requestId,
    leaseOwnerId,
    claimGeneration,
    expectedStatus,
    nextStatus
  } = {}) {
    validateOwnerId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    if (expectedStatus !== "PENDING_ACTIVATION" || nextStatus !== "ACTIVATING") {
      throw new Error("LIFECYCLE_TRANSITION_NOT_ALLOWED");
    }

    const parent = accountRef(ownerUserId);
    const child = requestRef(ownerUserId, requestId);
    return firestore.runTransaction(async (tx) => {
      const [parentSnap, requestSnap] = await Promise.all([tx.get(parent), tx.get(child)]);
      assertPathId(parentSnap, ownerUserId, "owner_user_id", "ACCOUNT_NOT_FOUND_OR_ID_MISMATCH");
      assertPathId(requestSnap, requestId, "request_id", "REQUEST_NOT_FOUND_OR_ID_MISMATCH");
      const account = parentSnap.data();
      const request = requestSnap.data();
      verifyParent(account, request, { ownerUserId, requestId });
      if (request.status !== "CROSSWALK_CREATED" || !request.auth_uid ||
          account.auth_uid !== request.auth_uid) {
        throw new Error("LIFECYCLE_PRECONDITION_FAILED");
      }
      const verifiedUid = assertFirebaseAuthUidDocumentId(request.auth_uid);
      const crosswalkSnap = await tx.get(crosswalkRef(verifiedUid));
      if (!crosswalkSnap.exists) throw new Error("LIFECYCLE_CROSSWALK_MISSING");
      const crosswalkFields = crosswalkSnap.data();
      if (crosswalkFields.auth_uid !== verifiedUid ||
          crosswalkFields.owner_user_id !== ownerUserId ||
          crosswalkFields.provisioning_request_id !== requestId) {
        throw new Error("LIFECYCLE_CROSSWALK_MISMATCH");
      }
      if (account.account_lifecycle_status === "ACTIVATING") {
        // ACTIVATING replay is followed by an external Auth enable/readback step.
        // Require the active lease here as well; a stale worker must not cross
        // that external side-effect boundary.
        assertCurrentLease(account, request, {
          ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
        });
        return { transitioned: false, replay: true };
      }
      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      if (account.account_lifecycle_status !== expectedStatus) {
        throw new Error("LIFECYCLE_PRECONDITION_FAILED");
      }
      tx.update(parent, {
        account_lifecycle_status: nextStatus,
        updated_at: serverTimestamp()
      });
      return { transitioned: true, replay: false };
    });
  }

  async function completeProvisioning({
    ownerUserId, requestId, leaseOwnerId, claimGeneration, authUid, internalAlias
  } = {}) {
    validateOwnerId(ownerUserId);
    assertProvisioningRequestId(requestId);
    requiredText(leaseOwnerId, "LEASE_OWNER_REQUIRED");
    const generation = requiredGeneration(claimGeneration);
    const verifiedUid = assertProvisioningAuthUid(requestId, authUid);
    const verifiedAlias = requiredText(internalAlias, "INTERNAL_ALIAS_REQUIRED");

    if (typeof verifyAuthEnabled !== "function") {
      throw new Error("SERVER_SIDE_AUTH_ENABLED_VERIFIER_REQUIRED");
    }
    const proof = await verifyAuthEnabled({
      ownerUserId,
      requestId,
      authUid: verifiedUid,
      internalAlias: verifiedAlias
    });
    if (!proof || proof.verified !== true || proof.enabled !== true ||
        proof.authUid !== verifiedUid || proof.email !== verifiedAlias) {
      throw new Error("AUTH_ENABLED_STATE_UNVERIFIED");
    }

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
      verifyParent(account, request, { ownerUserId, requestId });
      if (account.internal_alias !== verifiedAlias) {
        throw new Error("AUTH_ENABLED_ALIAS_MISMATCH");
      }
      if (request.status === "COMPLETED" &&
          account.account_lifecycle_status === "ACTIVE" &&
          request.auth_uid === verifiedUid && account.auth_uid === verifiedUid &&
          account.active_provisioning_request_id == null &&
          account.provisioning_lease_owner_id == null &&
          account.provisioning_lease_expires_at == null &&
          crosswalkSnap.exists) {
        const existing = crosswalkSnap.data();
        if (existing.auth_uid === verifiedUid && existing.owner_user_id === ownerUserId &&
            existing.provisioning_request_id === requestId) {
          return { completed: false, replay: true };
        }
        throw new Error("COMPLETION_REPLAY_CROSSWALK_CONFLICT");
      }

      assertCurrentLease(account, request, {
        ownerUserId, requestId, leaseOwnerId, generation, nowMs: serverNowMs(now)
      });
      if (account.account_lifecycle_status !== "ACTIVATING" ||
          request.status !== "CROSSWALK_CREATED" ||
          request.auth_uid !== verifiedUid || account.auth_uid !== verifiedUid ||
          !crosswalkSnap.exists) {
        throw new Error("PROVISIONING_COMPLETION_PRECONDITION_FAILED");
      }
      const crosswalkFields = crosswalkSnap.data();
      if (crosswalkFields.auth_uid !== verifiedUid ||
          crosswalkFields.owner_user_id !== ownerUserId ||
          crosswalkFields.provisioning_request_id !== requestId) {
        throw new Error("PROVISIONING_COMPLETION_CROSSWALK_MISMATCH");
      }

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
        last_error_code: null,
        updated_at: serverTimestamp()
      });
      return { completed: true, replay: false };
    });
  }

  return Object.freeze({
    createOrReadRequest,
    claim,
    recordAuthCreated,
    persistAuthUidAndCrosswalk,
    transitionLifecycle,
    completeProvisioning,
    release,
    markFailed
  });
}
