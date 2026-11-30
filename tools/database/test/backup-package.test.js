import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createBackupPackage, verifyBackupPackage, restoreBackupDryRun,
  writeBackupPackageFile, readBackupPackageFile, restoreBackupToEmulator
} from "../src/index.js";

const recordsByCollection = {
  bean_masters: [{ bean_id: "bean-1", canonical_name: "Test Bean" }],
  recipes: [{ recipe_id: "recipe-1" }]
};

test("creates and verifies deterministic SHA-256 backup package", () => {
  const backup = createBackupPackage({
    recordsByCollection,
    createdAt: "2026-11-28T00:00:00.000Z",
    backupId: "backup-test-1"
  });
  assert.equal(backup.manifest.checksum_algorithm, "SHA-256");
  assert.equal(backup.manifest.record_counts.bean_masters, 1);
  assert.deepEqual(verifyBackupPackage(backup), {
    valid: true,
    reason: "CHECKSUM_VERIFIED",
    recordCounts: { bean_masters: 1, recipes: 1 }
  });
});

test("rejects modified backup payload and count tampering", () => {
  const backup = createBackupPackage({ recordsByCollection, createdAt: "2026-11-28T00:00:00.000Z" });
  const changed = { ...backup, payload: { ...backup.payload, records_by_collection: { bean_masters: [] } } };
  assert.equal(verifyBackupPackage(changed).reason, "CHECKSUM_MISMATCH");
  const badCounts = { ...backup, manifest: { ...backup.manifest, record_counts: {} } };
  assert.equal(verifyBackupPackage(badCounts).reason, "RECORD_COUNT_MISMATCH");
});

test("restore dry-run validates records and never writes", () => {
  const backup = createBackupPackage({ recordsByCollection, createdAt: "2026-11-28T00:00:00.000Z" });
  const result = restoreBackupDryRun({
    backupPackage: backup,
    validateRecord: ({ record }) => record.bean_id ? [] : [{ code: "RECORD_INVALID" }]
  });
  assert.equal(result.status, "REJECTED");
  assert.equal(result.writeCount, 0);
  assert.equal(result.readyRecordCount, 1);
  assert.equal(result.rejectedRecordCount, 1);
});

test("restore dry-run requires an explicit validator and rejects invalid validator contracts", () => {
  const backup = createBackupPackage({ recordsByCollection, createdAt: "2026-11-28T00:00:00.000Z" });
  assert.throws(
    () => restoreBackupDryRun({ backupPackage: backup }),
    /validateRecord must be an explicit function/
  );

  for (const invalidResult of [undefined, null, true, { valid: true }]) {
    const result = restoreBackupDryRun({
      backupPackage: backup,
      validateRecord: () => invalidResult
    });
    assert.equal(result.status, "REJECTED");
    assert.equal(result.writeCount, 0);
    assert.equal(result.readyRecordCount, 0);
    assert.equal(result.rejectedRecordCount, 2);
    assert.equal(
      result.issues.every((issue) => issue.errors[0].code === "RESTORE_VALIDATOR_CONTRACT_INVALID"),
      true
    );
  }
});

test("writes a new backup file without overwriting an existing file", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "brewmap-backup-"));
  const filePath = path.join(directory, "backup.json");
  try {
    const backup = createBackupPackage({ recordsByCollection, createdAt: "2026-11-28T00:00:00.000Z" });
    await writeBackupPackageFile({ backupPackage: backup, filePath });
    const loaded = JSON.parse(await readFile(filePath, "utf8"));
    assert.equal(verifyBackupPackage(loaded).valid, true);
    await assert.rejects(() => writeBackupPackageFile({ backupPackage: backup, filePath }));
    const read = await readBackupPackageFile({ filePath });
    assert.equal(read.verification.valid, true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("restore writes only when the target explicitly proves it is a demo emulator", async () => {
  const backup = createBackupPackage({ recordsByCollection, createdAt: "2026-11-28T00:00:00.000Z" });
  const writes = [];
  const validateRecord = () => [];
  await assert.rejects(() => restoreBackupToEmulator({
    backupPackage: backup,
    target: { projectId: "brewmap-next", assertEmulator: async () => true, writeRecord: async () => {} },
    validateRecord
  }), /EMULATOR_ONLY_RESTORE_TARGET_REQUIRED/);
  await assert.rejects(() => restoreBackupToEmulator({
    backupPackage: backup,
    target: { projectId: "demo-brewmap-next", assertEmulator: async () => true, writeRecord: async () => {} }
  }), /validateRecord must be an explicit function/);
  const result = await restoreBackupToEmulator({
    backupPackage: backup,
    target: {
      projectId: "demo-brewmap-next",
      assertEmulator: async () => true,
      writeRecord: async (item) => writes.push(item)
    },
    validateRecord
  });
  assert.equal(result.writeCount, 2);
  assert.equal(writes.length, 2);
});


test("rejects unsupported or malformed backup manifest metadata", () => {
  const backup = createBackupPackage({
    recordsByCollection,
    createdAt: "2026-11-28T00:00:00.000Z",
    backupId: "backup-manifest-check"
  });
  for (const manifestPatch of [
    { checksum_algorithm: "SHA-1" },
    { backup_format: "CSV" },
    { backup_status: "RESTORED" },
    { file_checksum: "not-a-sha256" },
    { created_at: "2026-11-27T00:00:00.000Z" }
  ]) {
    const altered = { ...backup, manifest: { ...backup.manifest, ...manifestPatch } };
    assert.equal(verifyBackupPackage(altered).valid, false);
    assert.equal(verifyBackupPackage(altered).reason, "BACKUP_MANIFEST_INVALID");
  }
});


test("backup snapshots are detached from caller mutation and deeply frozen", () => {
  const source = {
    bean_masters: [{ bean_id: "bean-snapshot", attributes: { country: "Ethiopia" } }]
  };
  const backup = createBackupPackage({
    recordsByCollection: source,
    createdAt: "2026-11-28T00:00:00.000Z",
    backupId: "backup-immutable-test"
  });

  source.bean_masters[0].attributes.country = "Changed after snapshot";
  source.bean_masters.push({ bean_id: "bean-late" });

  assert.equal(backup.payload.records_by_collection.bean_masters.length, 1);
  assert.equal(backup.payload.records_by_collection.bean_masters[0].attributes.country, "Ethiopia");
  assert.equal(Object.isFrozen(backup.payload.records_by_collection), true);
  assert.equal(Object.isFrozen(backup.payload.records_by_collection.bean_masters), true);
  assert.equal(Object.isFrozen(backup.payload.records_by_collection.bean_masters[0].attributes), true);
  assert.throws(() => {
    backup.payload.records_by_collection.bean_masters[0].attributes.country = "Tampered";
  }, TypeError);
  assert.equal(verifyBackupPackage(backup).valid, true);
});

test("rejects backup input that JSON would silently omit, coerce, or lose", () => {
  const invalidValues = [
    { value: undefined },
    { value: Number.NaN },
    { value: Number.POSITIVE_INFINITY },
    { value: () => "not serializable" },
    { value: new Date("2026-11-28T00:00:00.000Z") }
  ];
  for (const record of invalidValues) {
    assert.throws(() => createBackupPackage({
      recordsByCollection: { synthetic: [record] },
      createdAt: "2026-11-28T00:00:00.000Z"
    }));
  }

  const symbolKey = { value: "safe" };
  symbolKey[Symbol("hidden")] = "must not disappear";
  assert.throws(() => createBackupPackage({
    recordsByCollection: { synthetic: [symbolKey] },
    createdAt: "2026-11-28T00:00:00.000Z"
  }));

  const accessor = {};
  Object.defineProperty(accessor, "value", { enumerable: true, get: () => "unstable" });
  assert.throws(() => createBackupPackage({
    recordsByCollection: { synthetic: [accessor] },
    createdAt: "2026-11-28T00:00:00.000Z"
  }));

  const circular = {};
  circular.self = circular;
  assert.throws(() => createBackupPackage({
    recordsByCollection: { synthetic: [circular] },
    createdAt: "2026-11-28T00:00:00.000Z"
  }));
});

test("requires an ISO date-time with an explicit timezone", () => {
  for (const createdAt of ["2026-11-28", "2026-11-28T09:00:00", "not-a-date"]) {
    assert.throws(() => createBackupPackage({
      recordsByCollection,
      createdAt
    }), /createdAt must be an ISO date-time/);
  }
});

test("rejects unrecognized payload and manifest properties during verification", () => {
  const backup = createBackupPackage({
    recordsByCollection,
    createdAt: "2026-11-28T00:00:00.000Z",
    backupId: "backup-exact-shape"
  });
  const payloadExtra = {
    ...backup,
    payload: { ...backup.payload, unexpected: true }
  };
  const manifestExtra = {
    ...backup,
    manifest: { ...backup.manifest, unexpected: true }
  };
  assert.equal(verifyBackupPackage(payloadExtra).valid, false);
  assert.equal(verifyBackupPackage(manifestExtra).valid, false);
});


test("rejects unexpected backup envelope properties and unsafe envelope accessors", () => {
  const backup = createBackupPackage({
    recordsByCollection,
    createdAt: "2026-11-28T00:00:00.000Z",
    backupId: "backup-envelope-shape"
  });
  const extraEnvelope = { ...backup, status: "trusted" };
  assert.equal(verifyBackupPackage(extraEnvelope).valid, false);

  const accessorEnvelope = {};
  Object.defineProperty(accessorEnvelope, "manifest", {
    enumerable: true,
    get() { throw new Error("envelope getter must not execute"); }
  });
  Object.defineProperty(accessorEnvelope, "payload", {
    enumerable: true,
    value: backup.payload
  });
  assert.equal(verifyBackupPackage(accessorEnvelope).valid, false);
});


test("rejects impossible ISO calendar dates and out-of-range clock or offset values", () => {
  for (const createdAt of [
    "2026-02-29T12:00:00Z",
    "2026-02-31T12:00:00Z",
    "2026-13-01T12:00:00Z",
    "2026-11-28T24:00:00Z",
    "2026-11-28T12:60:00Z",
    "2026-11-28T12:00:00+25:00"
  ]) {
    assert.throws(() => createBackupPackage({
      recordsByCollection,
      createdAt
    }), /createdAt must be an ISO date-time/);
  }
  assert.doesNotThrow(() => createBackupPackage({
    recordsByCollection,
    createdAt: "2024-02-29T12:00:00.000Z"
  }));
});
