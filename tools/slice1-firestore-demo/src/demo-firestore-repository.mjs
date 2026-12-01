/**
 * Slice 1 Firestore demo adapter.
 * All paths are DEMO-ONLY fixtures and must not be reused as production locators.
 * Production mapping remains injected/blocked pending approved physical contracts.
 */
import { doc, getDoc, runTransaction, collection, getDocs, query, where } from "firebase/firestore";

const entities = Object.freeze({
  BeanMaster: "beanMasters",
  CoffeeLot: "coffeeLots",
  PurchaseRecord: "purchaseRecords",
  Recipe: "recipes",
  RecipeVersion: "recipeVersions"
});

function required(value, name) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw new TypeError(name + " must be a non-empty canonical string");
  }
  return value;
}
function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
}
function ref(db, uid, entity, id) {
  const bucket = entities[entity];
  if (!bucket) throw new TypeError("Unsupported Slice 1 entity: " + entity);
  return doc(db, "demoUsers", uid, bucket, id);
}
function assertOwner(uid, record) {
  if (!record || record.ownerUserId !== uid) throw new Error("DEMO_OWNER_SCOPE_MISMATCH");
}
async function createOnce(tx, reference, payload) {
  const current = await tx.get(reference);
  if (current.exists()) {
    if (canonical(current.data()) !== canonical(payload)) throw new Error("DEMO_IDEMPOTENCY_CONFLICT");
    return { record: current.data(), replay: true };
  }
  tx.set(reference, payload);
  return { record: payload, replay: false };
}
function owned(uid, id, fields) {
  return Object.freeze({ ...fields, id, ownerUserId: uid });
}

export function createSlice1DemoRepository({ db, authUid }) {
  if (!db) throw new TypeError("Firestore instance is required");
  const uid = required(authUid, "authUid");

  return Object.freeze({
    async get(entity, id) {
      const snapshot = await getDoc(ref(db, uid, entity, required(id, "id")));
      if (!snapshot.exists()) return null;
      const data = snapshot.data();
      assertOwner(uid, data);
      return Object.freeze(data);
    },
    async list(entity) {
      const bucket = entities[entity];
      if (!bucket) throw new TypeError("Unsupported Slice 1 entity: " + entity);
      const q = query(collection(db, "demoUsers", uid, bucket), where("ownerUserId", "==", uid));
      const snapshot = await getDocs(q);
      return Object.freeze(snapshot.docs.map(item => {
        const data = item.data();
        assertOwner(uid, data);
        return Object.freeze(data);
      }));
    },
    async createBeanMaster({ id, canonicalName, origin = {}, variety = [], process = [], verificationStatus = "user_entered", sourceEvidenceRefs = [], createdAt }) {
      const record = owned(uid, required(id, "id"), {
        canonicalName: required(canonicalName, "canonicalName"), origin, variety, process,
        verificationStatus, sourceEvidenceRefs, createdAt: required(createdAt, "createdAt")
      });
      return runTransaction(db, tx => createOnce(tx, ref(db, uid, "BeanMaster", id), record));
    },
    async createCoffeeLot({ id, beanId, lotCode = null, lotStatus = "active", createdAt }) {
      const record = owned(uid, required(id, "id"), {
        beanId: required(beanId, "beanId"), lotCode, lotStatus, createdAt: required(createdAt, "createdAt")
      });
      return runTransaction(db, async tx => {
        const bean = await tx.get(ref(db, uid, "BeanMaster", beanId));
        if (!bean.exists() || bean.data().ownerUserId !== uid) throw new Error("DEMO_BEAN_REFERENCE_INVALID");
        return createOnce(tx, ref(db, uid, "CoffeeLot", id), record);
      });
    },
    async createPurchaseRecord({ id, beanId, coffeeLotId = null, vendorId, purchaseDate, purchasedWeightG, purchasePrice, currency = "KRW", purchaseStatus = "purchased", createdAt }) {
      const record = owned(uid, required(id, "id"), {
        beanId: required(beanId, "beanId"), coffeeLotId,
        vendorId: required(vendorId, "vendorId"), purchaseDate: required(purchaseDate, "purchaseDate"),
        purchasedWeightG, purchasePrice, currency, purchaseStatus, createdAt: required(createdAt, "createdAt")
      });
      return runTransaction(db, async tx => {
        const bean = await tx.get(ref(db, uid, "BeanMaster", beanId));
        if (!bean.exists() || bean.data().ownerUserId !== uid) throw new Error("DEMO_BEAN_REFERENCE_INVALID");
        if (coffeeLotId) {
          const lot = await tx.get(ref(db, uid, "CoffeeLot", coffeeLotId));
          if (!lot.exists() || lot.data().ownerUserId !== uid || lot.data().beanId !== beanId) {
            throw new Error("DEMO_COFFEE_LOT_REFERENCE_INVALID");
          }
        }
        return createOnce(tx, ref(db, uid, "PurchaseRecord", id), record);
      });
    },
    async createRecipeWithFirstVersion({ recipeId, versionId, name, parameters, pourEvents = [], dataProvenance = {}, testingStatus = "not_tested", publishedAt }) {
      const recipe = owned(uid, required(recipeId, "recipeId"), { name: required(name, "name"), createdAt: required(publishedAt, "publishedAt"), nextVersionNumber: 2 });
      const version = owned(uid, required(versionId, "versionId"), {
        recipeId, version: "1", isImmutable: true, parameters, pourEvents,
        dataProvenance, testingStatus, publishedAt: required(publishedAt, "publishedAt")
      });
      return runTransaction(db, async tx => {
        const parentRef = ref(db, uid, "Recipe", recipeId);
        const versionRef = ref(db, uid, "RecipeVersion", versionId);
        const parent = await tx.get(parentRef);
        const child = await tx.get(versionRef);
        if (parent.exists() || child.exists()) {
          if (parent.exists() && child.exists() &&
              canonical(parent.data()) === canonical(recipe) &&
              canonical(child.data()) === canonical(version)) {
            return { recipe: parent.data(), version: child.data(), replay: true };
          }
          throw new Error("DEMO_RECIPE_CREATE_CONFLICT");
        }
        tx.set(parentRef, recipe);
        tx.set(versionRef, version);
        return { recipe, version, replay: false };
      });
    },
    async appendRecipeVersion({ recipeId, versionId, parameters, pourEvents = [], dataProvenance = {}, testingStatus = "not_tested", publishedAt }) {
      const parentRef = ref(db, uid, "Recipe", required(recipeId, "recipeId"));
      const versionRef = ref(db, uid, "RecipeVersion", required(versionId, "versionId"));
      return runTransaction(db, async tx => {
        const parent = await tx.get(parentRef);
        if (!parent.exists() || parent.data().ownerUserId !== uid) throw new Error("DEMO_RECIPE_PARENT_NOT_FOUND");
        const existingVersion = await tx.get(versionRef);
        const publishedAtValue = required(publishedAt, "publishedAt");
        if (existingVersion.exists()) {
          const existing = existingVersion.data();
          const sameRequest = existing.ownerUserId === uid && existing.recipeId === recipeId &&
            canonical(existing.parameters) === canonical(parameters) &&
            canonical(existing.pourEvents) === canonical(pourEvents) &&
            canonical(existing.dataProvenance) === canonical(dataProvenance) &&
            existing.testingStatus === testingStatus && existing.publishedAt === publishedAtValue &&
            existing.isImmutable === true;
          if (!sameRequest) throw new Error("DEMO_IDEMPOTENCY_CONFLICT");
          return { record: existing, replay: true };
        }
        const next = Number(parent.data().nextVersionNumber);
        if (!Number.isSafeInteger(next) || next < 2) throw new Error("DEMO_RECIPE_VERSION_COUNTER_INVALID");
        const version = owned(uid, versionId, {
          recipeId, version: String(next), isImmutable: true, parameters, pourEvents,
          dataProvenance, testingStatus, publishedAt: publishedAtValue
        });
        tx.set(versionRef, version);
        tx.update(parentRef, { nextVersionNumber: next + 1 });
        return { record: version, replay: false };
      });
    }
  });
}
