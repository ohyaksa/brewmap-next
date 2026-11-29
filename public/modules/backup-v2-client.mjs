/*
 * Browser adapter for the PR #33 BrewMap JSON Backup V2 contract.
 *
 * The Node package remains canonical for file IO and server-side tooling.
 * This module mirrors its JSON normalization, payload/manifest shape,
 * SHA-256 scope, validation results, dry-run contract, and Local Actor apply.
 * Web Crypto is asynchronous; the serialized package is contract-compatible.
 */
const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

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

async function sha256(value) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    fail("BACKUP_CRYPTO_UNAVAILABLE");
  }
  const bytes = new TextEncoder().encode(canonicalString(value));
  const digest = await subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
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
  const daysByMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 31, 30, 31, 30];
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

export function validateLocalActorStoreSnapshot(snapshot) {
  assertExactKeys(snapshot, ["schema_version", "actor"], "LOCAL_ACTOR_SNAPSHOT_SHAPE_INVALID");
  if (snapshot.schema_version !== 1) throw new TypeError("LOCAL_ACTOR_SNAPSHOT_VERSION_UNSUPPORTED");
  if (snapshot.actor === null) return;
  assertExactKeys(snapshot.actor, ["local_actor_id", "display_name", "created_at"], "LOCAL_ACTOR_RECORD_SHAPE_INVALID");
  if (typeof snapshot.actor.local_actor_id !== "string" ||
      !/^local_[A-Za-z0-9_-]+$/.test(snapshot.actor.local_actor_id)) {
    throw new TypeError("LOCAL_ACTOR_SNAPSHOT_ID_INVALID");
  }
  if (typeof snapshot.actor.display_name !== "string" ||
      !snapshot.actor.display_name.trim() ||
      snapshot.actor.display_name !== snapshot.actor.display_name.trim()) {
    throw new TypeError("LOCAL_ACTOR_SNAPSHOT_DISPLAY_NAME_INVALID");
  }
  if (!isIsoDateTime(snapshot.actor.created_at)) {
    throw new TypeError("LOCAL_ACTOR_SNAPSHOT_CREATED_AT_INVALID");
  }
}

function validateClientState(clientState) {
  assertExactKeys(clientState, ["local_actor_store_v1"], "CLIENT_STATE_SHAPE_INVALID");
  validateLocalActorStoreSnapshot(clientState.local_actor_store_v1);
}

function normalizeCreateArguments({ recordsByCollection, schemaVersion, createdAt, backupId, clientState }) {
  if (typeof schemaVersion !== "string" || !schemaVersion.trim()) {
    throw new TypeError("schemaVersion must be a non-empty string");
  }
  if (typeof backupId !== "string" || !backupId.trim()) {
    throw new TypeError("backupId must be a non-empty string");
  }
  if (!isIsoDateTime(createdAt)) throw new TypeError("createdAt must be an ISO date-time");

  const canonicalRecords = stable(recordsByCollection);
  validateRecordsByCollection(canonicalRecords);
  const canonicalClientState = stable(clientState);
  validateClientState(canonicalClientState);

  return {
    canonicalRecords,
    canonicalClientState,
    createdAt,
    schemaVersion,
    backupId
  };
}

/**
 * Create a V2 package directly from the actual Local Actor Store export.
 * recordsByCollection is explicit and defaults to empty because this
 * isolated Preview has no domain-record repository connected yet.
 */
export async function createBackupPackageV2({
  localActorStore,
  recordsByCollection = {},
  schemaVersion = "1.1.0",
  createdAt = new Date().toISOString(),
  backupId = globalThis.crypto?.randomUUID?.()
} = {}) {
  if (typeof localActorStore?.exportSnapshot !== "function") {
    throw new TypeError("LOCAL_ACTOR_STORE_EXPORT_PORT_REQUIRED");
  }
  const snapshot = localActorStore.exportSnapshot();
  const normalized = normalizeCreateArguments({
    recordsByCollection,
    schemaVersion,
    createdAt,
    backupId,
    clientState: { local_actor_store_v1: snapshot }
  });
  const payload = deepFreeze({
    format: "BREWMAP_JSON_BACKUP_V2",
    schema_version: normalized.schemaVersion,
    created_at: normalized.createdAt,
    client_state: normalized.canonicalClientState,
    records_by_collection: normalized.canonicalRecords
  });
  const manifest = deepFreeze({
    backup_manifest_id: normalized.backupId,
    created_at: normalized.createdAt,
    backup_format: "JSON",
    checksum_algorithm: "SHA-256",
    file_checksum: await sha256(payload),
    record_counts: Object.fromEntries(
      Object.entries(normalized.canonicalRecords).map(([name, records]) => [name, records.length])
    ),
    backup_status: "DRY_RUN_ONLY"
  });
  return Object.freeze({ manifest, payload });
}

export async function verifyBackupPackage(backupPackage) {
  try {
    const envelope = stable(backupPackage);
    assertExactKeys(envelope, ["manifest", "payload"], "BACKUP_PACKAGE_SHAPE_INVALID");
    if (!envelope.manifest || !envelope.payload) {
      return Object.freeze({ valid: false, reason: "BACKUP_PACKAGE_INVALID" });
    }
    const manifest = envelope.manifest;
    const payload = envelope.payload;
    if (payload.format === "BREWMAP_JSON_BACKUP_V1") {
      assertExactKeys(payload, ["format", "schema_version", "created_at", "records_by_collection"], "BACKUP_PAYLOAD_SHAPE_INVALID");
    } else if (payload.format === "BREWMAP_JSON_BACKUP_V2") {
      assertExactKeys(payload, ["format", "schema_version", "created_at", "client_state", "records_by_collection"], "BACKUP_PAYLOAD_SHAPE_INVALID");
      validateClientState(payload.client_state);
    } else {
      return Object.freeze({ valid: false, reason: "FORMAT_UNSUPPORTED" });
    }
    assertExactKeys(manifest, [
      "backup_manifest_id", "created_at", "backup_format", "checksum_algorithm",
      "file_checksum", "record_counts", "backup_status"
    ], "BACKUP_MANIFEST_SHAPE_INVALID");
    validateRecordsByCollection(payload.records_by_collection);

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
    if (await sha256(payload) !== manifest.file_checksum) {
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
    return Object.freeze({
      valid: true,
      reason: "CHECKSUM_VERIFIED",
      recordCounts: counts,
      ...(payload.format === "BREWMAP_JSON_BACKUP_V2" ? { hasClientState: true } : {})
    });
  } catch (error) {
    return Object.freeze({
      valid: false,
      reason: "BACKUP_PACKAGE_INVALID",
      message: error.message
    });
  }
}

export async function restoreBackupDryRun({
  backupPackage,
  validateRecord,
  validateClientState: validateClientStateFn
} = {}) {
  if (typeof validateRecord !== "function") {
    throw new TypeError("validateRecord must be an explicit function");
  }
  const verification = await verifyBackupPackage(backupPackage);
  if (!verification.valid) {
    return Object.freeze({ status: "REJECTED", writeCount: 0, reason: verification.reason, readyRecords: [] });
  }

  const readyRecords = [];
  const readyClientState = [];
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

  if (backupPackage.payload.format === "BREWMAP_JSON_BACKUP_V2") {
    if (typeof validateClientStateFn !== "function") {
      issues.push({ scope: "client_state", key: "local_actor_store_v1", errors: [{ code: "CLIENT_STATE_VALIDATOR_REQUIRED" }] });
    } else {
      let errors;
      try {
        errors = validateClientStateFn({
          key: "local_actor_store_v1",
          snapshot: backupPackage.payload.client_state.local_actor_store_v1
        });
      } catch {
        errors = [{ code: "CLIENT_STATE_VALIDATOR_FAILED" }];
      }
      if (!Array.isArray(errors)) {
        issues.push({ scope: "client_state", key: "local_actor_store_v1", errors: [{ code: "CLIENT_STATE_VALIDATOR_CONTRACT_INVALID" }] });
      } else if (errors.length) {
        issues.push({ scope: "client_state", key: "local_actor_store_v1", errors });
      } else {
        readyClientState.push({
          key: "local_actor_store_v1",
          snapshot: backupPackage.payload.client_state.local_actor_store_v1
        });
      }
    }
  }

  const rejectedRecordCount = issues.filter(issue => issue.scope !== "client_state").length;
  return Object.freeze({
    status: issues.length ? "REJECTED" : "READY_FOR_REVIEW",
    writeCount: 0,
    sourceRecordCount: readyRecords.length + rejectedRecordCount,
    readyRecordCount: readyRecords.length,
    rejectedRecordCount,
    readyClientStateCount: readyClientState.length,
    issues,
    readyRecords,
    readyClientState
  });
}

export async function restoreBackupClientState({ backupPackage, localActorStore, validateRecord } = {}) {
  if (backupPackage?.payload?.format !== "BREWMAP_JSON_BACKUP_V2") {
    throw new Error("CLIENT_STATE_SECTION_REQUIRED");
  }
  if (typeof localActorStore?.restoreSnapshot !== "function") {
    throw new TypeError("LOCAL_ACTOR_STORE_RESTORE_PORT_REQUIRED");
  }
  const dryRun = await restoreBackupDryRun({
    backupPackage,
    validateRecord,
    validateClientState: ({ key, snapshot }) => {
      if (key !== "local_actor_store_v1") return [{ code: "CLIENT_STATE_KEY_UNSUPPORTED" }];
      try {
        validateLocalActorStoreSnapshot(snapshot);
        return [];
      } catch (error) {
        return [{ code: error.message || "CLIENT_STATE_INVALID" }];
      }
    }
  });
  if (dryRun.status !== "READY_FOR_REVIEW") {
    throw new Error(`CLIENT_STATE_RESTORE_DRY_RUN_REJECTED:${dryRun.status}`);
  }
  const snapshot = dryRun.readyClientState[0].snapshot;
  const restored = localActorStore.restoreSnapshot(snapshot);
  return Object.freeze({
    status: restored ? "CLIENT_STATE_RESTORED_OR_ALREADY_PRESENT" : "CLIENT_STATE_EMPTY_NOOP",
    key: "local_actor_store_v1",
    localActorId: snapshot.actor?.local_actor_id || null
  });
}

export const BACKUP_V2_FORMAT = "BREWMAP_JSON_BACKUP_V2";
export const BACKUP_V1_FORMAT = "BREWMAP_JSON_BACKUP_V1";
