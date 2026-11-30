import { DATA_ERROR_CODES as C, fail } from "./errors.js";

const isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;

/**
 * Resolve an internal owner context from a trusted authentication UID.
 *
 * Reader methods return canonical adapter DTOs, not raw physical documents:
 * - crosswalkReader.listByAuthUid(authUid) -> [{ authUid, ownerUserId }]
 * - crosswalkReader.listByOwnerUserId(ownerUserId) -> [{ authUid, ownerUserId }]
 * - accountReader.getByOwnerUserId(ownerUserId) -> { ownerUserId, lifecycleStatus }
 *
 * The adapter owns all physical path/field mapping. This module deliberately
 * does not assume Firestore collection names or document structure.
 */
export async function resolveOwnerContext({ authUid, crosswalkReader, accountReader } = {}) {
  if (!isNonEmptyString(authUid)) fail(C.AUTH_UID_REQUIRED);

  if (typeof crosswalkReader?.listByAuthUid !== "function" ||
      typeof crosswalkReader?.listByOwnerUserId !== "function" ||
      typeof accountReader?.getByOwnerUserId !== "function") {
    fail(C.TRUSTED_READER_REQUIRED);
  }

  const byUid = await crosswalkReader.listByAuthUid(authUid);
  if (!Array.isArray(byUid) || byUid.length !== 1) {
    fail(C.IDENTITY_MAPPING_NOT_UNIQUE);
  }

  const first = byUid[0];
  if (!isNonEmptyString(first?.ownerUserId) || first.authUid !== authUid) {
    fail(C.IDENTITY_MAPPING_MISMATCH);
  }

  const byOwner = await crosswalkReader.listByOwnerUserId(first.ownerUserId);
  if (!Array.isArray(byOwner) || byOwner.length !== 1) {
    fail(C.IDENTITY_MAPPING_NOT_UNIQUE);
  }

  const reverse = byOwner[0];
  if (reverse?.ownerUserId !== first.ownerUserId || reverse?.authUid !== authUid) {
    fail(C.IDENTITY_MAPPING_MISMATCH);
  }

  const account = await accountReader.getByOwnerUserId(first.ownerUserId);
  if (!account) fail(C.ACCOUNT_NOT_FOUND);
  if (account.ownerUserId !== first.ownerUserId) fail(C.IDENTITY_MAPPING_MISMATCH);

  // Protected data access remains ACTIVE-only. PENDING_ACTIVATION is not
  // implicitly granted access; an explicit 00_9 decision would be required.
  if (account.lifecycleStatus === "UNKNOWN" || !isNonEmptyString(account.lifecycleStatus)) {
    fail(C.ACCOUNT_STATE_UNKNOWN);
  }
  if (account.lifecycleStatus !== "ACTIVE") {
    fail(C.ACCOUNT_STATE_NOT_ACTIVE);
  }

  return Object.freeze({
    authUid,
    ownerUserId: first.ownerUserId,
    lifecycleStatus: "ACTIVE"
  });
}
