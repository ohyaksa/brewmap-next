import { DATA_ERROR_CODES as C, fail } from "./errors.js";

const SAFE_CODE = /^[A-Z0-9_]{1,64}$/;

function safeIssue(issue, fallbackCode) {
  if (typeof issue === "string") return { code: SAFE_CODE.test(issue) ? issue : fallbackCode };
  if (!issue || typeof issue !== "object") return { code: fallbackCode };
  const code = typeof issue.code === "string" && SAFE_CODE.test(issue.code) ? issue.code : fallbackCode;
  const path = typeof issue.path === "string" ? issue.path : undefined;
  return path ? { code, path } : { code };
}

/**
 * Pure, write-free migration preflight. Mapping and validation are injected;
 * no Firebase, localStorage, CSV parser, writer or physical field mapping is
 * assumed here. READY_FOR_REVIEW is not permission to migrate or import.
 */
export function runMigrationDryRun({ sourceName, records, mapRecord, validateRecord } = {}) {
  if (typeof sourceName !== "string" || !sourceName.trim() || !Array.isArray(records)) {
    fail(C.MIGRATION_INPUT_INVALID);
  }
  if (typeof mapRecord !== "function") fail(C.MIGRATION_MAPPER_REQUIRED);
  if (typeof validateRecord !== "function") fail(C.MIGRATION_VALIDATOR_REQUIRED);

  const results = records.map((sourceRecord, index) => {
    const sourceRowNumber = index + 1;
    let mappedRecord;
    try {
      mappedRecord = mapRecord(sourceRecord, { sourceRowNumber });
    } catch (error) {
      const code = SAFE_CODE.test(error?.code || "") ? error.code : "MAPPING_FAILED";
      return { sourceRowNumber, status: "REJECTED", issues: [{ code }] };
    }

    if (mappedRecord == null || typeof mappedRecord !== "object" || Array.isArray(mappedRecord)) {
      return { sourceRowNumber, status: "REJECTED", issues: [{ code: "MAPPED_RECORD_INVALID" }] };
    }

    let issues;
    try {
      issues = validateRecord(mappedRecord, { sourceRowNumber });
    } catch (error) {
      const code = SAFE_CODE.test(error?.code || "") ? error.code : "VALIDATION_FAILED";
      return { sourceRowNumber, status: "REJECTED", issues: [{ code }] };
    }

    if (!Array.isArray(issues)) fail(C.MIGRATION_VALIDATOR_CONTRACT_INVALID);
    const normalizedIssues = issues.map((issue) => safeIssue(issue, "VALIDATION_FAILED"));
    return normalizedIssues.length === 0
      ? { sourceRowNumber, status: "READY_FOR_REVIEW", mappedRecord }
      : { sourceRowNumber, status: "REJECTED", issues: normalizedIssues };
  });

  const readyCount = results.filter((item) => item.status === "READY_FOR_REVIEW").length;
  const rejectedCount = results.length - readyCount;
  return Object.freeze({
    mode: "DRY_RUN_ONLY",
    sourceName,
    sourceRecordCount: records.length,
    readyForReviewCount: readyCount,
    rejectedCount,
    writeCount: 0,
    status: "REVIEW_REQUIRED",
    results
  });
}
