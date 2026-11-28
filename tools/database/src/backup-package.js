import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile, link } from "node:fs/promises";
import path from "node:path";

/**
 * Copy data into a deterministic JSON-safe representation.
 * Backups must never silently discard undefined values, special objects,
 * accessors, sparse array holes, non-finite numbers or cyclic references.
 */
function stable(value, active = new WeakSet()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("BACKUP_VALUE_NUMBER_INVALID");
    return value;
  }
  if (typeof value !== "object") throw new TypeError("BACKUP_VALUE_NOT_JSON_COMPATIBLE");
  if (active.has(value)) throw new TypeError("BACKUP_VALUE_CIRCULAR");

  active.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) {
        throw new TypeError("BACKUP_ARRAY_TYPE_INVALID");
      }
      const ownKeys = Reflect.ownKeys(value);
      if (ownKeys.some((key) => typeof key === "symbol")) {
        throw new TypeError("BACKUP_VALUE_SYMBOL_KEY");
      }
      const keys = ownKeys.filter((key) => key !== "length");
      if (keys.length !== value.length) throw new TypeError("BACKUP_ARRAY_SPARSE_OR_EXTENDED");
      const output = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value") || !descriptor.enumerable) {
          throw new TypeError("BACKUP_ARRAY_ELEMENT_INVALID");
        }
        output.push(stable(descriptor.value, active));
      }
      return output;
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("BACKUP_OBJECT_TYPE_INVALID");
    }
    const entries = [];
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") throw new TypeError("BACKUP_VALUE_SYMBOL_KEY");
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value")) {
        throw new TypeError("BACKUP_VALUE_ACCESSOR");
      }
      if (!descriptor.enumerable) throw new TypeError("BACKUP_VALUE_NON_ENUMERABLE");
      entries.push([key, stable(descriptor.value, active)]);
    }
    entries.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    return Object.fromEntries(entries);
  } finally {
    active.delete(value);
  }
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function canonicalString(value) {
  return JSON.stringify(stable(value));
}

function sha256(value) {
  return createHash("sha256").update(canonicalString(value)).digest("hex");
}

function isIsoDateTime(value) {
  if (typeof value !== "string") return false;
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:[.][0-9]+)?(Z|([+-])([0-9]{2}):([0-9]{2}))$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysByMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysByMonth[month - 1]) return false;

  if (match[8] !== undefined) {
    const offsetHour = Number(match[9]);
    const offsetMinute = Number(match[10]);
    if (offsetHour > 23 || offsetMinute > 59) return false;
  }
  return Number.isFinite(Date.parse(value));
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

function assertExactKeys(value, expected, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(code);
  const keys = Object.keys(value).sort();
  const allowed = [...expected].sort();
  if (keys.length !== allowed.length || keys.some((key, index) => key !== allowed[index])) {
    throw new TypeError(code);
  }
}

export function createBackupPackage({
  recordsByCollection,
  schemaVersion = "1.1.0",
  createdAt = new Date().toISOString(),
  backupId = randomUUID()
}) {
  if (typeof schemaVersion !== "string" || !schemaVersion.trim()) {
    throw new TypeError("schemaVersion must be a non-empty string");
  }
  if (typeof backupId !== "string" || !backupId.trim()) {
    throw new TypeError("backupId must be a non-empty string");
  }
  if (!isIsoDateTime(createdAt)) throw new TypeError("createdAt must be an ISO date-time");

  const canonicalRecords = stable(recordsByCollection);
  validateRecordsByCollection(canonicalRecords);
  const payload = deepFreeze({
    format: "BREWMAP_JSON_BACKUP_V1",
    schema_version: schemaVersion,
    created_at: createdAt,
    records_by_collection: canonicalRecords
  });
  const manifest = deepFreeze({
    backup_manifest_id: backupId,
    created_at: createdAt,
    backup_format: "JSON",
    checksum_algorithm: "SHA-256",
    file_checksum: sha256(payload),
    record_counts: Object.fromEntries(Object.entries(canonicalRecords).map(([name, records]) => [name, records.length])),
    backup_status: "DRY_RUN_ONLY"
  });
  return Object.freeze({ manifest, payload });
}

export function verifyBackupPackage(backupPackage) {
  try {
    const envelope = stable(backupPackage);
    assertExactKeys(envelope, ["manifest", "payload"], "BACKUP_PACKAGE_SHAPE_INVALID");
    if (!envelope.manifest || !envelope.payload) {
      return Object.freeze({ valid: false, reason: "BACKUP_PACKAGE_INVALID" });
    }
    const manifest = envelope.manifest;
    const payload = envelope.payload;
    assertExactKeys(payload, ["format", "schema_version", "created_at", "records_by_collection"], "BACKUP_PAYLOAD_SHAPE_INVALID");
    assertExactKeys(manifest, [
      "backup_manifest_id", "created_at", "backup_format", "checksum_algorithm",
      "file_checksum", "record_counts", "backup_status"
    ], "BACKUP_MANIFEST_SHAPE_INVALID");
    validateRecordsByCollection(payload.records_by_collection);

    if (payload.format !== "BREWMAP_JSON_BACKUP_V1") {
      return Object.freeze({ valid: false, reason: "FORMAT_UNSUPPORTED" });
    }
    if (typeof payload.schema_version !== "string" || !payload.schema_version ||
        !isIsoDateTime(payload.created_at)) {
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
    if (sha256(payload) !== manifest.file_checksum) {
      return Object.freeze({ valid: false, reason: "CHECKSUM_MISMATCH" });
    }
    const counts = Object.fromEntries(
      Object.entries(payload.records_by_collection).map(([name, records]) => [name, records.length])
    );
    for (const count of Object.values(manifest.record_counts)) {
      if (!Number.isSafeInteger(count) || count < 0) {
        return Object.freeze({ valid: false, reason: "RECORD_COUNT_MISMATCH" });
      }
    }
    if (JSON.stringify(stable(counts)) !== JSON.stringify(stable(manifest.record_counts))) {
      return Object.freeze({ valid: false, reason: "RECORD_COUNT_MISMATCH" });
    }
    return Object.freeze({ valid: true, reason: "CHECKSUM_VERIFIED", recordCounts: counts });
  } catch (error) {
    return Object.freeze({
      valid: false,
      reason: "BACKUP_PACKAGE_INVALID",
      message: error.message
    });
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
  if (!verification.valid) {
    return Object.freeze({ status: "REJECTED", writeCount: 0, reason: verification.reason, readyRecords: [] });
  }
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
