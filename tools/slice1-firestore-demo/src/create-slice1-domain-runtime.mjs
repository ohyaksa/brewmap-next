/**
 * Joins the exact PR #3 owner resolver and PR #19 domain repository port
 * to a DEMO-only Firestore adapter. This module is safe only with Emulator DB.
 */
import { getDoc, getDocs } from "firebase/firestore";
import { resolveOwnerContext } from "../../database/src/owner-context.js";
import { createFirestoreIdentityReaders } from "../../database/src/firestore-adapters.js";
import { assertBeanLotRelationship, assertPurchaseLotRelationship, assertSameOwner } from "../../database/src/reference-integrity.js";
import { createBrewMapRepositoryPorts } from "../../brewmap-domain/repository-ports.mjs";
import { createDemoIdentityLocators, demoIdentityMappers } from "./demo-identity-locators.mjs";
import { createSlice1DomainFirestoreAdapter } from "./domain-firestore-adapter.mjs";

function validId(record) {
  return record && typeof record.id === "string" && record.id.trim() !== "" && record.id === record.id.trim();
}
function validateRecord({ record }) {
  return validId(record) ? { valid: true } : { valid: false, errors: ["id_required"] };
}
const validators = Object.freeze({
  BeanMaster: validateRecord,
  CoffeeLot: validateRecord,
  PurchaseRecord: validateRecord,
  Recipe: validateRecord,
  RecipeVersion: ({ record }) =>
    record && typeof record === "object" && !Array.isArray(record) ? { valid: true } : { valid: false }
});

function assertReferences({ entity, record, references, ownerContext }) {
  const bean = references.find((item) => item.entity === "BeanMaster")?.record;
  if (!bean) throw new Error("DEMO_BEAN_REFERENCE_REQUIRED");
  if (entity === "CoffeeLot") {
    assertBeanLotRelationship({
      beanMaster: bean,
      coffeeLot: { ...record, ownerUserId: ownerContext.ownerUserId }
    });
    return;
  }
  if (entity === "PurchaseRecord") {
    const lot = references.find((item) => item.entity === "CoffeeLot")?.record;
    if (record.coffeeLotId) {
      if (!lot) throw new Error("DEMO_PURCHASE_LOT_REFERENCE_REQUIRED");
      assertPurchaseLotRelationship({
        purchaseRecord: { ...record, ownerUserId: ownerContext.ownerUserId },
        coffeeLot: lot
      });
    } else {
      assertSameOwner({
        purchaseRecord: { ...record, ownerUserId: ownerContext.ownerUserId },
        beanMaster: bean
      });
      if (record.beanId !== bean.id) throw new Error("DEMO_PURCHASE_BEAN_MISMATCH");
    }
  }
}

export function createSlice1DomainRuntime({ db } = {}) {
  if (!db) throw new TypeError("Firestore Emulator instance is required");
  const readers = createFirestoreIdentityReaders({
    db,
    sdk: { getDoc, getDocs },
    locators: createDemoIdentityLocators(),
    mappers: demoIdentityMappers
  });
  const resolve = (authUid) => resolveOwnerContext({
    authUid,
    crosswalkReader: readers.crosswalkReader,
    accountReader: readers.accountReader
  });
  const adapterFactory = (authUid) => createSlice1DomainFirestoreAdapter({ db, authUid });
  const repositories = new Map();

  function forAuthUid(authUid) {
    if (typeof authUid !== "string" || !authUid.trim()) {
      const error = new Error("BREWMAP_AUTHENTICATION_REQUIRED");
      error.code = "BREWMAP_AUTHENTICATION_REQUIRED";
      throw error;
    }
    if (!repositories.has(authUid)) {
      repositories.set(authUid, createBrewMapRepositoryPorts({
        resolveOwnerContext: resolve,
        adapter: adapterFactory(authUid),
        validators,
        assertEntityReferences: assertReferences
      }));
    }
    const ports = repositories.get(authUid);
    return Object.freeze({
      async listBeans() {
        return ports.list({ entity: "BeanMaster", authUid });
      },
      async createBean(record) {
        return ports.create({
          entity: "BeanMaster", record, operationId: record.id, authUid
        });
      },
      async listLots(beanId) {
        const rows = await ports.list({ entity: "CoffeeLot", criteria: { beanId }, authUid });
        return rows;
      },
      async createLot(record) {
        return ports.createRelated({
          entity: "CoffeeLot", record, references: [
            { entity: "BeanMaster", id: record.beanId, role: "bean-master" }
          ], operationId: record.id, authUid
        });
      },
      async listPurchases(beanId) {
        const rows = await ports.list({ entity: "PurchaseRecord", criteria: { beanId }, authUid });
        return rows;
      },
      async listAllPurchases() {
        return ports.list({ entity: "PurchaseRecord", authUid });
      },
      async createPurchase(record) {
        const references = [{ entity: "BeanMaster", id: record.beanId, role: "bean-master" }];
        if (record.coffeeLotId) references.push({
          entity: "CoffeeLot", id: record.coffeeLotId, role: "coffee-lot"
        });
        return ports.createRelated({
          entity: "PurchaseRecord", record, references,
          operationId: record.id, authUid
        });
      },
      async listRecipes() {
        const parents = await ports.list({ entity: "Recipe", authUid });
        return Promise.all(parents.map(async (parent) => ({
          ...parent,
          versions: await ports.listVersions({
            entity: "RecipeVersion", parentId: parent.id, authUid
          })
        })));
      },
      async createRecipe(parentRecord, versionSnapshot, operationId) {
        return ports.createWithInitialVersion({
          parentEntity: "Recipe", parentRecord, versionSnapshot, operationId, authUid
        });
      },
      async appendRecipeVersion(parentId, snapshot, operationId) {
        return ports.appendVersion({
          entity: "RecipeVersion", parentId, snapshot, operationId, authUid
        });
      },
      async probe() {
        await ports.list({ entity: "BeanMaster", authUid });
        return true;
      }
    });
  }
  return Object.freeze({ forAuthUid });
}
