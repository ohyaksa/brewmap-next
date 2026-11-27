import { DATA_ERROR_CODES as C, fail } from "./errors.js";

const FORBIDDEN_PATCH_KEYS = new Set(["id", "ownerUserId", "owner_user_id"]);
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function assertAdapter(adapter) {
  const required = ["create", "getById", "listByOwnerUserId", "updateById", "deleteById"];
  if (!adapter || required.some((name) => typeof adapter[name] !== "function")) {
    fail(C.ADAPTER_CONTRACT_INVALID);
  }
}

function assertOwnerContext(context) {
  if (!isPlainObject(context) || typeof context.ownerUserId !== "string" || !context.ownerUserId) {
    fail(C.OWNER_CONTEXT_REQUIRED);
  }
}

function assertPatch(patch) {
  if (!isPlainObject(patch)) fail(C.PATCH_REQUIRED);
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_PATCH_KEYS.has(key)) fail(C.IMMUTABLE_FIELD);
  }
}

/**
 * Build a provider-independent repository wrapper. The supplied adapter must
 * map canonical DTOs to an approved persistence model and enforce server-side
 * owner access independently (e.g. through trusted backend logic or Rules).
 */
export function createOwnerScopedRepository({
  adapter,
  resolveContext,
  isImmutable = () => false,
  canDelete = () => false
} = {}) {
  assertAdapter(adapter);
  if (typeof resolveContext !== "function" || typeof isImmutable !== "function" || typeof canDelete !== "function") {
    fail(C.ADAPTER_CONTRACT_INVALID);
  }

  async function contextFor(authUid) {
    const context = await resolveContext(authUid);
    assertOwnerContext(context);
    return context;
  }

  return Object.freeze({
    async create({ authUid, record } = {}) {
      const context = await contextFor(authUid);
      if (!isPlainObject(record)) fail(C.RECORD_REQUIRED);
      if ((record.ownerUserId !== undefined && record.ownerUserId !== context.ownerUserId) ||
          (record.owner_user_id !== undefined && record.owner_user_id !== context.ownerUserId)) {
        fail(C.OWNER_OVERRIDE_REJECTED);
      }
      // Never forward caller-supplied owner aliases to the persistence adapter.
      const { owner_user_id: _ignoredLegacyOwner, ...safeRecord } = record;
      const created = await adapter.create({ ...safeRecord, ownerUserId: context.ownerUserId });
      if (!created || created.ownerUserId !== context.ownerUserId) fail(C.OWNER_SCOPE_VIOLATION);
      return created;
    },

    async getById({ authUid, id } = {}) {
      const context = await contextFor(authUid);
      const record = await adapter.getById(id);
      if (record == null) return null;
      // Same response for absent and foreign-owned records avoids existence leaks.
      if (record.ownerUserId !== context.ownerUserId) return null;
      return record;
    },

    async list({ authUid } = {}) {
      const context = await contextFor(authUid);
      const records = await adapter.listByOwnerUserId(context.ownerUserId);
      if (!Array.isArray(records)) fail(C.ADAPTER_CONTRACT_INVALID);
      if (records.some((record) => record?.ownerUserId !== context.ownerUserId)) {
        fail(C.OWNER_SCOPE_VIOLATION);
      }
      return records;
    },

    async update({ authUid, id, patch } = {}) {
      const context = await contextFor(authUid);
      assertPatch(patch);
      const current = await adapter.getById(id);
      if (current == null || current.ownerUserId !== context.ownerUserId) return null;
      if (isImmutable(current)) fail(C.IMMUTABLE_RECORD);

      const updated = await adapter.updateById(id, patch, {
        ownerUserId: context.ownerUserId,
        assertMutable: (transactionCurrent) => {
          if (isImmutable(transactionCurrent)) fail(C.IMMUTABLE_RECORD);
        }
      });
      if (updated == null) return null;
      if (updated.ownerUserId !== context.ownerUserId || updated.id !== current.id) {
        fail(C.OWNER_SCOPE_VIOLATION);
      }
      return updated;
    },

    async delete({ authUid, id } = {}) {
      const context = await contextFor(authUid);
      const current = await adapter.getById(id);
      if (current == null || current.ownerUserId !== context.ownerUserId) return false;
      if (isImmutable(current)) fail(C.IMMUTABLE_RECORD);
      if (!canDelete(current)) fail(C.DELETE_NOT_ALLOWED);
      return Boolean(await adapter.deleteById(id, {
        ownerUserId: context.ownerUserId,
        assertDeletable: (transactionCurrent) => {
          if (isImmutable(transactionCurrent)) fail(C.IMMUTABLE_RECORD);
          if (!canDelete(transactionCurrent)) fail(C.DELETE_NOT_ALLOWED);
        }
      }));
    }
  });
}
