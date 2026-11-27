import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile, link } from "node:fs/promises";
import path from "node:path";

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}
function sha256(value) {
  return createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");
}
function validateRecordsByCollection(recordsByCollection) {
  if (!recordsByCollection || typeof recordsByCollection !== "object" || Array.isArray(recordsByCollection)) {
    throw new TypeError("recordsByCollection must be an object");
  }
  for (const [collection, records] of Object.entries(recordsByCollection)) {
    if (!collection || !Array.isArray(records)) throw new TypeError(`Backup collection must be an array: ${collection}`);
    for (const record of records) {
      if (!record || typeof record !== "object" || Array.isArray(record)) {
        throw new TypeError(`Backup record must be an object: ${collection}`);
      }
    }
  }
}
export function createBackupPackage({ recordsByCollection, schemaVersion = "1.1.0", createdAt = new Date().toISOString(), backupId = randomUUID() }) {
  validateRecordsByCollection(recordsByCollection);
  if (Number.isNaN(Date.parse(createdAt))) throw new TypeError("createdAt must be an ISO date-time");
  const payload = Object.freeze({
    format: "BREWMAP_JSON_BACKUP_V1",
    schema_version: schemaVersion,
    created_at: createdAt,
    records_by_collection: stable(recordsByCollection)
  });
  const manifest = Object.freeze({
    backup_manifest_id: backupId,
    created_at: createdAt,
    backup_format: "JSON",
    checksum_algorithm: "SHA-256",
    file_checksum: sha256(payload),
    record_counts: Object.fromEntries(Object.entries(recordsByCollection).map(([name, records]) => [name, records.length])),
    backup_status: "DRY_RUN_ONLY"
  });
  return Object.freeze({ manifest, payload });
}
export function verifyBackupPackage(backupPackage) {
  try {
    if (!backupPackage?.manifest || !backupPackage?.payload) return Object.freeze({ valid: false, reason: "BACKUP_PACKAGE_INVALID" });
    validateRecordsByCollection(backupPackage.payload.records_by_collection);
    const manifest = backupPackage.manifest;
    const payload = backupPackage.payload;
    if (payload.format !== "BREWMAP_JSON_BACKUP_V1") return Object.freeze({ valid: false, reason: "FORMAT_UNSUPPORTED" });
    if (typeof payload.schema_version !== "string" || !payload.schema_version ||
        typeof payload.created_at !== "string" || Number.isNaN(Date.parse(payload.created_at))) {
      return Object.freeze({ valid: false, reason: "BACKUP_PAYLOAD_METADATA_INVALID" });
    }
    if (typeof manifest.backup_manifest_id !== "string" || !manifest.backup_manifest_id ||
        manifest.backup_format !== "JSON" ||
        manifest.checksum_algorithm !== "SHA-256" ||
        typeof manifest.file_checksum !== "string" ||
        !/^[a-f0-9]{64}$/.test(manifest.file_checksum) ||
        manifest.created_at !== payload.created_at ||
        !manifest.record_counts || typeof manifest.record_counts !== "object" ||
        Array.isArray(manifest.record_counts) ||
        manifest.backup_status !== "DRY_RUN_ONLY") {
      return Object.freeze({ valid: false, reason: "BACKUP_MANIFEST_INVALID" });
    }
    if (sha256(payload) !== manifest.file_checksum) return Object.freeze({ valid: false, reason: "CHECKSUM_MISMATCH" });
    const counts = Object.fromEntries(Object.entries(backupPackage.payload.records_by_collection).map(([name, records]) => [name, records.length]));
    if (JSON.stringify(stable(counts)) !== JSON.stringify(stable(backupPackage.manifest.record_counts))) return Object.freeze({ valid: false, reason: "RECORD_COUNT_MISMATCH" });
    return Object.freeze({ valid: true, reason: "CHECKSUM_VERIFIED", recordCounts: counts });
  } catch (error) {
    return Object.freeze({ valid: false, reason: "BACKUP_PACKAGE_INVALID", message: error.message });
  }
}
export async function writeBackupPackageFile({ backupPackage, filePath }) {
  const verification = verifyBackupPackage(backupPackage);
  if (!verification.valid) throw new Error(`BACKUP_NOT_VERIFIED:${verification.reason}`);
  if (typeof filePath !== "string" || !filePath) throw new TypeError("filePath is required");
  const target = path.resolve(filePath);
  const directory = path.dirname(target);
  const serialized = JSON.stringify(backupPackage, null, 2);
  await mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `.${path.basename(target)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, serialized, { flag: "wx", mode: 0o600 });
    await link(temporary, target);
  } finally {
    await unlink(temporary).catch(() => {});
  }
  return Object.freeze({ filePath: target, bytesWritten: Buffer.byteLength(serialized) });
}
export async function readBackupPackageFile({ filePath }) {
  if (typeof filePath !== "string" || !filePath) throw new TypeError("filePath is required");
  const backupPackage = JSON.parse(await readFile(path.resolve(filePath), "utf8"));
  const verification = verifyBackupPackage(backupPackage);
  if (!verification.valid) throw new Error(`BACKUP_VERIFICATION_FAILED:${verification.reason}`);
  return Object.freeze({ backupPackage, verification });
}
export function restoreBackupDryRun({ backupPackage, validateRecord } = {}) {
  if (typeof validateRecord !== "function") {
    throw new TypeError("validateRecord must be an explicit function");
  }
  const verification = verifyBackupPackage(backupPackage);
  if (!verification.valid) return Object.freeze({ status: "REJECTED", writeCount: 0, reason: verification.reason, readyRecords: [] });
  const readyRecords = [];
  const issues = [];
  for (const [collection, rows] of Object.entries(backupPackage.payload.records_by_collection)) {
    rows.forEach((record, index) => {
      let errors;
      try {
        errors = validateRecord({ collection, record });
      } catch {
        issues.push({ collection, index, errors: [{ code: "RESTORE_VALIDATOR_FAILED" }] });
        return;
      }
      if (!Array.isArray(errors)) {
        issues.push({ collection, index, errors: [{ code: "RESTORE_VALIDATOR_CONTRACT_INVALID" }] });
      } else if (errors.length) {
        issues.push({ collection, index, errors });
      } else {
        readyRecords.push({ collection, record });
      }
    });
  }
  return Object.freeze({
    status: issues.length ? "REJECTED" : "READY_FOR_REVIEW",
    writeCount: 0,
    sourceRecordCount: readyRecords.length + issues.length,
    readyRecordCount: readyRecords.length,
    rejectedRecordCount: issues.length,
    issues,
    readyRecords
  });
}
export async function restoreBackupToEmulator({ backupPackage, target, validateRecord } = {}) {
  const dryRun = restoreBackupDryRun({ backupPackage, validateRecord });
  if (dryRun.status !== "READY_FOR_REVIEW") throw new Error(`RESTORE_DRY_RUN_REJECTED:${dryRun.status}`);
  if (typeof target?.projectId !== "string" || !target.projectId.startsWith("demo-") ||
      typeof target.assertEmulator !== "function" || typeof target.writeRecord !== "function") {
    throw new Error("EMULATOR_ONLY_RESTORE_TARGET_REQUIRED");
  }
  if (await target.assertEmulator() !== true) throw new Error("FIREBASE_EMULATOR_NOT_CONFIRMED");
  let writeCount = 0;
  for (const item of dryRun.readyRecords) {
    await target.writeRecord(item);
    writeCount += 1;
  }
  return Object.freeze({ status: "RESTORED_TO_EMULATOR", writeCount, projectId: target.projectId });
}
