/**
 * Implements the PR #19 domain adapter contract using the PR #72 DEMO fixture.
 * Every physical path below is emulator-only; never use this adapter in Production.
 */
import {
  collection, doc, getDoc, getDocs, query, where, runTransaction
} from "firebase/firestore";

const COLLECTIONS = Object.freeze({
  BeanMaster: "beanMasters",
  CoffeeLot: "coffeeLots",
  PurchaseRecord: "purchaseRecords",
  Recipe: "recipes",
  RecipeVersion: "recipeVersions"
});

function required(value, label) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    const error = new Error("DEMO_INPUT_INVALID:" + label);
    error.code = "DEMO_INPUT_INVALID";
    throw error;
  }
  return value;
}
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}
function entityCollection(db, authUid, entity) {
  const name = COLLECTIONS[entity];
  if (!name) throw new Error("DEMO_ENTITY_UNSUPPORTED:" + entity);
  return collection(db, "demoUsers", authUid, name);
}
function entityDocument(db, authUid, entity, id) {
  return doc(entityCollection(db, authUid, entity), required(id, "id"));
}
function assertOwner(record, ownerUserId) {
  if (!record || record.ownerUserId !== ownerUserId) throw new Error("DEMO_OWNER_SCOPE_MISMATCH");
}
function assertSamePayload(existing, proposed) {
  if (canonical(existing) !== canonical(proposed)) throw new Error("DEMO_IDEMPOTENCY_CONFLICT");
}
function owned(ownerUserId, record) {
  return Object.freeze({ ...record, ownerUserId });
}
function operationSuffix(operationId) {
  return required(operationId, "operationId").replace(/[^a-zA-Z0-9_-]/g, "_");
}
function plain(snapshot) {
  return snapshot.exists() ? Object.freeze({ ...snapshot.data() }) : null;
}

export function createSlice1DomainFirestoreAdapter({ db, authUid } = {}) {
  if (!db) throw new TypeError("Firestore instance is required");
  const uid = required(authUid, "authUid");

  async function readReferenceInTransaction(transaction, reference, ownerUserId) {
    const targetRef = entityDocument(db, uid, reference.entity, reference.id);
    const targetSnapshot = await transaction.get(targetRef);
    const target = plain(targetSnapshot);
    if (!target) throw new Error("DEMO_REFERENCE_NOT_FOUND:" + reference.entity);
    assertOwner(target, ownerUserId);
    return target;
  }

  return Object.freeze({
    async get({ entity, id, ownerContext }) {
      required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const snapshot = await getDoc(entityDocument(db, uid, entity, id));
      const record = plain(snapshot);
      if (!record) return null;
      assertOwner(record, ownerContext.ownerUserId);
      return record;
    },

    async list({ entity, criteria = {}, ownerContext }) {
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const result = await getDocs(query(
        entityCollection(db, uid, entity),
        where("ownerUserId", "==", ownerUserId)
      ));
      return Object.freeze(result.docs
        .map((snapshot) => plain(snapshot))
        .filter((record) => Object.entries(criteria).every(([key, value]) => record[key] === value)));
    },

    async create({ entity, operationId, record, ownerContext }) {
      required(operationId, "operationId");
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const id = required(record?.id, "record.id");
      const ref = entityDocument(db, uid, entity, id);
      const payload = owned(ownerUserId, record);
      return runTransaction(db, async (transaction) => {
        const existing = await transaction.get(ref);
        if (existing.exists()) {
          const current = plain(existing);
          assertOwner(current, ownerUserId);
          assertSamePayload(current, payload);
          return current;
        }
        transaction.set(ref, payload);
        return payload;
      });
    },

    async createRelated({ entity, operationId, record, references, ownerContext }) {
      required(operationId, "operationId");
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const id = required(record?.id, "record.id");
      if (!Array.isArray(references) || references.length === 0) throw new Error("DEMO_REFERENCES_REQUIRED");
      const ref = entityDocument(db, uid, entity, id);
      const payload = owned(ownerUserId, record);
      return runTransaction(db, async (transaction) => {
        const resolved = [];
        for (const reference of references) {
          resolved.push({ reference, record: await readReferenceInTransaction(transaction, reference, ownerUserId) });
        }
        const bean = resolved.find((row) => row.reference.entity === "BeanMaster")?.record;
        if (!bean || bean.id !== payload.beanId) throw new Error("DEMO_BEAN_REFERENCE_INVALID");
        if (entity === "CoffeeLot" && payload.beanId !== bean.id) {
          throw new Error("DEMO_COFFEE_LOT_BEAN_MISMATCH");
        }
        if (entity === "PurchaseRecord" && payload.coffeeLotId) {
          const lot = resolved.find((row) => row.reference.entity === "CoffeeLot")?.record;
          if (!lot || lot.id !== payload.coffeeLotId || lot.beanId !== payload.beanId) {
            throw new Error("DEMO_COFFEE_LOT_REFERENCE_INVALID");
          }
        }
        const existing = await transaction.get(ref);
        if (existing.exists()) {
          const current = plain(existing);
          assertOwner(current, ownerUserId);
          assertSamePayload(current, payload);
          return current;
        }
        transaction.set(ref, payload);
        return payload;
      });
    },

    async update({ entity, id, patch, ownerContext }) {
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const ref = entityDocument(db, uid, entity, id);
      return runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) return null;
        const current = plain(snapshot);
        assertOwner(current, ownerUserId);
        const updated = { ...current, ...patch, id: current.id, ownerUserId };
        transaction.update(ref, patch);
        return updated;
      });
    },

    async getVersion({ entity, parentId, id, ownerContext }) {
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const snapshot = await getDoc(entityDocument(db, uid, entity, id));
      const record = plain(snapshot);
      if (!record) return null;
      assertOwner(record, ownerUserId);
      return record.parentId === parentId ? record : null;
    },

    async listVersions({ entity, parentId, criteria = {}, ownerContext }) {
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const result = await getDocs(query(
        entityCollection(db, uid, entity),
        where("ownerUserId", "==", ownerUserId)
      ));
      return Object.freeze(result.docs
        .map((snapshot) => plain(snapshot))
        .filter((record) => record.parentId === parentId &&
          Object.entries(criteria).every(([key, value]) => record[key] === value))
        .sort((a, b) => a.versionNumber - b.versionNumber));
    },

    async createWithInitialVersion({
      parentEntity, versionEntity, operationId, parentRecord,
      versionSnapshot, provenance, ownerContext
    }) {
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const parentId = required(parentRecord?.id, "parentRecord.id");
      const versionId = parentId + "--v1";
      const parentRef = entityDocument(db, uid, parentEntity, parentId);
      const versionRef = entityDocument(db, uid, versionEntity, versionId);
      const parent = owned(ownerUserId, { ...parentRecord, nextVersionNumber: 2 });
      const version = owned(ownerUserId, {
        ...versionSnapshot,
        id: versionId,
        parentId,
        versionNumber: 1,
        isImmutable: true,
        provenance
      });
      required(operationId, "operationId");
      return runTransaction(db, async (transaction) => {
        const parentSnapshot = await transaction.get(parentRef);
        const versionSnapshotNow = await transaction.get(versionRef);
        if (parentSnapshot.exists() || versionSnapshotNow.exists()) {
          if (!parentSnapshot.exists() || !versionSnapshotNow.exists()) throw new Error("DEMO_RECIPE_CREATE_CONFLICT");
          const currentParent = plain(parentSnapshot);
          const currentVersion = plain(versionSnapshotNow);
          assertOwner(currentParent, ownerUserId);
          assertOwner(currentVersion, ownerUserId);
          assertSamePayload(currentParent, parent);
          assertSamePayload(currentVersion, version);
          return { parent: currentParent, version: currentVersion };
        }
        transaction.set(parentRef, parent);
        transaction.set(versionRef, version);
        return { parent, version };
      });
    },

    async appendVersion({
      entity, parentEntity, parentId, operationId, snapshot,
      provenance, ownerContext
    }) {
      const ownerUserId = required(ownerContext?.ownerUserId, "ownerContext.ownerUserId");
      const suffix = operationSuffix(operationId);
      const versionId = parentId + "--" + suffix;
      const parentRef = entityDocument(db, uid, parentEntity, parentId);
      const versionRef = entityDocument(db, uid, entity, versionId);
      return runTransaction(db, async (transaction) => {
        const parentSnapshot = await transaction.get(parentRef);
        if (!parentSnapshot.exists()) throw new Error("DEMO_VERSION_PARENT_NOT_FOUND");
        const parent = plain(parentSnapshot);
        assertOwner(parent, ownerUserId);
        const existingVersion = await transaction.get(versionRef);
        if (existingVersion.exists()) {
          const current = plain(existingVersion);
          assertOwner(current, ownerUserId);
          const currentVersionNumber = Number(current.versionNumber);
          const nextVersionNumber = Number(parent.nextVersionNumber);
          if (current.parentId !== parentId ||
              !Number.isSafeInteger(currentVersionNumber) || currentVersionNumber < 2 ||
              !Number.isSafeInteger(nextVersionNumber) || nextVersionNumber <= currentVersionNumber) {
            throw new Error("DEMO_VERSION_REPLAY_STATE_INVALID");
          }
          // The operation ID fixes the version document ID. On a retry, compare
          // the caller's immutable snapshot using the number already assigned
          // to that document; the parent's counter has already advanced.
          const replayPayload = owned(ownerUserId, {
            ...snapshot,
            id: versionId,
            parentId,
            versionNumber: currentVersionNumber,
            isImmutable: true,
            provenance
          });
          assertSamePayload(current, replayPayload);
          return current;
        }
        const nextVersionNumber = Number(parent.nextVersionNumber);
        if (!Number.isSafeInteger(nextVersionNumber) || nextVersionNumber < 2) {
          throw new Error("DEMO_VERSION_COUNTER_INVALID");
        }
        const proposed = owned(ownerUserId, {
          ...snapshot,
          id: versionId,
          parentId,
          versionNumber: nextVersionNumber,
          isImmutable: true,
          provenance
        });
        transaction.set(versionRef, proposed);
        transaction.update(parentRef, { nextVersionNumber: nextVersionNumber + 1 });
        return proposed;
      });
    }
  });
}
