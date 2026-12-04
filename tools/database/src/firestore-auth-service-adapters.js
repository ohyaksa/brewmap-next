import { DATA_ERROR_CODES as C, fail } from "./errors.js";

const isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;

/**
 * Bridges the approved read-only Firestore identity readers to the existing
 * provider-independent Auth service accountState contract.
 *
 * This adapter intentionally does not apply the protected-data ACTIVE-only
 * policy. The Auth service owns the separate password-change allowlist
 * (ACTIVE and PENDING_ACTIVATION); all unknown states remain denied there.
 */
export function createFirestoreAuthAccountStateAdapter({ crosswalkReader, accountReader } = {}) {
  if (typeof crosswalkReader?.listByAuthUid !== "function" ||
      typeof crosswalkReader?.listByOwnerUserId !== "function" ||
      typeof accountReader?.getByOwnerUserId !== "function") {
    fail(C.TRUSTED_READER_REQUIRED);
  }

  return Object.freeze({
    async getOwnAccountLifecycleStatus({ uid } = {}) {
      if (!isNonEmptyString(uid)) fail(C.AUTH_UID_REQUIRED);

      const byUid = await crosswalkReader.listByAuthUid(uid);
      if (!Array.isArray(byUid) || byUid.length !== 1) {
        fail(C.IDENTITY_MAPPING_NOT_UNIQUE);
      }

      const forward = byUid[0];
      if (forward?.authUid !== uid || !isNonEmptyString(forward?.ownerUserId)) {
        fail(C.IDENTITY_MAPPING_MISMATCH);
      }

      const byOwner = await crosswalkReader.listByOwnerUserId(forward.ownerUserId);
      if (!Array.isArray(byOwner) || byOwner.length !== 1) {
        fail(C.IDENTITY_MAPPING_NOT_UNIQUE);
      }

      const reverse = byOwner[0];
      if (reverse?.authUid !== uid || reverse?.ownerUserId !== forward.ownerUserId) {
        fail(C.IDENTITY_MAPPING_MISMATCH);
      }

      const account = await accountReader.getByOwnerUserId(forward.ownerUserId);
      if (!account) fail(C.ACCOUNT_NOT_FOUND);
      if (account.ownerUserId !== forward.ownerUserId) fail(C.IDENTITY_MAPPING_MISMATCH);
      if (!isNonEmptyString(account.lifecycleStatus)) fail(C.ACCOUNT_STATE_UNKNOWN);

      // Return the exact persisted logical status. Do not coerce or grant access.
      return account.lifecycleStatus;
    }
  });
}
