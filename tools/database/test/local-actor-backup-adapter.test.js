import test from "node:test";
import assert from "node:assert/strict";
import { createBackupPackage, verifyBackupPackage } from "../src/backup-package.js";
import {
  createLocalActorBackupPackage,
  verifyLocalActorBackupPackage,
  prepareLocalActorRestore,
  applyLocalActorRestore,
  LOCAL_ACTOR_BACKUP_SECTION,
  LOCAL_ACTOR_BACKUP_STORAGE_KEY
} from "../src/local-actor-backup-adapter.mjs";

const now = "2026-11-29T10:00:00.000Z";
const actorSnapshot = {
  schema_version: 1,
  actor: {
    local_actor_id: "local_backup-001",
    display_name: "Home Profile",
    created_at: now
  }
};

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function createMemoryLocalActorStore(initial = { schema_version: 1, actor: null }) {
  let snapshot = structuredClone(initial);
  const writes = [];
  return {
    writes,
    exportSnapshot() { return structuredClone(snapshot); },
    restoreSnapshot(next) {
      if (snapshot.actor && JSON.stringify(canonical(snapshot)) !== JSON.stringify(canonical(next))) {
        const error = new Error("LOCAL_ACTOR_RESTORE_CONFLICT");
        error.code = "LOCAL_ACTOR_RESTORE_CONFLICT";
        throw error;
      }
      if (!snapshot.actor && next.actor) {
        snapshot = structuredClone(next);
        writes.push(structuredClone(next));
      }
      return true;
    }
  };
}

test("packages Local Actor state in the existing JSON backup envelope as client-local state", () => {
  const source = createMemoryLocalActorStore(actorSnapshot);
  const backup = createLocalActorBackupPackage({
    localActorStore: source,
    recordsByCollection: {
      bean_masters: [{ bean_id: "bean-1" }],
      brew_sessions: [{ brew_session_id: "session-1" }]
    },
    createdAt: now,
    backupId: "backup-with-local-actor-001"
  });

  assert.equal(verifyBackupPackage(backup).valid, true);
  assert.equal(backup.payload.records_by_collection[LOCAL_ACTOR_BACKUP_SECTION].length, 1);
  assert.equal(
    backup.payload.records_by_collection[LOCAL_ACTOR_BACKUP_SECTION][0].storage_key,
    LOCAL_ACTOR_BACKUP_STORAGE_KEY
  );
  assert.deepEqual(
    verifyLocalActorBackupPackage(backup),
    {
      valid: true,
      reason: "LOCAL_ACTOR_BACKUP_VERIFIED",
      snapshot: actorSnapshot,
      localActorId: "local_backup-001"
    }
  );
  assert.deepEqual(backup.manifest.record_counts, {
    bean_masters: 1,
    brew_sessions: 1,
    [LOCAL_ACTOR_BACKUP_SECTION]: 1
  });
});

test("prepare restore validates Local Actor and domain records without writing", () => {
  const source = createMemoryLocalActorStore(actorSnapshot);
  const backup = createLocalActorBackupPackage({
    localActorStore: source,
    recordsByCollection: { bean_masters: [{ bean_id: "bean-1" }] },
    createdAt: now,
    backupId: "backup-dry-run-001"
  });
  const target = createMemoryLocalActorStore();

  const plan = prepareLocalActorRestore({
    backupPackage: backup,
    localActorStore: target,
    validateRecord: ({ collection, record }) =>
      collection === "bean_masters" && record.bean_id ? [] : [{ code: "RECORD_INVALID" }]
  });

  assert.equal(plan.status, "READY_FOR_REVIEW");
  assert.equal(plan.writeCount, 0);
  assert.equal(target.writes.length, 0);
  assert.equal(plan.localActorId, "local_backup-001");
});

test("apply restore preserves the exact Local Actor ID and writes only after prepare", () => {
  const source = createMemoryLocalActorStore(actorSnapshot);
  const backup = createLocalActorBackupPackage({
    localActorStore: source,
    recordsByCollection: {},
    createdAt: now,
    backupId: "backup-apply-001"
  });
  const target = createMemoryLocalActorStore();

  const plan = prepareLocalActorRestore({
    backupPackage: backup,
    localActorStore: target,
    validateRecord: () => []
  });
  const result = applyLocalActorRestore({
    plan,
    backupPackage: backup,
    localActorStore: target
  });

  assert.equal(result.status, "LOCAL_ACTOR_RESTORED");
  assert.equal(result.localActorId, "local_backup-001");
  assert.equal(target.exportSnapshot().actor.local_actor_id, "local_backup-001");
  assert.equal(target.writes.length, 1);
});

test("prepare restore rejects a different existing Local Actor and never overwrites it", () => {
  const source = createMemoryLocalActorStore(actorSnapshot);
  const backup = createLocalActorBackupPackage({
    localActorStore: source,
    recordsByCollection: {},
    createdAt: now,
    backupId: "backup-conflict-001"
  });
  const target = createMemoryLocalActorStore({
    schema_version: 1,
    actor: {
      local_actor_id: "local_existing-002",
      display_name: "Existing Profile",
      created_at: now
    }
  });

  const plan = prepareLocalActorRestore({
    backupPackage: backup,
    localActorStore: target,
    validateRecord: () => []
  });
  assert.equal(plan.status, "REJECTED");
  assert.equal(plan.reason, "LOCAL_ACTOR_RESTORE_CONFLICT");
  assert.equal(target.writes.length, 0);
  assert.equal(target.exportSnapshot().actor.local_actor_id, "local_existing-002");
});

test("apply restore rejects tampered backup package after dry-run", () => {
  const source = createMemoryLocalActorStore(actorSnapshot);
  const backup = createLocalActorBackupPackage({
    localActorStore: source,
    recordsByCollection: {},
    createdAt: now,
    backupId: "backup-tamper-001"
  });
  const target = createMemoryLocalActorStore();
  const plan = prepareLocalActorRestore({
    backupPackage: backup,
    localActorStore: target,
    validateRecord: () => []
  });
  const tampered = {
    ...backup,
    payload: {
      ...backup.payload,
      records_by_collection: {
        ...backup.payload.records_by_collection,
        [LOCAL_ACTOR_BACKUP_SECTION]: [{
          ...backup.payload.records_by_collection[LOCAL_ACTOR_BACKUP_SECTION][0],
          snapshot: { schema_version: 1, actor: null }
        }]
      }
    }
  };

  assert.equal(verifyBackupPackage(tampered).valid, false);
  assert.throws(
    () => applyLocalActorRestore({ plan, backupPackage: tampered, localActorStore: target }),
    /LOCAL_ACTOR_RESTORE_PLAN_SOURCE_MISMATCH/
  );
  assert.equal(target.writes.length, 0);
});

test("backup assembly rejects an existing client_local_state segment rather than replacing it", () => {
  const store = createMemoryLocalActorStore(actorSnapshot);
  assert.throws(
    () => createLocalActorBackupPackage({
      localActorStore: store,
      recordsByCollection: { [LOCAL_ACTOR_BACKUP_SECTION]: [] },
      createdAt: now
    }),
    /LOCAL_ACTOR_BACKUP_SECTION_ALREADY_EXISTS/
  );
});


test("same Local Actor ID already present on device is accepted as an idempotent no-op", () => {
  const source = createMemoryLocalActorStore(actorSnapshot);
  const backup = createLocalActorBackupPackage({
    localActorStore: source,
    recordsByCollection: {},
    createdAt: now,
    backupId: "backup-same-id-001"
  });
  const target = createMemoryLocalActorStore(actorSnapshot);

  const plan = prepareLocalActorRestore({
    backupPackage: backup,
    localActorStore: target,
    validateRecord: () => []
  });
  assert.equal(plan.status, "READY_FOR_REVIEW");

  const result = applyLocalActorRestore({
    plan,
    backupPackage: backup,
    localActorStore: target
  });
  assert.equal(result.status, "LOCAL_ACTOR_RESTORED");
  assert.equal(result.persisted, true);
  assert.equal(result.localActorId, "local_backup-001");
  assert.equal(target.writes.length, 0, "same existing identity must not create an extra write");
});
