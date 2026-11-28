import test from "node:test";
import assert from "node:assert/strict";
import {
  assertBeanLotRelationship,
  assertPurchaseLotRelationship,
  assertBrewSessionReferences,
  DATA_ERROR_CODES
} from "../src/index.js";

const bean = { id: "bean-1", ownerUserId: "owner-1" };
const lot = { id: "lot-1", ownerUserId: "owner-1", beanId: "bean-1" };
const purchase = { id: "purchase-1", ownerUserId: "owner-1", beanId: "bean-1", coffeeLotId: "lot-1" };
const version = { id: "recipe-version-1", ownerUserId: "owner-1" };

test("accepts matching BeanMaster and CoffeeLot", () => {
  assert.equal(assertBeanLotRelationship({ beanMaster: bean, coffeeLot: lot }), true);
});

test("rejects CoffeeLot with a different BeanMaster", () => {
  assert.throws(
    () => assertBeanLotRelationship({ beanMaster: bean, coffeeLot: { ...lot, beanId: "bean-2" } }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );
});

test("accepts explicitly linked PurchaseRecord and CoffeeLot", () => {
  assert.equal(assertPurchaseLotRelationship({ purchaseRecord: purchase, coffeeLot: lot }), true);
});

test("rejects mismatched owners and BrewSession references", () => {
  assert.throws(
    () => assertPurchaseLotRelationship({ purchaseRecord: purchase, coffeeLot: { ...lot, ownerUserId: "owner-2" } }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );
  const session = {
    id: "session-1",
    ownerUserId: "owner-1",
    beanId: "bean-1",
    coffeeLotId: "lot-1",
    purchaseRecordId: "purchase-1",
    recipeVersionId: "recipe-version-1"
  };
  assert.equal(
    assertBrewSessionReferences({
      brewSession: session,
      beanMaster: bean,
      coffeeLot: lot,
      purchaseRecord: purchase,
      recipeVersion: version
    }),
    true
  );
  assert.throws(
    () => assertBrewSessionReferences({
      brewSession: { ...session, purchaseRecordId: "other" },
      beanMaster: bean,
      coffeeLot: lot,
      purchaseRecord: purchase,
      recipeVersion: version
    }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );
});


test("rejects missing linked record IDs even when both sides are undefined", () => {
  assert.throws(
    () => assertBeanLotRelationship({
      beanMaster: { ownerUserId: "owner-1" },
      coffeeLot: { ownerUserId: "owner-1", beanId: undefined }
    }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );

  assert.throws(
    () => assertPurchaseLotRelationship({
      purchaseRecord: { id: "purchase-1", ownerUserId: "owner-1", beanId: undefined, coffeeLotId: undefined },
      coffeeLot: { id: "lot-1", ownerUserId: "owner-1", beanId: undefined }
    }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );

  const incompleteSession = {
    id: "session-1",
    ownerUserId: "owner-1",
    beanId: undefined,
    recipeVersionId: undefined
  };
  assert.throws(
    () => assertBrewSessionReferences({
      brewSession: incompleteSession,
      beanMaster: { ownerUserId: "owner-1" },
      recipeVersion: { ownerUserId: "owner-1" }
    }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );
});

test("rejects blank and non-string reference identifiers", () => {
  for (const id of ["", "   ", 42, null]) {
    assert.throws(
      () => assertBeanLotRelationship({
        beanMaster: { id, ownerUserId: "owner-1" },
        coffeeLot: { id: "lot-1", beanId: id, ownerUserId: "owner-1" }
      }),
      { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
    );
  }
});


test("rejects whitespace-padded logical identifiers and owner keys", () => {
  assert.throws(
    () => assertBeanLotRelationship({
      beanMaster: { id: " bean-1 ", ownerUserId: "owner-1" },
      coffeeLot: { id: "lot-1", beanId: " bean-1 ", ownerUserId: "owner-1" }
    }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );
  assert.throws(
    () => assertBeanLotRelationship({
      beanMaster: { id: "bean-1", ownerUserId: " owner-1 " },
      coffeeLot: { id: "lot-1", beanId: "bean-1", ownerUserId: " owner-1 " }
    }),
    { code: DATA_ERROR_CODES.RELATIONSHIP_INVALID }
  );
});
