import test from "node:test";
import assert from "node:assert/strict";

import {
  createLocalActorStore,
  LOCAL_ACTOR_STORAGE_KEY
} from "../../../.deps/local-actor/tools/local-actor/src/local-actor-store.mjs";
import {
  createLocalActorBackupPackage,
  prepareLocalActorRestore,
  applyLocalActorRestore
} from "../src/local-actor-backup-adapter.mjs";

class MemoryStorage {
  #values = new Map();
  writes = [];

  getItem(key) {
    return this.#values.has(key) ? this.#values.get(key) : null;
  }

  setItem(key, value) {
    this.writes.push({ key, value: String(value) });
    this.#values.set(key, String(value));
  }

  seed(key, value) {
    this.#values.set(key, String(value));
  }
}

const fixedNow = () => new Date("2026-11-29T10:00:00.000Z");

test("Local Actor backup adapter round-trips the actual PR #32 Local Actor Store without touching legacy keys", () => {
  const sourceStorage = new MemoryStorage();
  sourceStorage.seed("ohBaristaCumulativeRecipesDB_v3", "legacy-recipes");
  sourceStorage.seed("brewmap_tasting_logs_v1652", "legacy-notes");
  sourceStorage.seed("brewmap_master_session_v1651", "legacy-session");

  const sourceStore = createLocalActorStore({
    storage: sourceStorage,
    issueLocalActorId: () => "local_cross_branch_backup_001",
    now: fixedNow
  });
  sourceStore.getOrCreate({ displayName: "Home Profile" });

  const backupPackage = createLocalActorBackupPackage({
    localActorStore: sourceStore,
    recordsByCollection: {
      bean_masters: [{ bean_id: "bean-1" }],
      brew_sessions: [{ brew_session_id: "session-1" }]
    },
    createdAt: "2026-11-29T10:00:00.000Z",
    backupId: "local-actor-store-integration-001"
  });

  const targetStorage = new MemoryStorage();
  const targetStore = createLocalActorStore({
    storage: targetStorage,
    issueLocalActorId: () => "local_should_not_be_issued",
    now: fixedNow
  });

  const plan = prepareLocalActorRestore({
    backupPackage,
    localActorStore: targetStore,
    validateRecord: ({ collection, record }) =>
      collection === "bean_masters" || collection === "brew_sessions"
        ? (record && typeof record === "object" ? [] : [{ code: "RECORD_INVALID" }])
        : [{ code: "UNEXPECTED_SECTION" }]
  });

  assert.equal(plan.status, "READY_FOR_REVIEW");
  assert.equal(plan.writeCount, 0);
  assert.equal(targetStorage.getItem(LOCAL_ACTOR_STORAGE_KEY), null,
    "prepare must not write browser localStorage");

  const restored = applyLocalActorRestore({
    plan,
    backupPackage,
    localActorStore: targetStore
  });
  assert.equal(restored.status, "LOCAL_ACTOR_RESTORED");
  assert.equal(restored.localActorId, "local_cross_branch_backup_001");
  assert.equal(targetStore.getCurrent().local_actor_id, "local_cross_branch_backup_001");

  assert.equal(sourceStorage.getItem("ohBaristaCumulativeRecipesDB_v3"), "legacy-recipes");
  assert.equal(sourceStorage.getItem("brewmap_tasting_logs_v1652"), "legacy-notes");
  assert.equal(sourceStorage.getItem("brewmap_master_session_v1651"), "legacy-session");
});

test("actual Local Actor Store accepts same-ID restore idempotently and rejects a different existing profile", () => {
  const sourceStorage = new MemoryStorage();
  const source = createLocalActorStore({
    storage: sourceStorage,
    issueLocalActorId: () => "local_same_profile_001",
    now: fixedNow
  });
  source.getOrCreate({ displayName: "Same Profile" });
  const backupPackage = createLocalActorBackupPackage({
    localActorStore: source,
    recordsByCollection: {},
    createdAt: "2026-11-29T10:00:00.000Z",
    backupId: "local-actor-store-same-001"
  });

  const sameStorage = new MemoryStorage();
  const sameStore = createLocalActorStore({
    storage: sameStorage,
    issueLocalActorId: () => "local_same_profile_001",
    now: fixedNow
  });
  sameStore.getOrCreate({ displayName: "Same Profile" });
  const writesBefore = sameStorage.writes.length;
  const samePlan = prepareLocalActorRestore({
    backupPackage,
    localActorStore: sameStore,
    validateRecord: () => []
  });
  assert.equal(samePlan.status, "READY_FOR_REVIEW");
  const sameResult = applyLocalActorRestore({
    plan: samePlan,
    backupPackage,
    localActorStore: sameStore
  });
  assert.equal(sameResult.localActorId, "local_same_profile_001");
  assert.equal(sameStorage.writes.length, writesBefore,
    "same identity replay must not create a second localStorage write");

  const conflictStorage = new MemoryStorage();
  const conflictStore = createLocalActorStore({
    storage: conflictStorage,
    issueLocalActorId: () => "local_existing_other_002",
    now: fixedNow
  });
  conflictStore.getOrCreate({ displayName: "Existing Other Profile" });

  const conflict = prepareLocalActorRestore({
    backupPackage,
    localActorStore: conflictStore,
    validateRecord: () => []
  });
  assert.equal(conflict.status, "REJECTED");
  assert.equal(conflict.reason, "LOCAL_ACTOR_RESTORE_CONFLICT");
  assert.equal(conflictStore.getCurrent().local_actor_id, "local_existing_other_002");
});
