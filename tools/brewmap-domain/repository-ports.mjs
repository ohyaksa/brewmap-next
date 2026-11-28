/**
 * BrewMap logical domain repository ports.
 *
 * This module has no Firebase/Firestore imports, physical paths, field names,
 * schema mutations, or persistence implementation. 02 supplies the adapter.
 */
import { cloneDomainValue, deepFreezeDomainValue } from "./domain-value.mjs";

export const BREWMAP_ENTITY_TYPES = Object.freeze([
  "BeanMaster",
  "CoffeeLot",
  "VendorProduct",
  "PurchaseRecord",
  "RoastBatch",
  "BlendProfileFamily",
  "BlendProfileVersion",
  "BlendComponent",
  "Recipe",
  "RecipeVersion",
  "BrewSession",
  "BrewInputSnapshot",
  "CoffeeNote"
]);

const ENTITY_SET = new Set(BREWMAP_ENTITY_TYPES);
const VERSION_PARENT = Object.freeze({
  RecipeVersion: "Recipe",
  BlendProfileVersion: "BlendProfileFamily"
});
const VERSION_FOR_PARENT = Object.freeze({
  Recipe: "RecipeVersion",
  BlendProfileFamily: "BlendProfileVersion"
});
const APPEND_ONLY = new Set(["RecipeVersion", "BlendProfileVersion"]);
const HOST_COMMITTED_ONLY = new Set(["BrewSession", "BrewInputSnapshot"]);
const RESERVED_PATCH_KEYS = new Set(["id", "ownerUserId", "owner_user_id", "ownerActorId", "owner_actor_id"]);

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredString(value, name) {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw fail("BREWMAP_REPOSITORY_INPUT_INVALID", name + " must be a non-empty, unpadded string");
  }
  return value;
}

function assertEntity(entity) {
  if (!ENTITY_SET.has(entity)) throw fail("BREWMAP_ENTITY_UNSUPPORTED", String(entity));
}

function assertPlainRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw fail("BREWMAP_REPOSITORY_INPUT_INVALID", label + " must be a JSON object");
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw fail("BREWMAP_REPOSITORY_INPUT_INVALID", label + " must be a plain JSON object");
  }
  return value;
}

function assertNoOwnerOverride(record, label) {
  for (const key of ["ownerUserId", "owner_user_id", "ownerActorId", "owner_actor_id"]) {
    if (Object.hasOwn(record, key)) {
      throw fail("BREWMAP_OWNER_OVERRIDE_REJECTED", label + " must not supply " + key);
    }
  }
}

function assertNoReservedPatchKeys(patch) {
  for (const key of Object.keys(patch)) {
    if (RESERVED_PATCH_KEYS.has(key)) {
      throw fail("BREWMAP_IMMUTABLE_FIELD", "Patch cannot change " + key);
    }
  }
}

function assertOwnerResult(record, ownerContext, label) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID", label + " returned a non-record");
  }
  if (record.ownerUserId !== ownerContext.ownerUserId) {
    throw fail("BREWMAP_OWNER_SCOPE_VIOLATION", label + " returned a record outside the resolved owner scope");
  }
  return deepFreezeDomainValue(cloneDomainValue(record, label + " result"));
}

function assertAdapter(adapter) {
  const required = ["get", "list", "create", "update", "appendVersion"];
  if (!adapter || required.some((name) => typeof adapter[name] !== "function")) {
    throw new TypeError("Domain persistence adapter must implement get/list/create/update/appendVersion");
  }
}

function assertValidator(validators, entity, action, record, context) {
  const validate = validators?.[entity];
  if (typeof validate !== "function") {
    throw fail("BREWMAP_VALIDATOR_NOT_CONFIGURED", "No approved validator is registered for " + entity);
  }
  const result = validate({
    entity,
    action,
    record: deepFreezeDomainValue(cloneDomainValue(record, entity + " " + action)),
    ownerContext: context
  });
  if (result === false || result?.valid === false) {
    throw fail("BREWMAP_ENTITY_VALIDATION_FAILED", entity + " " + action + " failed validation");
  }
}

function assertMutableEntity(entity) {
  if (APPEND_ONLY.has(entity)) {
    throw fail("BREWMAP_APPEND_ONLY_ENTITY", entity + " can only be appended as a new version");
  }
  if (HOST_COMMITTED_ONLY.has(entity)) {
    throw fail("BREWMAP_HOST_COMMIT_REQUIRED", entity + " is written only through the approved Host commit boundary");
  }
}

function normalizeContext(context) {
  if (!context || typeof context !== "object" ||
      typeof context.ownerUserId !== "string" ||
      context.ownerUserId.trim() === "" ||
      context.ownerUserId !== context.ownerUserId.trim()) {
    throw fail("BREWMAP_OWNER_CONTEXT_INVALID", "Owner resolver did not return a canonical owner context");
  }
  return deepFreezeDomainValue(cloneDomainValue(context, "owner context"));
}

/**
 * Required adapter methods receive a trusted ownerContext, never a caller
 * supplied ownerUserId. They must enforce owner scope inside every transaction.
 *
 * Adapter methods:
 * - get({ entity, id, ownerContext })
 * - list({ entity, criteria, ownerContext })
 * - create({ entity, operationId, record, ownerContext })
 * - createRelated({ entity, operationId, record, references, ownerContext })
 * - update({ entity, id, patch, ownerContext, assertMutable })
 * - getVersion({ entity, parentEntity, parentId, id, ownerContext })
 * - listVersions({ entity, parentEntity, parentId, criteria, ownerContext })
 * - appendVersion({ entity, parentEntity, parentId, operationId, snapshot, provenance, ownerContext })
 * - createWithInitialVersion({ parentEntity, versionEntity, operationId, parentRecord, versionSnapshot, provenance, ownerContext })
 *
 * Optional many-to-many CoffeeNote/BrewSession methods:
 * - linkCoffeeNoteToBrewSession({ coffeeNoteId, brewSessionId, operationId, ownerContext })
 * - unlinkCoffeeNoteFromBrewSession({ coffeeNoteId, brewSessionId, operationId, ownerContext })
 * - listCoffeeNoteBrewSessions({ coffeeNoteId, ownerContext })
 * - listBrewSessionCoffeeNotes({ brewSessionId, ownerContext })
 *
 * This is a logical adapter contract. 02 maps it to the approved DB/Schema
 * representation; no physical relation layout is prescribed here.
 */
export function createBrewMapRepositoryPorts({
  resolveOwnerContext,
  adapter,
  validators,
  isImmutable = () => false,
  assertCoffeeNoteSessionLink,
  assertEntityReferences
} = {}) {
  if (typeof resolveOwnerContext !== "function") throw new TypeError("resolveOwnerContext is required");
  assertAdapter(adapter);
  if (typeof isImmutable !== "function") throw new TypeError("isImmutable must be a function");
  if (assertEntityReferences !== undefined && typeof assertEntityReferences !== "function") {
    throw new TypeError("assertEntityReferences must be a function");
  }

  async function ownerFor(authUid) {
    requiredString(authUid, "authUid");
    return normalizeContext(await resolveOwnerContext(authUid));
  }

  async function getWithContext(entity, id, ownerContext) {
    assertEntity(entity);
    requiredString(id, "id");
    const record = await adapter.get({ entity, id, ownerContext });
    if (record == null) return null;
    return assertOwnerResult(record, ownerContext, "get(" + entity + ")");
  }

  async function listWithContext(entity, criteria, ownerContext) {
    assertEntity(entity);
    const safeCriteria = criteria === undefined ? {} : cloneDomainValue(criteria, "criteria");
    assertPlainRecord(safeCriteria, "criteria");
    const records = await adapter.list({ entity, criteria: safeCriteria, ownerContext });
    if (!Array.isArray(records)) throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID", "list() must return an array");
    return Object.freeze(records.map((record) => assertOwnerResult(record, ownerContext, "list(" + entity + ")")));
  }

  return Object.freeze({
    async get({ entity, id, authUid } = {}) {
      return getWithContext(entity, id, await ownerFor(authUid));
    },

    async list({ entity, criteria, authUid } = {}) {
      return listWithContext(entity, criteria, await ownerFor(authUid));
    },

    async create({ entity, record, operationId, authUid } = {}) {
      assertEntity(entity);
      assertMutableEntity(entity);
      requiredString(operationId, "operationId");
      const context = await ownerFor(authUid);
      assertPlainRecord(record, entity + " record");
      assertNoOwnerOverride(record, entity + " record");
      const safeRecord = cloneDomainValue(record, entity + " record");
      assertValidator(validators, entity, "create", safeRecord, context);
      const created = await adapter.create({
        entity,
        operationId,
        record: deepFreezeDomainValue(safeRecord),
        ownerContext: context
      });
      return assertOwnerResult(created, context, "create(" + entity + ")");
    },

    async createRelated({
      entity, record, references, operationId, authUid
    } = {}) {
      assertEntity(entity);
      assertMutableEntity(entity);
      requiredString(operationId, "operationId");
      const context = await ownerFor(authUid);
      assertPlainRecord(record, entity + " record");
      assertNoOwnerOverride(record, entity + " record");
      if (!Array.isArray(references) || references.length === 0) {
        throw fail("BREWMAP_RELATIONSHIP_INPUT_INVALID", "At least one explicit reference is required");
      }
      if (typeof assertEntityReferences !== "function" ||
          typeof adapter.createRelated !== "function") {
        throw fail("BREWMAP_RELATIONSHIP_ADAPTER_UNAVAILABLE", "Related create requires both a domain validator and transaction adapter");
      }
      const safeRecord = cloneDomainValue(record, entity + " record");
      const resolvedReferences = [];
      const seen = new Set();
      for (const reference of references) {
        assertPlainRecord(reference, "relationship reference");
        assertEntity(reference.entity);
        requiredString(reference.id, "reference id");
        requiredString(reference.role, "reference role");
        const referenceKey = reference.entity + "|" + reference.id + "|" + reference.role;
        if (seen.has(referenceKey)) throw fail("BREWMAP_RELATIONSHIP_INPUT_INVALID", "Duplicate relationship reference");
        seen.add(referenceKey);
        const target = await getWithContext(reference.entity, reference.id, context);
        if (!target) throw fail("BREWMAP_RELATIONSHIP_TARGET_NOT_FOUND", "Reference target is missing or inaccessible");
        resolvedReferences.push({
          entity: reference.entity,
          id: reference.id,
          role: reference.role,
          record: target
        });
      }
      assertValidator(validators, entity, "createRelated", safeRecord, context);
      assertEntityReferences({
        entity,
        record: deepFreezeDomainValue(cloneDomainValue(safeRecord, entity + " related record")),
        references: deepFreezeDomainValue(cloneDomainValue(resolvedReferences, "resolved references")),
        ownerContext: context
      });
      const saved = await adapter.createRelated({
        entity,
        operationId,
        record: deepFreezeDomainValue(safeRecord),
        references: deepFreezeDomainValue(resolvedReferences.map(({entity: refEntity,id,role})=>({entity:refEntity,id,role}))),
        ownerContext: context
      });
      return assertOwnerResult(saved, context, "createRelated(" + entity + ")");
    },

    async update({ entity, id, patch, authUid } = {}) {
      assertEntity(entity);
      assertMutableEntity(entity);
      requiredString(id, "id");
      const context = await ownerFor(authUid);
      assertPlainRecord(patch, entity + " patch");
      assertNoReservedPatchKeys(patch);
      const safePatch = cloneDomainValue(patch, entity + " patch");
      assertValidator(validators, entity, "update", safePatch, context);
      const current = await getWithContext(entity, id, context);
      if (!current) return null;
      if (isImmutable(entity, current)) throw fail("BREWMAP_IMMUTABLE_RECORD", entity + " is immutable");
      const assertMutable = (transactionCurrent) => {
        if (!transactionCurrent || transactionCurrent.ownerUserId !== context.ownerUserId) {
          throw fail("BREWMAP_OWNER_SCOPE_VIOLATION", "Current record owner changed before update");
        }
        if (isImmutable(entity, transactionCurrent)) {
          throw fail("BREWMAP_IMMUTABLE_RECORD", entity + " became immutable before update");
        }
      };
      const updated = await adapter.update({
        entity,
        id,
        patch: deepFreezeDomainValue(safePatch),
        ownerContext: context,
        assertMutable
      });
      if (updated == null) return null;
      return assertOwnerResult(updated, context, "update(" + entity + ")");
    },

    async getVersion({ entity, parentId, id, authUid } = {}) {
      assertEntity(entity);
      const parentEntity = VERSION_PARENT[entity];
      if (!parentEntity) throw fail("BREWMAP_VERSION_ENTITY_UNSUPPORTED", entity + " is not a version stream");
      requiredString(parentId, "parentId");
      requiredString(id, "id");
      const context = await ownerFor(authUid);
      const parent = await getWithContext(parentEntity, parentId, context);
      if (!parent) throw fail("BREWMAP_PARENT_NOT_FOUND", parentEntity + " is missing or inaccessible");
      if (typeof adapter.getVersion !== "function") {
        throw fail("BREWMAP_VERSION_READ_UNAVAILABLE", "Version-specific read adapter is not configured");
      }
      const record = await adapter.getVersion({
        entity, parentEntity, parentId, id, ownerContext: context
      });
      if (record == null) return null;
      const safe = assertOwnerResult(record, context, "getVersion(" + entity + ")");
      if (safe.parentId !== parentId || safe.id !== id ||
          !Number.isSafeInteger(safe.versionNumber) || safe.versionNumber < 1) {
        throw fail("BREWMAP_VERSION_HISTORY_INVALID", "Version record has invalid parent, identity or sequence");
      }
      return safe;
    },

    async listVersions({ entity, parentId, criteria, authUid } = {}) {
      assertEntity(entity);
      const parentEntity = VERSION_PARENT[entity];
      if (!parentEntity) throw fail("BREWMAP_VERSION_ENTITY_UNSUPPORTED", entity + " is not a version stream");
      requiredString(parentId, "parentId");
      const context = await ownerFor(authUid);
      const parent = await getWithContext(parentEntity, parentId, context);
      if (!parent) throw fail("BREWMAP_PARENT_NOT_FOUND", parentEntity + " is missing or inaccessible");
      if (typeof adapter.listVersions !== "function") {
        throw fail("BREWMAP_VERSION_READ_UNAVAILABLE", "Version-list adapter is not configured");
      }
      const safeCriteria = criteria === undefined ? {} : cloneDomainValue(criteria, entity + " version criteria");
      assertPlainRecord(safeCriteria, "version criteria");
      const rows = await adapter.listVersions({
        entity, parentEntity, parentId, criteria:safeCriteria, ownerContext:context
      });
      if (!Array.isArray(rows)) throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID", "listVersions() must return an array");
      let previous = 0;
      const versions = rows.map((row) => {
        const safe = assertOwnerResult(row, context, "listVersions(" + entity + ")");
        if (safe.parentId !== parentId || typeof safe.id !== "string" ||
            !Number.isSafeInteger(safe.versionNumber) || safe.versionNumber <= previous) {
          throw fail("BREWMAP_VERSION_HISTORY_INVALID", "Version list must be parent-bound and strictly increasing");
        }
        previous = safe.versionNumber;
        return safe;
      });
      return Object.freeze(versions);
    },

    async appendVersion({ entity, parentId, snapshot, operationId, provenance = null, authUid } = {}) {
      assertEntity(entity);
      const parentEntity = VERSION_PARENT[entity];
      if (!parentEntity) throw fail("BREWMAP_VERSION_ENTITY_UNSUPPORTED", entity + " is not a version stream");
      requiredString(parentId, "parentId");
      requiredString(operationId, "operationId");
      const context = await ownerFor(authUid);
      const parent = await getWithContext(parentEntity, parentId, context);
      if (!parent) throw fail("BREWMAP_PARENT_NOT_FOUND", parentEntity + " is missing or inaccessible");
      assertPlainRecord(snapshot, entity + " snapshot");
      const safeSnapshot = cloneDomainValue(snapshot, entity + " snapshot");
      const safeProvenance = provenance === null ? null : cloneDomainValue(provenance, entity + " provenance");
      assertValidator(validators, entity, "appendVersion", safeSnapshot, context);
      const saved = await adapter.appendVersion({
        entity,
        parentEntity,
        parentId,
        operationId,
        snapshot: deepFreezeDomainValue(safeSnapshot),
        provenance: safeProvenance === null ? null : deepFreezeDomainValue(safeProvenance),
        ownerContext: context
      });
      const result = assertOwnerResult(saved, context, "appendVersion(" + entity + ")");
      if (result.parentId !== undefined && result.parentId !== parentId) {
        throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID", "Appended version refers to a different parent");
      }
      return result;
    },

    async createWithInitialVersion({
      parentEntity, parentRecord, versionSnapshot, operationId,
      provenance = null, authUid
    } = {}) {
      const versionEntity = VERSION_FOR_PARENT[parentEntity];
      if (!versionEntity) throw fail("BREWMAP_VERSION_PARENT_UNSUPPORTED", String(parentEntity));
      requiredString(operationId, "operationId");
      const context = await ownerFor(authUid);
      assertPlainRecord(parentRecord, parentEntity + " parent record");
      assertNoOwnerOverride(parentRecord, parentEntity + " parent record");
      assertPlainRecord(versionSnapshot, versionEntity + " snapshot");
      const safeParent = cloneDomainValue(parentRecord, parentEntity + " parent record");
      const safeSnapshot = cloneDomainValue(versionSnapshot, versionEntity + " snapshot");
      const safeProvenance = provenance === null ? null : cloneDomainValue(provenance, versionEntity + " provenance");
      assertValidator(validators, parentEntity, "create", safeParent, context);
      assertValidator(validators, versionEntity, "appendVersion", safeSnapshot, context);
      if (typeof adapter.createWithInitialVersion !== "function") {
        throw fail("BREWMAP_ATOMIC_CREATE_VERSION_UNAVAILABLE", "Atomic parent + first version adapter capability is required");
      }
      const saved = await adapter.createWithInitialVersion({
        parentEntity,
        versionEntity,
        operationId,
        parentRecord: deepFreezeDomainValue(safeParent),
        versionSnapshot: deepFreezeDomainValue(safeSnapshot),
        provenance: safeProvenance === null ? null : deepFreezeDomainValue(safeProvenance),
        ownerContext: context
      });
      if (!saved || typeof saved !== "object" || !saved.parent || !saved.version) {
        throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID", "Atomic create must return both parent and initial version");
      }
      const parent = assertOwnerResult(saved.parent, context, "createWithInitialVersion parent");
      const version = assertOwnerResult(saved.version, context, "createWithInitialVersion version");
      requiredString(parent.id, "created parent id");
      if (version.parentId !== undefined && version.parentId !== parent.id) {
        throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID", "Initial version does not refer to its new parent");
      }
      if (version.versionNumber !== undefined && version.versionNumber !== 1) {
        throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID", "Initial version must be version 1");
      }
      return deepFreezeDomainValue({ parent, version });
    },

    async linkCoffeeNoteToBrewSession({ coffeeNoteId, brewSessionId, operationId, authUid } = {}) {
      requiredString(coffeeNoteId, "coffeeNoteId");
      requiredString(brewSessionId, "brewSessionId");
      requiredString(operationId, "operationId");
      if (typeof adapter.linkCoffeeNoteToBrewSession !== "function" ||
          typeof assertCoffeeNoteSessionLink !== "function") {
        throw fail("BREWMAP_RELATIONSHIP_ADAPTER_UNAVAILABLE", "CoffeeNote/BrewSession link contract is not configured");
      }
      const context = await ownerFor(authUid);
      const note = await getWithContext("CoffeeNote", coffeeNoteId, context);
      const session = await getWithContext("BrewSession", brewSessionId, context);
      if (!note || !session) throw fail("BREWMAP_RELATIONSHIP_TARGET_NOT_FOUND");
      assertCoffeeNoteSessionLink({ coffeeNote: note, brewSession: session, ownerContext: context });
      const result = await adapter.linkCoffeeNoteToBrewSession({
        coffeeNoteId,
        brewSessionId,
        operationId,
        ownerContext: context
      });
      if (!result || result.ownerUserId !== context.ownerUserId) {
        throw fail("BREWMAP_OWNER_SCOPE_VIOLATION", "Relationship adapter returned an invalid owner scope");
      }
      return deepFreezeDomainValue(cloneDomainValue(result, "CoffeeNote/BrewSession link result"));
    },

    async unlinkCoffeeNoteFromBrewSession({ coffeeNoteId, brewSessionId, operationId, authUid } = {}) {
      requiredString(coffeeNoteId, "coffeeNoteId");
      requiredString(brewSessionId, "brewSessionId");
      requiredString(operationId, "operationId");
      if (typeof adapter.unlinkCoffeeNoteFromBrewSession !== "function" ||
          typeof assertCoffeeNoteSessionLink !== "function") {
        throw fail("BREWMAP_RELATIONSHIP_ADAPTER_UNAVAILABLE", "CoffeeNote/BrewSession link contract is not configured");
      }
      const context = await ownerFor(authUid);
      const note = await getWithContext("CoffeeNote", coffeeNoteId, context);
      const session = await getWithContext("BrewSession", brewSessionId, context);
      if (!note || !session) throw fail("BREWMAP_RELATIONSHIP_TARGET_NOT_FOUND");
      assertCoffeeNoteSessionLink({ coffeeNote: note, brewSession: session, ownerContext: context });
      const result = await adapter.unlinkCoffeeNoteFromBrewSession({
        coffeeNoteId,
        brewSessionId,
        operationId,
        ownerContext: context
      });
      if (!result || result.ownerUserId !== context.ownerUserId) {
        throw fail("BREWMAP_OWNER_SCOPE_VIOLATION", "Relationship adapter returned an invalid owner scope");
      }
      return deepFreezeDomainValue(cloneDomainValue(result, "CoffeeNote/BrewSession unlink result"));
    },

    async listCoffeeNoteBrewSessions({ coffeeNoteId, authUid } = {}) {
      requiredString(coffeeNoteId, "coffeeNoteId");
      if (typeof adapter.listCoffeeNoteBrewSessions !== "function") {
        throw fail("BREWMAP_RELATIONSHIP_ADAPTER_UNAVAILABLE");
      }
      const context = await ownerFor(authUid);
      const note = await getWithContext("CoffeeNote", coffeeNoteId, context);
      if (!note) throw fail("BREWMAP_RELATIONSHIP_TARGET_NOT_FOUND");
      const rows = await adapter.listCoffeeNoteBrewSessions({ coffeeNoteId, ownerContext: context });
      if (!Array.isArray(rows)) throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID");
      return Object.freeze(rows.map((row) => assertOwnerResult(row, context, "listCoffeeNoteBrewSessions")));
    },

    async listBrewSessionCoffeeNotes({ brewSessionId, authUid } = {}) {
      requiredString(brewSessionId, "brewSessionId");
      if (typeof adapter.listBrewSessionCoffeeNotes !== "function") {
        throw fail("BREWMAP_RELATIONSHIP_ADAPTER_UNAVAILABLE");
      }
      const context = await ownerFor(authUid);
      const session = await getWithContext("BrewSession", brewSessionId, context);
      if (!session) throw fail("BREWMAP_RELATIONSHIP_TARGET_NOT_FOUND");
      const rows = await adapter.listBrewSessionCoffeeNotes({ brewSessionId, ownerContext: context });
      if (!Array.isArray(rows)) throw fail("BREWMAP_REPOSITORY_CONTRACT_INVALID");
      return Object.freeze(rows.map((row) => assertOwnerResult(row, context, "listBrewSessionCoffeeNotes")));
    }
  });
}
