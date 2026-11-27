const AUDIT_FIELDS = new Set([
  "audit_event_id", "entity_type", "entity_id", "action", "actor_id",
  "occurred_at", "before_snapshot", "after_snapshot", "change_reason"
]);
const SECRET_KEY = /(password|credential|token|secret|private.?key|internal.?alias)/i;

function requireFunctions(value, names, label) {
  for (const name of names) {
    if (typeof value?.[name] !== "function") {
      throw new TypeError(`${label} requires ${name}()`);
    }
  }
}

function assertNoSecrets(value, path = "") {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) throw new Error(`AUDIT_SECRET_FIELD_REJECTED:${path}${key}`);
    assertNoSecrets(child, `${path}${key}.`);
  }
}

function requireMappedCrosswalk(value) {
  if (!value || typeof value.authUid !== "string" || !value.authUid ||
      typeof value.ownerUserId !== "string" || !value.ownerUserId) {
    throw new Error("CROSSWALK_MAPPER_CONTRACT_INVALID");
  }
  return Object.freeze({ authUid: value.authUid, ownerUserId: value.ownerUserId });
}

/**
 * Read-only Firestore identity readers. All locators and physical-to-logical
 * mappers are mandatory injections: no collection, document path or physical
 * field name is guessed in this module.
 */
export function createFirestoreIdentityReaders({ db, sdk, locators, mappers }) {
  if (!db) throw new TypeError("Firestore instance is required");
  requireFunctions(sdk, ["getDocs", "getDoc"], "Firestore SDK");
  requireFunctions(locators, [
    "crosswalkByAuthUidQuery",
    "crosswalkByOwnerUserIdQuery",
    "userAccountByOwnerUserIdDocument"
  ], "Firestore locators");
  requireFunctions(mappers, ["crosswalkFromDocument", "userAccountFromDocument"], "Firestore mappers");

  const crosswalkReader = Object.freeze({
    async listByAuthUid(authUid) {
      if (typeof authUid !== "string" || !authUid) throw new TypeError("Auth UID is required");
      const snapshot = await sdk.getDocs(locators.crosswalkByAuthUidQuery({ db, authUid }));
      return snapshot.docs.map((doc) => requireMappedCrosswalk(mappers.crosswalkFromDocument(doc)));
    },
    async listByOwnerUserId(ownerUserId) {
      if (typeof ownerUserId !== "string" || !ownerUserId) throw new TypeError("ownerUserId is required");
      const snapshot = await sdk.getDocs(locators.crosswalkByOwnerUserIdQuery({ db, ownerUserId }));
      return snapshot.docs.map((doc) => requireMappedCrosswalk(mappers.crosswalkFromDocument(doc)));
    }
  });

  const accountReader = Object.freeze({
    async getByOwnerUserId(ownerUserId) {
      if (typeof ownerUserId !== "string" || !ownerUserId) throw new TypeError("ownerUserId is required");
      const snapshot = await sdk.getDoc(locators.userAccountByOwnerUserIdDocument({ db, ownerUserId }));
      if (!snapshot.exists()) return null;
      const account = mappers.userAccountFromDocument(snapshot);
      if (!account || account.ownerUserId !== ownerUserId ||
          typeof account.lifecycleStatus !== "string" || !account.lifecycleStatus) {
        throw new Error("USER_ACCOUNT_MAPPER_CONTRACT_INVALID");
      }
      return Object.freeze({
        ownerUserId: account.ownerUserId,
        lifecycleStatus: account.lifecycleStatus
      });
    }
  });

  return Object.freeze({ crosswalkReader, accountReader });
}

/**
 * Appends only to the already-approved Schema v1.1.0 audit_events collection.
 * The collection locator and logical-to-physical mapping must be supplied by
 * an owner of the physical schema. The adapter does not invent actor/entity IDs.
 */
export function createFirestorePasswordAuditAdapter({ db, sdk, auditEventsCollection, mapPasswordChangedAudit }) {
  if (!db) throw new TypeError("Firestore instance is required");
  requireFunctions(sdk, ["addDoc"], "Firestore SDK");
  if (typeof auditEventsCollection !== "function") throw new TypeError("Existing audit_events collection locator is required");
  if (typeof mapPasswordChangedAudit !== "function") throw new TypeError("Approved audit field mapper is required");

  return Object.freeze({
    async appendPasswordChanged({ uid }) {
      if (typeof uid !== "string" || !uid) throw new TypeError("Authenticated UID is required");
      const record = mapPasswordChangedAudit({ uid, action: "PASSWORD_CHANGED" });
      if (!record || typeof record !== "object" || Array.isArray(record)) {
        throw new Error("AUDIT_MAPPER_CONTRACT_INVALID");
      }
      assertNoSecrets(record);
      for (const key of Object.keys(record)) {
        if (!AUDIT_FIELDS.has(key)) throw new Error(`AUDIT_FIELD_NOT_IN_APPROVED_SCHEMA:${key}`);
      }
      for (const key of ["audit_event_id", "entity_type", "entity_id", "action", "actor_id", "occurred_at"]) {
        if (record[key] === undefined || record[key] === null || record[key] === "") {
          throw new Error(`AUDIT_REQUIRED_FIELD_MISSING:${key}`);
        }
      }
      if (record.action !== "PASSWORD_CHANGED") throw new Error("AUDIT_ACTION_MISMATCH");
      if (Number.isNaN(Date.parse(record.occurred_at))) throw new Error("AUDIT_OCCURRED_AT_INVALID");
      return sdk.addDoc(auditEventsCollection({ db }), Object.freeze({ ...record }));
    }
  });
}

/**
 * Generic Firestore CRUD adapter for the existing owner-scoped repository.
 * Every physical locator, owner field name and serializer is explicit input.
 */
export function createFirestoreOwnerRepositoryAdapter({ db, sdk, locators, ownerField, serialize, deserialize }) {
  if (!db) throw new TypeError("Firestore instance is required");
  requireFunctions(sdk, ["addDoc", "getDoc", "getDocs", "query", "where", "runTransaction"], "Firestore SDK");
  requireFunctions(locators, ["collection", "document"], "Firestore locators");
  if (typeof ownerField !== "string" || !ownerField) throw new TypeError("Approved physical owner field is required");
  if (typeof serialize !== "function" || typeof deserialize !== "function") {
    throw new TypeError("Physical record serializers are required");
  }

  return Object.freeze({
    async create(record) {
      if (!record || typeof record.ownerUserId !== "string" || !record.ownerUserId) {
        throw new Error("OWNER_SCOPE_REQUIRED_FOR_CREATE");
      }
      const physicalRecord = serialize(record);
      if (!physicalRecord || typeof physicalRecord !== "object" || Array.isArray(physicalRecord) ||
          physicalRecord[ownerField] !== record.ownerUserId) {
        throw new Error("OWNER_FIELD_SERIALIZATION_MISMATCH");
      }
      const ref = await sdk.addDoc(locators.collection({ db }), physicalRecord);
      const snapshot = await sdk.getDoc(ref);
      const created = deserialize(snapshot);
      if (created?.ownerUserId !== record.ownerUserId) throw new Error("OWNER_SCOPE_VIOLATION");
      return created;
    },
    async getById(id) {
      const snapshot = await sdk.getDoc(locators.document({ db, id }));
      return snapshot.exists() ? deserialize(snapshot) : null;
    },
    async listByOwnerUserId(ownerUserId) {
      const q = sdk.query(locators.collection({ db }), sdk.where(ownerField, "==", ownerUserId));
      const snapshot = await sdk.getDocs(q);
      return snapshot.docs.map(deserialize);
    },
    async updateById(id, patch, { ownerUserId, assertMutable } = {}) {
      if (typeof ownerUserId !== "string" || !ownerUserId) {
        throw new Error("OWNER_SCOPE_REQUIRED_FOR_UPDATE");
      }
      const ref = locators.document({ db, id });
      const physicalPatch = serialize(patch, { partial: true });
      if (!physicalPatch || typeof physicalPatch !== "object" || Array.isArray(physicalPatch) ||
          Object.prototype.hasOwnProperty.call(physicalPatch, ownerField)) {
        throw new Error("OWNER_FIELD_PATCH_REJECTED");
      }
      const outcome = await sdk.runTransaction(db, async (transaction) => {
        const current = await transaction.get(ref);
        if (!current.exists() || current.data()?.[ownerField] !== ownerUserId) return "NOT_OWNED";
        if (typeof assertMutable === "function") assertMutable(deserialize(current));
        transaction.update(ref, physicalPatch);
        return "UPDATED";
      });
      if (outcome !== "UPDATED") return null;
      const snapshot = await sdk.getDoc(ref);
      if (!snapshot.exists()) return null;
      const updated = deserialize(snapshot);
      if (updated?.ownerUserId !== ownerUserId) throw new Error("OWNER_SCOPE_VIOLATION");
      return updated;
    },
    async deleteById(id, { ownerUserId, assertDeletable } = {}) {
      if (typeof ownerUserId !== "string" || !ownerUserId) {
        throw new Error("OWNER_SCOPE_REQUIRED_FOR_DELETE");
      }
      const ref = locators.document({ db, id });
      return sdk.runTransaction(db, async (transaction) => {
        const current = await transaction.get(ref);
        if (!current.exists() || current.data()?.[ownerField] !== ownerUserId) return false;
        if (typeof assertDeletable === "function") assertDeletable(deserialize(current));
        transaction.delete(ref);
        return true;
      });
    }
  });
}
