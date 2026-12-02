import test from "node:test";
import assert from "node:assert/strict";
import { runCsvMigrationDryRun, runLocalStorageMigrationDryRun } from "../src/index.js";

test("CSV migration dry-run requires explicit mapper and validator and never writes", () => {
  const report = runCsvMigrationDryRun({
    sourceName: "legacy.csv",
    csvText: "legacy_name\nBean A\n",
    mapRecord: (row) => ({ canonicalName: row.legacy_name }),
    validateRecord: (record) => record.canonicalName ? [] : [{ code: "NAME_REQUIRED" }]
  });
  assert.equal(report.mode, "DRY_RUN_ONLY");
  assert.equal(report.sourceRecordCount, 1);
  assert.equal(report.writeCount, 0);
  assert.equal(report.results[0].mappedRecord.canonicalName, "Bean A");
});

test("localStorage migration dry-run requires exact key and explicit selector", () => {
  const report = runLocalStorageMigrationDryRun({
    sourceName: "localStorage-export.json",
    exportedStorageJson: JSON.stringify({ brewmap_tasting_logs_v1652: [{ bean: "A" }] }),
    storageKey: "brewmap_tasting_logs_v1652",
    selectRecords: (value) => value,
    mapRecord: (row) => ({ beanName: row.bean }),
    validateRecord: () => []
  });
  assert.equal(report.writeCount, 0);
  assert.equal(report.readyForReviewCount, 1);
  assert.throws(() => runLocalStorageMigrationDryRun({
    sourceName: "x",
    exportedStorageJson: "{}",
    storageKey: "unknown",
    selectRecords: () => [],
    mapRecord: () => ({}),
    validateRecord: () => []
  }), /LEGACY_STORAGE_KEY_NOT_FOUND/);
});
