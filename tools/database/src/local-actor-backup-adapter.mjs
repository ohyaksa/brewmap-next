import {
  createBackupPackage,
  verifyBackupPackage,
  restoreBackupDryRun
} from "./backup-package.js";

export const LOCAL_ACTOR_BACKUP_SECTION = "client_local_state";
export const LOCAL_ACTOR_BACKUP_RECORD_TYPE = "BREWMAP_LOCAL_ACTOR_STORE_V1";
export const LOCAL_ACTOR_BACKUP_STORAGE_KEY = "brewmap_local_actors_v1";
export const LOCAL_ACTOR_BACKUP_STORE_VERSION = 1;

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const exactKeys = (value, expected) => {
  if (!isRecord(value)) return false;
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
};

function validateLocalActorSnapshot(snapshot) {
  if (!exactKeys(snapshot, ["schema_version", "actor"]) ||
      snapshot.schema_version !== LOCAL_ACTOR_BACKUP_STORE_VERSION) {
    return { valid: false, reason: "LOCAL_ACTOR_BACKUP_SNAPSHOT_SHAPE_INVALID" };
  }
  if (snapshot.actor === null) {
    return { valid: true, reason: "LOCAL_ACTOR_BACKUP_SNAPSHOT_VALID" };
  }
  const actor = snapshot.actor;
  if (!exactKeys(actor, ["local_actor_id", "display_name", "created_at"]) ||
      typeof actor.local_actor_id !== "string" ||
      !/^local_[A-Za-z0-9_-]+$/.test(actor.local_actor_id) ||
      typeof actor.display_name !== "string" ||
      !actor.display_name.trim() ||
      actor.display_name !== actor.display_name.trim() ||
      typeof actor.created_at !== "string" ||
      !Number.isFinite(Date.parse(actor.created_at)) ||
      new Date(actor.created_at).toISOString() !== actor.created_at) {
    return { valid: false, reason: "LOCAL_ACTOR_BACKUP_ACTOR_INVALID" };
  }
  return { valid: true, reason: "LOCAL_ACTOR_BACKUP_SNAPSHOT_VALID" };
}

function validateLocalActorRecord(record) {
  if (!exactKeys(record, ["record_type", "storage_key", "snapshot"]) ||
      record.record_type !== LOCAL_ACTOR_BACKUP_RECORD_TYPE ||
      record.storage_key !== LOCAL_ACTOR_BACKUP_STORAGE_KEY) {
    return { valid: false, reason: "LOCAL_ACTOR_BACKUP_RECORD_INVALID" };
  }
  return validateLocalActorSnapshot(record.snapshot);
}

function requireStore(store) {
  if (typeof store?.exportSnapshot !== "function" ||
      typeof store?.restoreSnapshot !== "function") {
    throw new TypeError("LOCAL_ACTOR_STORE_BACKUP_PORT_REQUIRED");
  }
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value).sort().map(key => [key, canonical(value[key])])
    );
  }
  return value;
}

function jsonEqual(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
}

/**
 * Creates one client-local backup segment using the existing JSON backup
 * envelope. The key "client_local_state" is a backup section name only:
 * it is NOT a Firestore collection, BM-SDB entity, or new DB area.
 *
 * Existing database backup segments supplied by the caller are preserved.
 */
export function createLocalActorBackupPackage({
  localActorStore,
  recordsByCollection = {},
  schemaVersion = "1.1.0",
  createdAt,
  backupId
} = {}) {
  requireStore(localActorStore);
  if (!isRecord(recordsByCollection)) {
    throw new TypeError("BACKUP_RECORD_GROUPS_REQUIRED");
  }
  if (Object.hasOwn(recordsByCollection, LOCAL_ACTOR_BACKUP_SECTION)) {
    throw new Error("LOCAL_ACTOR_BACKUP_SECTION_ALREADY_EXISTS");
  }

  const snapshot = localActorStore.exportSnapshot();
  const snapshotCheck = validateLocalActorSnapshot(snapshot);
  if (!snapshotCheck.valid) throw new Error(snapshotCheck.reason);

  const record = Object.freeze({
    record_type: LOCAL_ACTOR_BACKUP_RECORD_TYPE,
    storage_key: LOCAL_ACTOR_BACKUP_STORAGE_KEY,
    snapshot
  });

  return createBackupPackage({
    recordsByCollection: {
      ...recordsByCollection,
      [LOCAL_ACTOR_BACKUP_SECTION]: [record]
    },
    schemaVersion,
    ...(createdAt === undefined ? {} : { createdAt }),
    ...(backupId === undefined ? {} : { backupId })
  });
}

/**
 * Verifies the generic SHA-256 backup package and the Local Actor segment.
 * The package's generic record validator still runs for all sections during
 * prepareLocalActorRestore().
 */
export function verifyLocalActorBackupPackage(backupPackage) {
  const packageCheck = verifyBackupPackage(backupPackage);
  if (!packageCheck.valid) {
    return Object.freeze({ valid: false, reason: packageCheck.reason });
  }

  const rows = backupPackage.payload?.records_by_collection?.[LOCAL_ACTOR_BACKUP_SECTION];
  if (!Array.isArray(rows) || rows.length !== 1) {
    return Object.freeze({ valid: false, reason: "LOCAL_ACTOR_BACKUP_SECTION_MISSING_OR_DUPLICATED" });
  }

  const recordCheck = validateLocalActorRecord(rows[0]);
  if (!recordCheck.valid) {
    return Object.freeze({ valid: false, reason: recordCheck.reason });
  }

  return Object.freeze({
    valid: true,
    reason: "LOCAL_ACTOR_BACKUP_VERIFIED",
    snapshot: rows[0].snapshot,
    localActorId: rows[0].snapshot.actor?.local_actor_id || null
  });
}

/**
 * Prepares a restore without writing any localStorage or database data.
 * Caller must provide the existing domain-record validator for all non-Local
 * Actor segments. A different Local Actor already stored on this device is a
 * conflict and is not overwritten.
 */
export function prepareLocalActorRestore({
  backupPackage,
  localActorStore,
  validateRecord
} = {}) {
  requireStore(localActorStore);
  if (typeof validateRecord !== "function") {
    throw new TypeError("RESTORE_RECORD_VALIDATOR_REQUIRED");
  }

  const packageCheck = verifyLocalActorBackupPackage(backupPackage);
  if (!packageCheck.valid) {
    return Object.freeze({
      status: "REJECTED",
      writeCount: 0,
      reason: packageCheck.reason
    });
  }

  const currentSnapshot = localActorStore.exportSnapshot();
  const currentCheck = validateLocalActorSnapshot(currentSnapshot);
  if (!currentCheck.valid) {
    return Object.freeze({
      status: "REJECTED",
      writeCount: 0,
      reason: "LOCAL_ACTOR_CURRENT_STORE_INVALID"
    });
  }

  const incomingSnapshot = packageCheck.snapshot;
  if (currentSnapshot.actor !== null && !jsonEqual(currentSnapshot, incomingSnapshot)) {
    return Object.freeze({
      status: "REJECTED",
      writeCount: 0,
      reason: "LOCAL_ACTOR_RESTORE_CONFLICT"
    });
  }

  const dryRun = restoreBackupDryRun({
    backupPackage,
    validateRecord: ({ collection, record }) => {
      if (collection === LOCAL_ACTOR_BACKUP_SECTION) {
        const result = validateLocalActorRecord(record);
        if (!result.valid) return [{ code: result.reason }];
        return [];
      }
      return validateRecord({ collection, record });
    }
  });

  if (dryRun.status !== "READY_FOR_REVIEW") {
    return Object.freeze({
      status: "REJECTED",
      writeCount: 0,
      reason: "BACKUP_RESTORE_DRY_RUN_REJECTED",
      dryRun
    });
  }

  return Object.freeze({
    status: "READY_FOR_REVIEW",
    writeCount: 0,
    packageChecksum: backupPackage.manifest.file_checksum,
    localActorSnapshot: incomingSnapshot,
    localActorId: packageCheck.localActorId,
    dryRun
  });
}

/**
 * Applies only the local Actor segment after a separate caller/user action.
 * It re-verifies the package checksum and snapshot before delegating to the
 * store's conflict-safe restoreSnapshot() method.
 */
export function applyLocalActorRestore({
  plan,
  backupPackage,
  localActorStore
} = {}) {
  requireStore(localActorStore);
  if (plan?.status !== "READY_FOR_REVIEW" ||
      typeof plan.packageChecksum !== "string" ||
      !plan.localActorSnapshot) {
    throw new Error("LOCAL_ACTOR_RESTORE_PLAN_REQUIRED");
  }

  const packageCheck = verifyLocalActorBackupPackage(backupPackage);
  if (!packageCheck.valid ||
      packageCheck.snapshot === undefined ||
      backupPackage.manifest.file_checksum !== plan.packageChecksum ||
      !jsonEqual(packageCheck.snapshot, plan.localActorSnapshot)) {
    throw new Error("LOCAL_ACTOR_RESTORE_PLAN_SOURCE_MISMATCH");
  }

  const currentCheck = validateLocalActorSnapshot(localActorStore.exportSnapshot());
  if (!currentCheck.valid) throw new Error("LOCAL_ACTOR_CURRENT_STORE_INVALID");

  const restored = localActorStore.restoreSnapshot(packageCheck.snapshot);
  return Object.freeze({
    status: packageCheck.localActorId ? "LOCAL_ACTOR_RESTORED" : "LOCAL_ACTOR_EMPTY",
    persisted: restored === true,
    localActorId: packageCheck.localActorId
  });
}
