import test from "node:test";
import assert from "node:assert/strict";
import { runMigrationDryRun, DATA_ERROR_CODES } from "../src/index.js";

test("dry-run reports ready and rejected records without writes", () => {
  const report = runMigrationDryRun({
    sourceName: "fixture-csv",
    records: [{ name: "good" }, { name: "bad" }],
    mapRecord: (row) => ({ beanName: row.name }),
    validateRecord: (row) => row.beanName === "good" ? [] : [{ code: "BEAN_NAME_INVALID", path: "beanName" }]
  });
  assert.equal(report.mode, "DRY_RUN_ONLY");
  assert.equal(report.sourceRecordCount, 2);
  assert.equal(report.readyForReviewCount, 1);
  assert.equal(report.rejectedCount, 1);
  assert.equal(report.writeCount, 0);
  assert.equal(report.status, "REVIEW_REQUIRED");
});

test("dry-run redacts unexpected mapper and validator exceptions", () => {
  const report = runMigrationDryRun({
    sourceName: "fixture",
    records: [{ secret: "not-to-be-echoed" }, {}],
    mapRecord: (row) => { if (row.secret) throw new Error("sensitive payload"); return {}; },
    validateRecord: () => { throw Object.assign(new Error("hidden"), { code: "VALIDATION_FAILED" }); }
  });
  assert.deepEqual(report.results.map((item) => item.issues[0].code), ["MAPPING_FAILED", "VALIDATION_FAILED"]);
  assert.equal(JSON.stringify(report).includes("not-to-be-echoed"), false);
  assert.equal(JSON.stringify(report).includes("sensitive payload"), false);
});

test("requires mapper and validator; does not accept a writer", () => {
  assert.throws(() => runMigrationDryRun({ sourceName: "x", records: [] }), { code: DATA_ERROR_CODES.MIGRATION_MAPPER_REQUIRED });
  assert.throws(() => runMigrationDryRun({ sourceName: "x", records: [], mapRecord: () => ({}) }), { code: DATA_ERROR_CODES.MIGRATION_VALIDATOR_REQUIRED });
});
