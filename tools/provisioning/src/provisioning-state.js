export const ProvisioningStatus = Object.freeze({
  REQUESTED: "REQUESTED",
  AUTH_CREATED: "AUTH_CREATED",
  CROSSWALK_CREATED: "CROSSWALK_CREATED",
  COMPLETED: "COMPLETED",
  PARTIAL: "PARTIAL",
  FAILED: "FAILED",
  RESPONSE_UNKNOWN: "RESPONSE_UNKNOWN"
});

const ALLOWED_TRANSITIONS = Object.freeze({
  REQUESTED: new Set(["AUTH_CREATED", "FAILED", "RESPONSE_UNKNOWN"]),
  AUTH_CREATED: new Set(["CROSSWALK_CREATED", "PARTIAL", "FAILED", "RESPONSE_UNKNOWN"]),
  CROSSWALK_CREATED: new Set(["COMPLETED", "PARTIAL", "RESPONSE_UNKNOWN"]),
  PARTIAL: new Set(["AUTH_CREATED", "CROSSWALK_CREATED", "FAILED", "RESPONSE_UNKNOWN"]),
  RESPONSE_UNKNOWN: new Set(["AUTH_CREATED", "CROSSWALK_CREATED", "COMPLETED", "FAILED"]),
  FAILED: new Set(),
  COMPLETED: new Set()
});

export function transitionProvisioningRequest(current, next, metadata = {}) {
  if (!current || !Object.hasOwn(ProvisioningStatus, current.status)) {
    throw new Error("Unknown current provisioning status");
  }
  if (!Object.hasOwn(ProvisioningStatus, next)) {
    throw new Error("Unknown next provisioning status");
  }
  if (!ALLOWED_TRANSITIONS[current.status].has(next)) {
    throw new Error(`Invalid provisioning transition: ${current.status} -> ${next}`);
  }

  return Object.freeze({
    ...current,
    status: next,
    updatedAt: metadata.updatedAt ?? new Date().toISOString(),
    lastErrorCode: metadata.errorCode ?? null
  });
}

export function assertCrosswalkPairIsAvailable(existingByUid, existingByOwner, uid, ownerUserId) {
  if (!uid || !ownerUserId) throw new Error("uid and ownerUserId are required");

  const uidOwner = existingByUid?.[uid];
  const ownerUid = existingByOwner?.[ownerUserId];

  if (uidOwner && uidOwner !== ownerUserId) {
    throw new Error("UID_ALREADY_MAPPED");
  }
  if (ownerUid && ownerUid !== uid) {
    throw new Error("OWNER_ALREADY_MAPPED");
  }

  return true;
}
