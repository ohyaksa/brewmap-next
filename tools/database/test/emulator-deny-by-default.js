import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction,
  setDoc, updateDoc, where
} from "firebase/firestore";
import { createFirestoreOwnerRepositoryAdapter, createFirestoreIdempotentDocumentWriter } from "../src/index.js";

test("Firestore Emulator starts and denies all access until owner Rules are approved", async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  assert.ok(host, "FIRESTORE_EMULATOR_HOST must be set by firebase emulators:exec");
  const [hostname, port] = host.split(":");
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  const testEnv = await initializeTestEnvironment({
    projectId: "demo-brewmap-next",
    firestore: { host: hostname, port: Number(port), rules }
  });
  try {
    const unauth = testEnv.unauthenticatedContext().firestore();
    const auth = testEnv.authenticatedContext("synthetic-auth-uid").firestore();
    await assertFails(getDoc(doc(unauth, "synthetic", "record")));
    await assertFails(setDoc(doc(auth, "synthetic", "record"), { owner_user_id: "synthetic-owner" }));
    await assertFails(getDoc(doc(auth, "synthetic", "record")));

    // Adapter integration is tested with synthetic records and an explicit
    // rules-disabled test context. This does not authorize or test production
    // Rules, collection paths, or physical schema mappings.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const sdk = { addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction, updateDoc, where };
      const repository = createFirestoreOwnerRepositoryAdapter({
        db,
        sdk,
        locators: {
          collection: ({ db: firestore }) => collection(firestore, "emulator_adapter_records"),
          document: ({ db: firestore, id }) => doc(firestore, "emulator_adapter_records", id)
        },
        ownerField: "owner_user_id",
        serialize: (record) => {
          const { ownerUserId, ...rest } = record;
          // Partial updates must omit the owner field entirely; otherwise the
          // adapter correctly rejects an attempted owner-field patch.
          return Object.prototype.hasOwnProperty.call(record, "ownerUserId")
            ? { ...rest, owner_user_id: ownerUserId }
            : rest;
        },
        deserialize: (snapshot) => ({ id: snapshot.id, ...snapshot.data(), ownerUserId: snapshot.data().owner_user_id })
      });

      const created = await repository.create({ ownerUserId: "synthetic-owner", value: "first" });
      assert.equal((await repository.getById(created.id)).value, "first");
      assert.equal((await repository.listByOwnerUserId("synthetic-owner")).length, 1);
      const updated = await repository.updateById(created.id, { value: "updated" }, { ownerUserId: "synthetic-owner" });
      assert.equal(updated.value, "updated");
      assert.equal(await repository.deleteById(created.id, { ownerUserId: "synthetic-owner" }), true);
      assert.equal(await repository.getById(created.id), null);

      const idempotent = createFirestoreIdempotentDocumentWriter({
        db,
        sdk,
        document: ({ db: firestore, id }) => doc(firestore, "emulator_adapter_records", id),
        serialize: (record) => ({ ...record }),
        deserialize: (snapshot) => ({ id: snapshot.id, ...snapshot.data() })
      });
      const first = await idempotent.createOnce({
        id: "stable-emulator-id",
        record: { owner_user_id: "synthetic-owner", value: "stable" }
      });
      const retry = await idempotent.createOnce({
        id: "stable-emulator-id",
        record: { value: "stable", owner_user_id: "synthetic-owner" }
      });
      assert.equal(first.status, "CREATED");
      assert.equal(retry.status, "EXISTING");

      const concurrentId = "stable-emulator-concurrent";
      const concurrent = await Promise.all([
        idempotent.createOnce({ id: concurrentId, record: { owner_user_id: "synthetic-owner", value: "concurrent" } }),
        idempotent.createOnce({ id: concurrentId, record: { value: "concurrent", owner_user_id: "synthetic-owner" } })
      ]);
      assert.deepEqual(concurrent.map((item) => item.status).sort(), ["CREATED", "EXISTING"]);

      const foreign = await repository.create({ ownerUserId: "other-synthetic-owner", value: "private" });
      assert.equal(await repository.updateById(foreign.id, { value: "hijacked" }, { ownerUserId: "synthetic-owner" }), null);
      assert.equal((await repository.getById(foreign.id)).value, "private");
      assert.equal(await repository.deleteById(foreign.id, { ownerUserId: "synthetic-owner" }), false);
      assert.notEqual(await repository.getById(foreign.id), null);
      const ownUpdated = await repository.updateById(foreign.id, { value: "owned-update" }, { ownerUserId: "other-synthetic-owner" });
      assert.equal(ownUpdated.value, "owned-update");
      assert.equal(await repository.deleteById(foreign.id, { ownerUserId: "other-synthetic-owner" }), true);

      await assert.rejects(() => idempotent.createOnce({
        id: "stable-emulator-id",
        record: { owner_user_id: "synthetic-owner", value: "conflict" }
      }), /IDEMPOTENCY_CONFLICT/);
    });
  } finally {
    await testEnv.cleanup();
  }
});
