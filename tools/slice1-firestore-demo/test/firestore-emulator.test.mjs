import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { createSlice1DemoRepository } from "../src/demo-firestore-repository.mjs";

const projectId = "demo-brewmap-next";
let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") }
  });
});
after(async () => { await env?.cleanup(); });

test("BeanMaster owner CRUD and stable idempotent create", async () => {
  await env.clearFirestore();
  const uid = "slice1-user-a";
  const db = env.authenticatedContext(uid).firestore();
  const repo = createSlice1DemoRepository({ db, authUid: uid });
  const input = { id: "bean-001", canonicalName: "Ethiopia Guji", createdAt: "2026-11-30T10:00:00.000Z" };
  const first = await repo.createBeanMaster(input);
  const replay = await repo.createBeanMaster(input);
  assert.equal(first.replay, false);
  assert.equal(replay.replay, true);
  assert.equal((await repo.get("BeanMaster", "bean-001")).canonicalName, "Ethiopia Guji");
  assert.equal((await repo.list("BeanMaster")).length, 1);
  await assert.rejects(repo.createBeanMaster({ ...input, canonicalName: "Different payload" }), /DEMO_IDEMPOTENCY_CONFLICT/);
});

test("Firestore Rules prevent another Auth UID from reading or forging owner scope", async () => {
  await env.clearFirestore();
  const owner = "slice1-owner";
  const attacker = "slice1-attacker";
  const ownerDb = env.authenticatedContext(owner).firestore();
  const ownerRepo = createSlice1DemoRepository({ db: ownerDb, authUid: owner });
  await ownerRepo.createBeanMaster({ id: "private-bean", canonicalName: "Private bean", createdAt: "2026-11-30T10:00:00.000Z" });

  const attackerDb = env.authenticatedContext(attacker).firestore();
  await assertFails(getDoc(doc(attackerDb, "demoUsers", owner, "beanMasters", "private-bean")));
  await assertFails(setDoc(doc(attackerDb, "demoUsers", owner, "beanMasters", "forged"), {
    id: "forged", ownerUserId: owner, canonicalName: "Forged", createdAt: "2026-11-30T10:00:00.000Z"
  }));
});

test("CoffeeLot and PurchaseRecord enforce same-owner bean/lot relationships", async () => {
  await env.clearFirestore();
  const uid = "slice1-user-b";
  const db = env.authenticatedContext(uid).firestore();
  const repo = createSlice1DemoRepository({ db, authUid: uid });
  await repo.createBeanMaster({ id: "bean-a", canonicalName: "Bean A", createdAt: "2026-11-30T10:00:00.000Z" });
  await repo.createBeanMaster({ id: "bean-b", canonicalName: "Bean B", createdAt: "2026-11-30T10:00:00.000Z" });
  await repo.createCoffeeLot({ id: "lot-a", beanId: "bean-a", createdAt: "2026-11-30T10:00:00.000Z" });
  await assert.rejects(repo.createPurchaseRecord({
    id: "purchase-invalid", beanId: "bean-b", coffeeLotId: "lot-a", vendorId: "vendor-1",
    purchaseDate: "2026-11-30", purchasedWeightG: 200, purchasePrice: 18000,
    createdAt: "2026-11-30T10:00:00.000Z"
  }), /DEMO_COFFEE_LOT_REFERENCE_INVALID/);
  const valid = await repo.createPurchaseRecord({
    id: "purchase-valid", beanId: "bean-a", coffeeLotId: "lot-a", vendorId: "vendor-1",
    purchaseDate: "2026-11-30", purchasedWeightG: 200, purchasePrice: 18000,
    createdAt: "2026-11-30T10:00:00.000Z"
  });
  assert.equal(valid.record.beanId, "bean-a");
});

test("Recipe and first immutable RecipeVersion commit atomically; later versions append", async () => {
  await env.clearFirestore();
  const uid = "slice1-user-c";
  const db = env.authenticatedContext(uid).firestore();
  const repo = createSlice1DemoRepository({ db, authUid: uid });
  const args = {
    recipeId: "recipe-001", versionId: "recipe-001-v1", name: "Daily V60",
    parameters: { dose: 15, waterTotal: 225, waterTemperature: 93, grind: "18", targetTotalTime: 150, brewRatio: 15 },
    pourEvents: [], publishedAt: "2026-11-30T10:00:00.000Z"
  };
  const initial = await repo.createRecipeWithFirstVersion(args);
  assert.equal(initial.replay, false);
  const replay = await repo.createRecipeWithFirstVersion(args);
  assert.equal(replay.replay, true);
  const next = await repo.appendRecipeVersion({
    recipeId: "recipe-001", versionId: "recipe-001-v2",
    parameters: { dose: 18, waterTotal: 270, waterTemperature: 92, grind: "17", targetTotalTime: 160, brewRatio: 15 },
    publishedAt: "2026-11-30T11:00:00.000Z"
  });
  assert.equal(next.record.version, "2");
  const appendReplay = await repo.appendRecipeVersion({
    recipeId: "recipe-001", versionId: "recipe-001-v2",
    parameters: { dose: 18, waterTotal: 270, waterTemperature: 92, grind: "17", targetTotalTime: 160, brewRatio: 15 },
    publishedAt: "2026-11-30T11:00:00.000Z"
  });
  assert.equal(appendReplay.replay, true);
  await assert.rejects(repo.appendRecipeVersion({
    recipeId: "recipe-001", versionId: "recipe-001-v2",
    parameters: { dose: 20, waterTotal: 300, waterTemperature: 92, grind: "17", targetTotalTime: 160, brewRatio: 15 },
    publishedAt: "2026-11-30T11:00:00.000Z"
  }), /DEMO_IDEMPOTENCY_CONFLICT/);
  await assertFails(updateDoc(doc(db, "demoUsers", uid, "recipeVersions", "recipe-001-v1"), { version: "99" }));
  const parent = await getDoc(doc(db, "demoUsers", uid, "recipes", "recipe-001"));
  assert.equal(parent.exists(), true);
});
