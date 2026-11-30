import { parseLegacyCsv } from "./csv-import.js";
import { runMigrationDryRun } from "./migration-dry-run.js";

/**
 * Legacy CSV/localStorage adapters only parse containers. The caller must
 * provide the approved record selector, domain mapper and schema validator.
 */
export function runCsvMigrationDryRun({ sourceName, csvText, mapRecord, validateRecord, csvOptions }) {
  const records = parseLegacyCsv(csvText, csvOptions);
  return runMigrationDryRun({ sourceName, records, mapRecord, validateRecord });
}

export function runLocalStorageMigrationDryRun({ sourceName, exportedStorageJson, storageKey, selectRecords, mapRecord, validateRecord }) {
  if (typeof exportedStorageJson !== "string" || typeof storageKey !== "string" || !storageKey) {
    throw new TypeError("An exported localStorage JSON document and exact storageKey are required");
  }
  if (typeof selectRecords !== "function") throw new TypeError("An explicit selectRecords function is required");
  const exported = JSON.parse(exportedStorageJson);
  if (!Object.hasOwn(exported, storageKey)) throw new Error("LEGACY_STORAGE_KEY_NOT_FOUND");
  const records = selectRecords(exported[storageKey]);
  if (!Array.isArray(records)) throw new TypeError("selectRecords must return an array");
  return runMigrationDryRun({ sourceName, records, mapRecord, validateRecord });
}
