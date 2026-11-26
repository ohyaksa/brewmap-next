import { normalizeUserId, createVirtualEmailAlias, createProvisioningRequestId } from "./identity.js";
import { ProvisioningStatus, transitionProvisioningRequest, assertCrosswalkPairIsAvailable } from "./provisioning-state.js";

function safeAuditRecord({ requestId, event, actorId, uid = null, ownerUserId = null, status, reasonCode = null, occurredAt = new Date().toISOString() }) {
  return Object.freeze({ requestId, event, actorId, uid, ownerUserId, status, reasonCode, occurredAt });
}

export async function provisionUser(input, adapters) {
  const normalizedUserId = normalizeUserId(input?.userId);
  const alias = createVirtualEmailAlias(normalizedUserId, input?.aliasDomain);
  if (!input?.actorId) throw new Error("actorId is required");
  if (!input?.temporaryPassword || input.temporaryPassword.length < 12) {
    throw new Error("A temporary password of at least 12 characters is required");
  }
  if (!adapters?.requests || !adapters?.auth || !adapters?.crosswalk || !adapters?.audit || !adapters?.ownerIds) {
    throw new Error("All trusted provisioning adapters are required");
  }

  const requestId = input.requestId || createProvisioningRequestId();
  const existing = await adapters.requests.get(requestId);
  if (existing?.status === ProvisioningStatus.COMPLETED) return existing;
  if (existing && existing.normalizedUserId !== normalizedUserId) {
    throw new Error("REQUEST_ID_REUSED_FOR_DIFFERENT_USER");
  }

  let request = existing || {
    requestId, normalizedUserId, status: ProvisioningStatus.REQUESTED,
    uid: null, ownerUserId: null, createdAt: new Date().toISOString()
  };
  if (!existing) await adapters.requests.create(request);
  await adapters.audit.append(safeAuditRecord({ requestId, event: "PROVISIONING_REQUESTED", actorId: input.actorId, status: request.status }));

  try {
    let uid = request.uid;
    if (!uid) {
      const authUser = await adapters.auth.findByEmail(alias);
      if (authUser) throw new Error("AUTH_ACCOUNT_EXISTS_WITHOUT_MATCHING_REQUEST");
      const created = await adapters.auth.createUser({ email: alias, password: input.temporaryPassword, disabled: true });
      uid = created.uid;
      request = transitionProvisioningRequest(request, ProvisioningStatus.AUTH_CREATED);
      request = { ...request, uid };
      await adapters.requests.save(request);
      await adapters.audit.append(safeAuditRecord({ requestId, event: "AUTH_ACCOUNT_CREATED", actorId: input.actorId, uid, status: request.status }));
    }

    let ownerUserId = request.ownerUserId;
    if (!ownerUserId) {
      ownerUserId = await adapters.ownerIds.getOrAllocateForRequest(requestId);
      if (!ownerUserId) throw new Error("OWNER_ID_ALLOCATION_FAILED");
      request = { ...request, ownerUserId };
      await adapters.requests.save(request);
    }

    const existingPair = await adapters.crosswalk.findPair(uid, ownerUserId);
    assertCrosswalkPairIsAvailable(existingPair?.byUid || {}, existingPair?.byOwner || {}, uid, ownerUserId);
    if (!existingPair?.exactMatch) {
      await adapters.crosswalk.createImmutablePair({ uid, ownerUserId, normalizedUserId });
    }

    request = transitionProvisioningRequest(request, ProvisioningStatus.CROSSWALK_CREATED);
    await adapters.requests.save(request);
    request = transitionProvisioningRequest(request, ProvisioningStatus.COMPLETED);
    await adapters.requests.save(request);
    await adapters.audit.append(safeAuditRecord({ requestId, event: "PROVISIONING_COMPLETED", actorId: input.actorId, uid, ownerUserId, status: request.status }));
    return request;
  } catch (error) {
    const latest = await adapters.requests.get(requestId);
    if (latest && ![ProvisioningStatus.COMPLETED, ProvisioningStatus.FAILED].includes(latest.status)) {
      const next = latest.uid ? ProvisioningStatus.PARTIAL : ProvisioningStatus.FAILED;
      const recoverable = transitionProvisioningRequest(latest, next, { errorCode: error.code || "PROVISIONING_STEP_FAILED" });
      await adapters.requests.save(recoverable);
      await adapters.audit.append(safeAuditRecord({ requestId, event: "PROVISIONING_INTERRUPTED", actorId: input.actorId, uid: latest.uid, ownerUserId: latest.ownerUserId, status: recoverable.status, reasonCode: error.code || "PROVISIONING_STEP_FAILED" }));
    }
    throw error;
  }
}

export const auditRecordFactory = safeAuditRecord;
