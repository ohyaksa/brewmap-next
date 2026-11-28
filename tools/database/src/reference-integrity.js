import { DATA_ERROR_CODES as C, fail } from "./errors.js";

function requireRecord(record, label) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    fail(C.RELATIONSHIP_INVALID, `${label}_REQUIRED`);
  }
}

function requireId(value, label) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    fail(C.RELATIONSHIP_INVALID, `${label}_ID_REQUIRED`);
  }
  return value;
}

function requireSameOwner(namedRecords) {
  const entries = Object.entries(namedRecords);
  for (const [name, record] of entries) requireRecord(record, name.toUpperCase());
  const owners = entries.map(([, record]) => record.ownerUserId);
  if (owners.some((owner) => typeof owner !== "string" || !owner.trim() || owner !== owner.trim()) ||
      owners.some((owner) => owner !== owners[0])) {
    fail(C.RELATIONSHIP_INVALID, "RELATED_RECORD_OWNER_MISMATCH");
  }
}

/** Checks canonical logical DTOs; adapters map these to the real schema. */
export function assertBeanLotRelationship({ beanMaster, coffeeLot } = {}) {
  requireSameOwner({ beanMaster, coffeeLot });
  requireId(beanMaster.id, "BEAN_MASTER");
  requireId(coffeeLot.id, "COFFEE_LOT");
  requireId(coffeeLot.beanId, "COFFEE_LOT_BEAN");
  if (coffeeLot.beanId !== beanMaster.id) {
    fail(C.RELATIONSHIP_INVALID, "COFFEE_LOT_BEAN_MISMATCH");
  }
  return true;
}

/** Call only when a PurchaseRecord is explicitly linked to this CoffeeLot. */
export function assertPurchaseLotRelationship({ purchaseRecord, coffeeLot } = {}) {
  requireSameOwner({ purchaseRecord, coffeeLot });
  requireId(purchaseRecord.id, "PURCHASE_RECORD");
  requireId(purchaseRecord.beanId, "PURCHASE_RECORD_BEAN");
  requireId(purchaseRecord.coffeeLotId, "PURCHASE_RECORD_COFFEE_LOT");
  requireId(coffeeLot.id, "COFFEE_LOT");
  requireId(coffeeLot.beanId, "COFFEE_LOT_BEAN");
  if (purchaseRecord.coffeeLotId !== coffeeLot.id || purchaseRecord.beanId !== coffeeLot.beanId) {
    fail(C.RELATIONSHIP_INVALID, "PURCHASE_LOT_BEAN_MISMATCH");
  }
  return true;
}

/**
 * Verify only references explicitly supplied by the caller. This does not
 * impose a LOT cardinality or require an optional reference to exist.
 */
export function assertBrewSessionReferences({
  brewSession,
  beanMaster,
  coffeeLot = null,
  purchaseRecord = null,
  recipeVersion = null
} = {}) {
  requireRecord(brewSession, "BREW_SESSION");
  requireRecord(beanMaster, "BEAN_MASTER");
  const linked = { brewSession, beanMaster };
  if (coffeeLot) linked.coffeeLot = coffeeLot;
  if (purchaseRecord) linked.purchaseRecord = purchaseRecord;
  if (recipeVersion) linked.recipeVersion = recipeVersion;
  requireSameOwner(linked);

  requireId(brewSession.id, "BREW_SESSION");
  requireId(beanMaster.id, "BEAN_MASTER");
  requireId(brewSession.beanId, "BREW_SESSION_BEAN");
  if (brewSession.beanId !== beanMaster.id) {
    fail(C.RELATIONSHIP_INVALID, "BREW_SESSION_BEAN_MISMATCH");
  }
  if (coffeeLot) {
    requireId(coffeeLot.id, "COFFEE_LOT");
    requireId(coffeeLot.beanId, "COFFEE_LOT_BEAN");
    requireId(brewSession.coffeeLotId, "BREW_SESSION_COFFEE_LOT");
    if (brewSession.coffeeLotId !== coffeeLot.id || coffeeLot.beanId !== beanMaster.id) {
      fail(C.RELATIONSHIP_INVALID, "BREW_SESSION_LOT_MISMATCH");
    }
  }
  if (purchaseRecord) {
    requireId(purchaseRecord.id, "PURCHASE_RECORD");
    requireId(purchaseRecord.beanId, "PURCHASE_RECORD_BEAN");
    requireId(brewSession.purchaseRecordId, "BREW_SESSION_PURCHASE_RECORD");
    if (brewSession.purchaseRecordId !== purchaseRecord.id || purchaseRecord.beanId !== beanMaster.id) {
      fail(C.RELATIONSHIP_INVALID, "BREW_SESSION_PURCHASE_MISMATCH");
    }
    if (coffeeLot && purchaseRecord.coffeeLotId && purchaseRecord.coffeeLotId !== coffeeLot.id) {
      fail(C.RELATIONSHIP_INVALID, "PURCHASE_SESSION_LOT_MISMATCH");
    }
  }
  if (recipeVersion) {
    requireId(recipeVersion.id, "RECIPE_VERSION");
    requireId(brewSession.recipeVersionId, "BREW_SESSION_RECIPE_VERSION");
    if (brewSession.recipeVersionId !== recipeVersion.id) {
      fail(C.RELATIONSHIP_INVALID, "BREW_SESSION_RECIPE_VERSION_MISMATCH");
    }
  }
  return true;
}

export function assertSameOwner(namedRecords) {
  requireSameOwner(namedRecords);
  return true;
}
