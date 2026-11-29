import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import { createLocalActorStore } from "../src/local-actor-store.mjs";
import {
  createBackupPackage as createNodeBackupPackage,
  verifyBackupPackage as verifyNodeBackupPackage,
  restoreBackupDryRun as nodeRestoreBackupDryRun,
  restoreBackupClientState as nodeRestoreBackupClientState
} from "../../database/src/backup-package.js";
import {
  createBackupPackageV2,
  verifyBackupPackage,
  restoreBackupDryRun,
  restoreBackupClientState
} from "../../../public/modules/backup-v2-client.mjs";

Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: webcrypto
});

class MemoryStorage {
  #data = new Map();
  writes = 0;
  allowWrites = true;

  getItem(key) {
    return this.#data.has(key) ? this.#data.get(key) : null;
  }

  setItem(key, value) {
    if (!this.allowWrites) {
      const error = new Error("quota exceeded");
      error.name = "QuotaExceededError";
      throw error;
    }
    this.writes += 1;
    this.#data.set(key, String(value));
  }

  put(key, value) {
    this.#data.set(key, value);
  }
}

const createdAt = "2026-11-29T10:00:00.000Z";

function createStore(storage, id, displayName = "Home Profile") {
  const store = createLocalActorStore({
    storage,
    issueLocalActorId: () => id,
    now: () => new Date(createdAt)
  });
  store.getOrCreate({ displayName });
  return store;
}

function createPackageFromStore(store, recordsByCollection = {}) {
  return createBackupPackageV2({
    localActorStore: store,
    recordsByCollection,
    schemaVersion: "1.1.0",
    createdAt,
    backupId: "backup-v2-integration-test"
  });
}

test("browser V2 app adapter produces the exact PR #33 Node package and checksum", async () => {
  const storage = new MemoryStorage();
  storage.put("ohBaristaCumulativeRecipesDB_v3", "legacy-recipes");
  storage.put("brewmap_tasting_logs_v1652", "legacy-notes");
  storage.put("brewmap_master_session_v1651", "legacy-session");

  const store = createStore(storage, "local_v2-parity-001");
  const recordsByCollection = {
    bean_masters: [{ bean_master_id: "bean-test-001", display_name: "Test Bean" }],
    recipes: [{ recipe_id: "recipe-test-001", name: "Test Recipe" }]
  };
  const browserPackage = await createPackageFromStore(store, recordsByCollection);
  const nodePackage = createNodeBackupPackage({
    recordsByCollection,
    schemaVersion: "1.1.0",
    createdAt,
    backupId: "backup-v2-integration-test",
    clientState: { local_actor_store_v1: store.exportSnapshot() }
  });

  assert.deepEqual(browserPackage, nodePackage);
  assert.deepEqual(await verifyBackupPackage(browserPackage), verifyNodeBackupPackage(nodePackage));
  assert.equal(browserPackage.payload.format, "BREWMAP_JSON_BACKUP_V2");
  assert.deepEqual(Object.keys(browserPackage.payload.client_state), ["local_actor_store_v1"]);
  assert.equal(browserPackage.payload.records_by_collection.local_actor_store_v1, undefined);
  assert.equal(storage.writes, 1);
  assert.equal(storage.getItem("ohBaristaCumulativeRecipesDB_v3"), "legacy-recipes");
  assert.equal(storage.getItem("brewmap_tasting_logs_v1652"), "legacy-notes");
  assert.equal(storage.getItem("brewmap_master_session_v1651"), "legacy-session");
});

test("Local Actor snapshot is captured by exportSnapshot at package creation time", async () => {
  const storage = new MemoryStorage();
  const store = createStore(storage, "local_export_snapshot-001");
  const snapshot = store.exportSnapshot();
  const backup = await createPackageFromStore(store);

  assert.deepEqual(backup.payload.client_state.local_actor_store_v1, snapshot);
  assert.equal(backup.manifest.file_checksum.length, 64);
  assert.equal((await verifyBackupPackage(backup)).valid, true);
  assert.equal(storage.writes, 1, "export and package creation must not perform another Local Actor write");
});

test("SHA-256 covers the full V2 payload including Local Actor client state", async () => {
  const store = createStore(new MemoryStorage(), "local_checksum-001");
  const backup = await createPackageFromStore(store);
  const tampered = structuredClone(backup);
  tampered.payload.client_state.local_actor_store_v1.actor.display_name = "Changed after backup";

  assert.deepEqual(await verifyBackupPackage(tampered), verifyNodeBackupPackage(tampered));
  assert.equal((await verifyBackupPackage(tampered)).reason, "CHECKSUM_MISMATCH");
});

test("browser verifier preserves V1 package and successful result compatibility", async () => {
  const recordsByCollection = {
    bean_masters: [{ bean_master_id: "legacy-bean-001" }]
  };
  const v1 = createNodeBackupPackage({
    recordsByCollection,
    schemaVersion: "1.1.0",
    createdAt,
    backupId: "legacy-v1-contract"
  });
  const browserResult = await verifyBackupPackage(v1);
  const nodeResult = verifyNodeBackupPackage(v1);

  assert.equal(v1.payload.format, "BREWMAP_JSON_BACKUP_V1");
  assert.deepEqual(Object.keys(v1.payload), ["format", "schema_version", "created_at", "records_by_collection"]);
  assert.deepEqual(browserResult, nodeResult);
  assert.equal(Object.hasOwn(browserResult, "hasClientState"), false);

  const browserDryRun = await restoreBackupDryRun({
    backupPackage: v1,
    validateRecord: () => []
  });
  const nodeDryRun = nodeRestoreBackupDryRun({
    backupPackage: v1,
    validateRecord: () => []
  });
  assert.deepEqual(browserDryRun, nodeDryRun);
  assert.equal(browserDryRun.writeCount, 0);
});

test("V2 dry-run requires client-state validation and performs no writes", async () => {
  const sourceStore = createStore(new MemoryStorage(), "local_dryrun-001");
  const backup = await createPackageFromStore(sourceStore);
  const targetStorage = new MemoryStorage();
  const targetStore = createLocalActorStore({ storage: targetStorage });

  const missingValidator = await restoreBackupDryRun({
    backupPackage: backup,
    validateRecord: () => []
  });
  assert.equal(missingValidator.status, "REJECTED");
  assert.ok(missingValidator.issues.some(
    issue => issue.errors[0].code === "CLIENT_STATE_VALIDATOR_REQUIRED"
  ));

  const accepted = await restoreBackupDryRun({
    backupPackage: backup,
    validateRecord: () => [],
    validateClientState: ({ key, snapshot }) => {
      assert.equal(key, "local_actor_store_v1");
      assert.equal(snapshot.actor.local_actor_id, "local_dryrun-001");
      return [];
    }
  });
  assert.equal(accepted.status, "READY_FOR_REVIEW");
  assert.equal(accepted.writeCount, 0);
  assert.equal(accepted.readyClientStateCount, 1);
  assert.equal(targetStorage.writes, 0);
  assert.equal(targetStore.getCurrent(), null);
});

test("restore applies the exact Local Actor ID and same-ID replay is write-idempotent", async () => {
  const sourceStore = createStore(new MemoryStorage(), "local_restore-exact-001");
  const backup = await createPackageFromStore(sourceStore);
  const targetStorage = new MemoryStorage();
  const targetStore = createLocalActorStore({ storage: targetStorage });

  const result = await restoreBackupClientState({
    backupPackage: backup,
    localActorStore: targetStore,
    validateRecord: () => []
  });
  assert.equal(result.localActorId, "local_restore-exact-001");
  assert.equal(targetStore.getCurrent().local_actor_id, "local_restore-exact-001");
  assert.equal(targetStorage.writes, 1);

  const replay = await restoreBackupClientState({
    backupPackage: backup,
    localActorStore: targetStore,
    validateRecord: () => []
  });
  assert.equal(replay.status, "CLIENT_STATE_RESTORED_OR_ALREADY_PRESENT");
  assert.equal(targetStorage.writes, 1, "identical restore must not perform a second write");

  const nodeStorage = new MemoryStorage();
  const nodeStore = createLocalActorStore({ storage: nodeStorage });
  const nodeResult = nodeRestoreBackupClientState({
    backupPackage: backup,
    localActorStore: nodeStore,
    validateRecord: () => []
  });
  assert.equal(nodeResult.localActorId, result.localActorId);
  assert.equal(nodeStore.getCurrent().local_actor_id, result.localActorId);
});

test("different pre-existing Local Actor ID is rejected and remains unchanged", async () => {
  const sourceStore = createStore(new MemoryStorage(), "local_backup-conflict-001");
  const backup = await createPackageFromStore(sourceStore);
  const targetStorage = new MemoryStorage();
  const targetStore = createStore(targetStorage, "local_existing-conflict-001", "Existing Profile");
  const before = targetStore.getCurrent();
  const writesBefore = targetStorage.writes;

  await assert.rejects(
    () => restoreBackupClientState({
      backupPackage: backup,
      localActorStore: targetStore,
      validateRecord: () => []
    }),
    error => error.code === "LOCAL_ACTOR_RESTORE_CONFLICT"
  );

  assert.deepEqual(targetStore.getCurrent(), before);
  assert.equal(targetStorage.writes, writesBefore);
});

test("domain-record validation failure blocks Local Actor apply for the whole package", async () => {
  const sourceStore = createStore(new MemoryStorage(), "local_partial-domain-001");
  const recordsByCollection = {
    recipes: [{ recipe_id: "recipe-invalid-001" }]
  };
  const backup = await createPackageFromStore(sourceStore, recordsByCollection);
  const targetStorage = new MemoryStorage();
  const targetStore = createLocalActorStore({ storage: targetStorage });

  await assert.rejects(
    () => restoreBackupClientState({
      backupPackage: backup,
      localActorStore: targetStore,
      validateRecord: () => [{ code: "DOMAIN_RECORD_VALIDATION_FAILED" }]
    }),
    /CLIENT_STATE_RESTORE_DRY_RUN_REJECTED/
  );

  assert.equal(targetStore.getCurrent(), null);
  assert.equal(targetStorage.writes, 0, "a failed full-package dry-run must not partially restore Local Actor state");
});

test("quota/write failure is not reported as success and the same backup can be retried", async () => {
  const sourceStore = createStore(new MemoryStorage(), "local_retry-source-001");
  const backup = await createPackageFromStore(sourceStore);
  const targetStorage = new MemoryStorage();
  targetStorage.allowWrites = false;
  const targetStore = createLocalActorStore({ storage: targetStorage });

  await assert.rejects(
    () => restoreBackupClientState({
      backupPackage: backup,
      localActorStore: targetStore,
      validateRecord: () => []
    }),
    error => error.code === "LOCAL_ACTOR_STORE_WRITE_FAILED"
  );
  assert.equal(targetStore.getCurrent(), null);
  assert.equal((await verifyBackupPackage(backup)).valid, true);

  targetStorage.allowWrites = true;
  const recovered = await restoreBackupClientState({
    backupPackage: backup,
    localActorStore: targetStore,
    validateRecord: () => []
  });
  assert.equal(recovered.localActorId, "local_retry-source-001");
  assert.equal(targetStore.getCurrent().local_actor_id, "local_retry-source-001");
  assert.equal(targetStorage.writes, 1);
});

test("corrupt or unsupported Local Actor state is rejected before any restore write", async () => {
  const sourceStore = createStore(new MemoryStorage(), "local_invalid-snapshot-001");
  const backup = await createPackageFromStore(sourceStore);
  const tampered = structuredClone(backup);
  tampered.payload.client_state.local_actor_store_v1.actor.unapproved_field = "unexpected";

  const targetStorage = new MemoryStorage();
  const targetStore = createLocalActorStore({ storage: targetStorage });
  const verification = await verifyBackupPackage(tampered);
  assert.equal(verification.valid, false);
  assert.equal(verification.reason, "BACKUP_PACKAGE_INVALID");

  await assert.rejects(
    () => restoreBackupClientState({
      backupPackage: tampered,
      localActorStore: targetStore,
      validateRecord: () => []
    }),
    /CLIENT_STATE_RESTORE_DRY_RUN_REJECTED/
  );
  assert.equal(targetStorage.writes, 0);
  assert.equal(targetStore.getCurrent(), null);
});
