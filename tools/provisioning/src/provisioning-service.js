import { normalizeUserId, createVirtualEmailAlias, createProvisioningRequestId } from "./identity.js";
import { ProvisioningStatus, transitionProvisioningRequest, assertCrosswalkPairIsAvailable } from "./provisioning-state.js";

const MIN_TEMP_PASSWORD_LENGTH = 12;
const LEASE_MS = 60_000;
const SAFE_REASON = /^[A-Z0-9_]{1,64}$/;

function safeAuditRecord({ requestId, event, actorId, uid = null, ownerUserId = null, processingStatus, lifecycleStatus = null, reasonCode = null, occurredAt = new Date().toISOString() }) {
  if (!requestId || !event || !actorId || !processingStatus) throw new Error("AUDIT_REQUIRED_FIELD_MISSING");
  if (reasonCode !== null && !SAFE_REASON.test(reasonCode)) reasonCode = "UNCLASSIFIED_FAILURE";
  return Object.freeze({ requestId, event, actorId, uid, ownerUserId, processingStatus, lifecycleStatus, reasonCode, occurredAt });
}

function requireAdapters(adapters) {
  const required = [
    ["requests", ["get", "claim", "save", "release"]],
    ["auth", ["findByEmail", "createUser", "setDisabled"]],
    ["ownerIds", ["getOrAllocateForRequest"]],
    ["crosswalk", ["findPair", "createImmutablePair"]],
    ["lifecycle", ["get", "transition"]],
    ["adminAuth", ["assertMasterMfa"]],
    ["audit", ["append"]]
  ];
  for (const [group, methods] of required) {
    for (const method of methods) {
      if (typeof adapters?.[group]?.[method] !== "function") {
        throw new Error(`TRUSTED_ADAPTER_REQUIRED:${group}.${method}`);
      }
    }
  }
}

export async function provisionUser(input, adapters) {
  const normalizedUserId = normalizeUserId(input?.userId);
  const alias = createVirtualEmailAlias(normalizedUserId, input?.aliasDomain);
  if (!input?.actorId) throw new Error("ACTOR_ID_REQUIRED");
  if (typeof input?.temporaryPassword !== "string" || input.temporaryPassword.length < MIN_TEMP_PASSWORD_LENGTH) {
    throw new Error("TEMPORARY_PASSWORD_MIN_12_REQUIRED");
  }
  requireAdapters(adapters);
  await adapters.adminAuth.assertMasterMfa({ actorId: input.actorId, proof: input.mfaProof });

  const requestId = input.requestId || createProvisioningRequestId();
  const leaseOwner = input.operationId || createProvisioningRequestId();
  const claim = await adapters.requests.claim({ requestId, normalizedUserId, leaseOwner, leaseMs: LEASE_MS });
  if (!claim?.acquired) {
    if (claim?.request?.status === ProvisioningStatus.COMPLETED) return claim.request;
    throw new Error(claim?.reasonCode || "PROVISIONING_REQUEST_ALREADY_CLAIMED");
  }

  try {
    let request = await adapters.requests.get(requestId);
    if (!request) {
      request = {
        requestId, normalizedUserId, status: ProvisioningStatus.REQUESTED,
        uid: null, ownerUserId: null, createdAt: new Date().toISOString()
      };
      await adapters.requests.save(request);
    }
    if (request.normalizedUserId !== normalizedUserId) throw new Error("REQUEST_ID_REUSED_FOR_DIFFERENT_USER");

    await adapters.audit.append(safeAuditRecord({
      requestId, event: "PROVISIONING_CLAIMED", actorId: input.actorId,
      uid: request.uid, ownerUserId: request.ownerUserId, processingStatus: request.status
    }));

    let uid = request.uid;
    if (!uid) {
      // Reconcile first: never blindly create after a timeout/unknown result.
      let authUser = await adapters.auth.findByEmail(alias);
      if (authUser) {
        if (authUser.provisioningRequestId !== requestId) throw new Error("AUTH_ALIAS_OWNED_BY_DIFFERENT_REQUEST");
        uid = authUser.uid;
      } else {
        try {
          const created = await adapters.auth.createUser({
            email: alias, password: input.temporaryPassword, disabled: true,
            provisioningRequestId: requestId
          });
          uid = created?.uid;
          if (!uid) throw new Error("AUTH_CREATE_RESPONSE_UNKNOWN");
        } catch (createError) {
          // A transport error may mean Auth created the user. Re-read and bind only by request marker.
          authUser = await adapters.auth.findByEmail(alias);
          if (!authUser || authUser.provisioningRequestId !== requestId || !authUser.uid) {
            const unknown = new Error("AUTH_CREATE_RESPONSE_UNKNOWN");
            unknown.code = "AUTH_CREATE_RESPONSE_UNKNOWN";
            throw unknown;
          }
          uid = authUser.uid;
        }
      }
      request = transitionProvisioningRequest(request, ProvisioningStatus.AUTH_CREATED);
      request = { ...request, uid };
      await adapters.requests.save(request);
    }

    let ownerUserId = request.ownerUserId;
    if (!ownerUserId) {
      ownerUserId = await adapters.ownerIds.getOrAllocateForRequest({ requestId, normalizedUserId });
      if (!ownerUserId) throw new Error("OWNER_ID_ALLOCATION_FAILED");
      request = { ...request, ownerUserId };
      await adapters.requests.save(request);
    }

    const existingPair = await adapters.crosswalk.findPair({ uid, ownerUserId });
    assertCrosswalkPairIsAvailable(existingPair?.byUid || {}, existingPair?.byOwner || {}, uid, ownerUserId);
    if (!existingPair?.exactMatch) {
      // Adapter contract MUST perform both-direction uniqueness checks and insert atomically.
      await adapters.crosswalk.createImmutablePair({ uid, ownerUserId, normalizedUserId, requestId });
    }

    if (request.status !== ProvisioningStatus.CROSSWALK_CREATED) {
      request = transitionProvisioningRequest(request, ProvisioningStatus.CROSSWALK_CREATED);
      await adapters.requests.save(request);
    }

    // Account lifecycle is distinct from provisioning processing state.
    let lifecycle = await adapters.lifecycle.get({ uid, ownerUserId });
    if (lifecycle?.status === "PENDING_ACTIVATION") {
      await adapters.lifecycle.transition({
        uid, ownerUserId, expectedStatus: "PENDING_ACTIVATION", nextStatus: "ACTIVATING",
        requestId, actorId: input.actorId
      });
      lifecycle = { ...lifecycle, status: "ACTIVATING" };
    }
    if (lifecycle?.status !== "ACTIVATING" && lifecycle?.status !== "ACTIVE") {
      throw new Error("ACCOUNT_LIFECYCLE_NOT_ACTIVATABLE");
    }
    if (lifecycle.status !== "ACTIVE") {
      await adapters.auth.setDisabled({ uid, disabled: false });
      await adapters.lifecycle.transition({
        uid, ownerUserId, expectedStatus: "ACTIVATING", nextStatus: "ACTIVE",
        requestId, actorId: input.actorId
      });
    }

    request = transitionProvisioningRequest(request, ProvisioningStatus.COMPLETED);
    await adapters.requests.save(request);
    await adapters.audit.append(safeAuditRecord({
      requestId, event: "PROVISIONING_COMPLETED", actorId: input.actorId,
      uid, ownerUserId, processingStatus: request.status, lifecycleStatus: "ACTIVE"
    }));
    return request;
  } catch (error) {
    const latest = await adapters.requests.get(requestId);
    if (latest && ![ProvisioningStatus.COMPLETED, ProvisioningStatus.FAILED].includes(latest.status)) {
      const next = latest.uid ? ProvisioningStatus.PARTIAL : ProvisioningStatus.RESPONSE_UNKNOWN;
      const recoverable = transitionProvisioningRequest(latest, next, {
        errorCode: SAFE_REASON.test(error.code || "") ? error.code : "PROVISIONING_STEP_FAILED"
      });
      await adapters.requests.save(recoverable);
      await adapters.audit.append(safeAuditRecord({
        requestId, event: "PROVISIONING_INTERRUPTED", actorId: input.actorId,
        uid: latest.uid, ownerUserId: latest.ownerUserId,
        processingStatus: recoverable.status,
        reasonCode: SAFE_REASON.test(error.code || "") ? error.code : "PROVISIONING_STEP_FAILED"
      }));
    }
    throw error;
  } finally {
    await adapters.requests.release({ requestId, leaseOwner });
  }
}

export const auditRecordFactory = safeAuditRecord;
