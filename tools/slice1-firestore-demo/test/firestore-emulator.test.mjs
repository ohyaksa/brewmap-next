import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp } from "firebase/app";
import {
  connectAuthEmulator, createUserWithEmailAndPassword, getAuth
} from "firebase/auth";
import {
  connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc, terminate
} from "firebase/firestore";
import { createSlice1DemoRepository } from "../src/demo-firestore-repository.mjs";
import { createSlice1DomainRuntime } from "../src/create-slice1-domain-runtime.mjs";

const projectId = "demo-brewmap-next";
const config = {
  apiKey: "demo-api-key", authDomain: "localhost", projectId,
  appId: "1:123456789:web:brewmap-integration-test"
};
let env;
let authApp;
let auth;
let authenticatedDb;

before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") }
  });
  authApp = initializeApp(config, "slice1-auth-test");
  auth = getAuth(authApp);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  authenticatedDb = getFirestore(authApp);
  connectFirestoreEmulator(authenticatedDb, "127.0.0.1", 8080);
});
after(async () => {
  if (authenticatedDb) await terminate(authenticatedDb);
  if (auth) await auth.signOut();
  await env?.cleanup();
  if (authApp) await deleteApp(authApp);
});

async function seedIdentity(authUid, ownerUserId, lifecycleStatus = "ACTIVE", extraCrosswalks = []) {
  await env.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "demoIdentityCrosswalk", authUid), { authUid, ownerUserId });
    await setDoc(doc(adminDb, "demoUserAccounts", ownerUserId), { ownerUserId, lifecycleStatus });
    for (const row of extraCrosswalks) {
      await setDoc(doc(adminDb, "demoIdentityCrosswalk", row.documentId), {
        authUid: row.authUid,
        ownerUserId: row.ownerUserId
      });
    }
  });
}
function testDb(uid) {
  return env.authenticatedContext(uid).firestore();
}
function createDomain(uid, db = testDb(uid)) {
  return createSlice1DomainRuntime({ db }).forAuthUid(uid);
}
async function createAuthEmulatorUser() {
  const suffix = randomUUID();
  const credential = await createUserWithEmailAndPassword(
    auth,
    "slice1-" + suffix + "@example.test",
    "LocalTest!2026"
  );
  return credential.user.uid;
}

test("Demo IdentityCrosswalk and USER_ACCOUNT rules can read their seeded owner documents", async () => {
  await env.clearFirestore();
  const uid = "slice1-debug-owner";
  const ownerUserId = "owner-debug-internal";
  await seedIdentity(uid, ownerUserId, "ACTIVE");
  const db = testDb(uid);
  const crosswalk = await assertSucceeds(getDoc(doc(db, "demoIdentityCrosswalk", uid)));
  assert.equal(crosswalk.data().ownerUserId, ownerUserId);
  const account = await assertSucceeds(getDoc(doc(db, "demoUserAccounts", ownerUserId)));
  assert.equal(account.data().lifecycleStatus, "ACTIVE");
});

test("BeanMaster demo fixture retains idempotent create and owner-scoped reads", async () => {
  await env.clearFirestore();
  const uid = "slice1-legacy-bean-user";
  await seedIdentity(uid, uid);
  const db = testDb(uid);
  const repo = createSlice1DemoRepository({ db, authUid: uid });
  const input = {
    id: "bean-001", canonicalName: "Ethiopia Guji",
    createdAt: "2026-11-30T10:00:00.000Z"
  };
  const first = await repo.createBeanMaster(input);
  const replay = await repo.createBeanMaster(input);
  assert.equal(first.replay, false);
  assert.equal(replay.replay, true);
  assert.equal((await repo.get("BeanMaster", "bean-001")).canonicalName, "Ethiopia Guji");
  assert.equal((await repo.list("BeanMaster")).length, 1);
  await assert.rejects(
    repo.createBeanMaster({ ...input, canonicalName: "Different payload" }),
    /DEMO_IDEMPOTENCY_CONFLICT/
  );
});

test("Firestore Rules deny unauthenticated access and another Auth UID cannot read/forge owner data", async () => {
  await env.clearFirestore();
  const ownerUid = "slice1-rules-owner";
  await seedIdentity(ownerUid, ownerUid);
  const ownerRepo = createSlice1DemoRepository({ db: testDb(ownerUid), authUid: ownerUid });
  await ownerRepo.createBeanMaster({
    id: "private-bean", canonicalName: "Private bean",
    createdAt: "2026-11-30T10:00:00.000Z"
  });

  const attackerUid = "slice1-rules-attacker";
  const attackerDb = testDb(attackerUid);
  await assertFails(getDoc(doc(attackerDb, "demoUsers", ownerUid, "beanMasters", "private-bean")));
  await assertFails(setDoc(doc(attackerDb, "demoUsers", attackerUid, "beanMasters", "forged"), {
    id: "forged", ownerUserId: "internal-owner-100",
    name: "Forged", createdAt: "2026-11-30T10:00:00.000Z"
  }));

  const unauthenticatedDb = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(unauthenticatedDb, "demoUsers", ownerUid, "beanMasters", "private-bean")));
  await assertFails(setDoc(doc(unauthenticatedDb, "demoUsers", ownerUid, "beanMasters", "anonymous"), {
    id: "anonymous", ownerUserId: "internal-owner-100", name: "Anonymous"
  }));
});


test("Firestore Rules deny direct reads and writes for mapped but non-ACTIVE accounts", async () => {
  await env.clearFirestore();
  const uid = "slice1-rules-pending";
  const ownerUserId = "owner-pending-direct";
  await seedIdentity(uid, ownerUserId, "PENDING_ACTIVATION");
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "demoUsers", uid, "beanMasters", "pending-private"), {
      id: "pending-private", ownerUserId, name: "Pending private bean"
    });
  });
  const pendingDb = testDb(uid);
  await assertFails(getDoc(doc(pendingDb, "demoUsers", uid, "beanMasters", "pending-private")));
  await assertFails(setDoc(doc(pendingDb, "demoUsers", uid, "beanMasters", "pending-forged"), {
    id: "pending-forged", ownerUserId, name: "Pending forged bean"
  }));
});

test("PR #3 owner resolver rejects missing, duplicate, reverse-duplicate and non-ACTIVE identities", async () => {
  await env.clearFirestore();
  const uid = "slice1-owner-check";
  const noMapping = createDomain(uid);
  await assert.rejects(noMapping.probe(), { code: "IDENTITY_MAPPING_NOT_UNIQUE" });

  await seedIdentity(uid, "owner-duplicate", "ACTIVE", [
    { documentId: "duplicate-auth", authUid: uid, ownerUserId: "owner-duplicate" }
  ]);
  await assert.rejects(createDomain(uid).probe(), { code: "IDENTITY_MAPPING_NOT_UNIQUE" });

  await env.clearFirestore();
  await seedIdentity(uid, "owner-reverse", "ACTIVE", [
    { documentId: "other-auth", authUid: "another-auth-uid", ownerUserId: "owner-reverse" }
  ]);
  await assert.rejects(createDomain(uid).probe(), { code: "IDENTITY_MAPPING_NOT_UNIQUE" });

  await env.clearFirestore();
  await seedIdentity(uid, "owner-pending", "PENDING_ACTIVATION");
  await assert.rejects(createDomain(uid).probe(), { code: "ACCOUNT_STATE_NOT_ACTIVE" });

  await env.clearFirestore();
  await seedIdentity(uid, "owner-unknown", "UNKNOWN");
  await assert.rejects(createDomain(uid).probe(), { code: "ACCOUNT_STATE_UNKNOWN" });
});

test("PR #19 related create plus PR #3 reference guards reject a PurchaseRecord linked to another bean's CoffeeLot", async () => {
  await env.clearFirestore();
  const uid = "slice1-relationship-owner";
  await seedIdentity(uid, "owner-coffee-data");
  const domain = createDomain(uid);
  await domain.probe();
  const beanA = await domain.createBean({
    id: "bean-a", name: "Bean A", country: "Ethiopia", createdAt: "2026-11-30T10:00:00.000Z"
  });
  const beanB = await domain.createBean({
    id: "bean-b", name: "Bean B", country: "Colombia", createdAt: "2026-11-30T10:00:00.000Z"
  });
  const lotA = await domain.createLot({
    id: "lot-a", beanId: beanA.id, code: "LOT-A", harvestYear: "2026"
  });
  await assert.rejects(domain.createPurchase({
    id: "purchase-invalid", beanId: beanB.id, coffeeLotId: lotA.id,
    date: "2026-11-30", quantity: 200, unit: "g", seller: "Demo Seller",
    product: "Bean B product", amount: "18000", currency: "KRW"
  }), { code: "RELATIONSHIP_INVALID" });
  assert.equal((await domain.listPurchases(beanB.id)).length, 0);

  const valid = await domain.createPurchase({
    id: "purchase-valid", beanId: beanA.id, coffeeLotId: lotA.id,
    date: "2026-11-30", quantity: 200, unit: "g", seller: "Demo Seller",
    product: "Bean A product", amount: "18000", currency: "KRW"
  });
  assert.equal(valid.beanId, beanA.id);
  assert.equal(valid.coffeeLotId, lotA.id);
});

test("Auth Emulator + IdentityCrosswalk + Firestore Emulator persist BeanMaster, PurchaseRecord, Recipe and immutable versions across reload", async () => {
  await env.clearFirestore();
  const authUid = await createAuthEmulatorUser();
  const ownerUserId = "owner-user-" + randomUUID();
  await seedIdentity(authUid, ownerUserId);

  const firstRuntime = createSlice1DomainRuntime({ db: authenticatedDb }).forAuthUid(authUid);
  await firstRuntime.probe();

  const bean = await firstRuntime.createBean({
    id: "bean-after-reload", name: "Ethiopia Guji", country: "Ethiopia",
    region: "Guji", farm: "Demo Farm", producer: "Demo Producer",
    varieties: "74110", process: "Honey", altitude: "1900", createdAt: new Date().toISOString()
  });
  assert.equal(bean.ownerUserId, ownerUserId);

  const lot = await firstRuntime.createLot({
    id: "lot-after-reload", beanId: bean.id, code: "GUJI-2026",
    harvestYear: "2026", variety: "74110", process: "Honey"
  });
  const purchase = await firstRuntime.createPurchase({
    id: "purchase-after-reload", beanId: bean.id, coffeeLotId: lot.id,
    date: "2026-11-30", quantity: 200, unit: "g", seller: "Demo Roaster",
    product: "Guji Honey", amount: "22000", currency: "KRW"
  });
  assert.equal(purchase.coffeeLotId, lot.id);

  const publishedAt = "2026-11-30T10:00:00.000Z";
  const firstRecipe = await firstRuntime.createRecipe(
    { id: "recipe-after-reload", name: "Daily V60", createdAt: publishedAt },
    { brewMethod: "V60", doseG: "15", contactWaterG: "225", waterTempC: "93",
      brewTimeSeconds: "150", grinderSetting: "18", grinderScale: "Demo Scale",
      bypassWaterG: "", equipmentNote: "", publishedAt },
    "create-recipe-operation"
  );
  assert.equal(firstRecipe.parent.id, "recipe-after-reload");
  assert.equal(firstRecipe.version.versionNumber, 1);
  assert.equal(firstRecipe.version.parentId, firstRecipe.parent.id);

  const version2Snapshot = {
    brewMethod: "V60", doseG: "18", contactWaterG: "270", waterTempC: "92",
    brewTimeSeconds: "160", grinderSetting: "17", grinderScale: "Demo Scale",
    bypassWaterG: "", equipmentNote: "", publishedAt: "2026-11-30T11:00:00.000Z"
  };
  const version2OperationId = "append-recipe-v2-operation";
  const secondVersion = await firstRuntime.appendRecipeVersion(
    firstRecipe.parent.id, version2Snapshot, version2OperationId
  );
  assert.equal(secondVersion.versionNumber, 2);

  // A retry after a successful commit must return the original version,
  // not calculate v3 from the already-incremented parent counter.
  const secondVersionReplay = await firstRuntime.appendRecipeVersion(
    firstRecipe.parent.id, version2Snapshot, version2OperationId
  );
  assert.equal(secondVersionReplay.id, secondVersion.id);
  assert.equal(secondVersionReplay.versionNumber, 2);

  const parentRef = doc(authenticatedDb, "demoUsers", authUid, "recipes", firstRecipe.parent.id);
  assert.equal((await getDoc(parentRef)).data().nextVersionNumber, 3);

  // Reusing the same operation ID with a changed payload must still conflict.
  await assert.rejects(
    firstRuntime.appendRecipeVersion(
      firstRecipe.parent.id, { ...version2Snapshot, doseG: "19" }, version2OperationId
    ),
    /DEMO_IDEMPOTENCY_CONFLICT/
  );

  // A distinct operation ID advances the version exactly once to v3.
  const thirdVersion = await firstRuntime.appendRecipeVersion(
    firstRecipe.parent.id,
    { ...version2Snapshot, doseG: "20", contactWaterG: "300", publishedAt: "2026-11-30T12:00:00.000Z" },
    "append-recipe-v3-operation"
  );
  assert.equal(thirdVersion.versionNumber, 3);
  assert.equal((await getDoc(parentRef)).data().nextVersionNumber, 4);

  const versionRef = doc(authenticatedDb, "demoUsers", authUid, "recipeVersions", secondVersion.id);
  await assertFails(updateDoc(versionRef, { versionNumber: 99 }));

  // Simulate a browser reload: rebuild the runtime and re-query Firestore.
  const reloadedRuntime = createSlice1DomainRuntime({ db: authenticatedDb }).forAuthUid(authUid);
  const beans = await reloadedRuntime.listBeans();
  const lots = await reloadedRuntime.listLots(bean.id);
  assert.deepEqual(await reloadedRuntime.listAllPurchases(), await reloadedRuntime.listPurchases(bean.id));
  const otherUid = "purchase-other-" + randomUUID();
  await seedIdentity(otherUid, "owner-" + otherUid);
  assert.deepEqual(await createDomain(otherUid).listAllPurchases(), []);
  const purchases = await reloadedRuntime.listPurchases(bean.id);
  const recipes = await reloadedRuntime.listRecipes();
  assert.equal(beans.some((item) => item.id === bean.id), true);
  assert.equal(lots.some((item) => item.id === lot.id), true);
  assert.equal(purchases.some((item) => item.id === purchase.id), true);
  const reloadedRecipe = recipes.find((item) => item.id === firstRecipe.parent.id);
  assert.ok(reloadedRecipe);
  assert.deepEqual(reloadedRecipe.versions.map((item) => item.versionNumber), [1, 2, 3]);
  assert.equal(reloadedRecipe.versions[0].isImmutable, true);
});

test("Domain repository factory blocks empty authentication UID before repository access", async () => {
  await env.clearFirestore();
  const runtime = createSlice1DomainRuntime({ db: authenticatedDb });
  assert.throws(() => runtime.forAuthUid(""), { code: "BREWMAP_AUTHENTICATION_REQUIRED" });
});
