import type { BeanMasterView, PurchaseRecordView, ProductRegistrationInput, SelectedPurchaseInput, ProductProfileAppendInput, LotRegistrationInput } from "./slice1Types";
import type { RecipeInput } from "../recipes/recipeValidation";
import type { CorrectionRequest } from "../beans/purchaseCorrectionCandidate";

const STORE_VERSION = 1;
const DATABASE_PREFIX = "brewmap-slice1-pending-v1-";
const OBJECT_STORE = "pending_operations";

export type Slice1PendingOperationRequest =
  | { kind: "bean.create"; input: Omit<BeanMasterView, "id">; createdAt: string }
  | { kind: "purchase.create"; input: Omit<PurchaseRecordView, "id">; createdAt: string }
  | { kind: "purchase.correct"; input: CorrectionRequest; createdAt: string }
  | { kind: "purchase.anchored.create"; input: Omit<PurchaseRecordView, "id">; createdAt: string }
  | { kind: "purchase.correction-selected.create"; input: SelectedPurchaseInput; createdAt: string }
  | { kind: "product.create"; input: ProductRegistrationInput; createdAt: string }
  | { kind: "lot.create"; input: LotRegistrationInput; createdAt: string }
  | { kind: "product.profile.append"; input: ProductProfileAppendInput; createdAt: string }
  | { kind: "purchase.selected.create"; input: SelectedPurchaseInput; createdAt: string }
  | { kind: "recipe.create"; input: RecipeInput; publishedAt: string }
  | { kind: "recipe.version.append"; parentId: string; input: RecipeInput; publishedAt: string };

export type Slice1PendingOperationRecord = Readonly<{
  recordVersion: number;
  operationId: string;
  request: Slice1PendingOperationRequest;
  requestFingerprint: string;
  state: "PREPARED" | "SUBMITTED";
  createdAtMs: number;
  lastAttemptAtMs: number | null;
}>;

export interface Slice1PendingOperationStore {
  prepare(operationId: string, request: Slice1PendingOperationRequest): Promise<{
    status: "CREATED" | "EXISTING";
    record: Slice1PendingOperationRecord;
  }>;
  markSubmitted(operationId: string, expectedFingerprint: string): Promise<Slice1PendingOperationRecord>;
  listRecoverable(): Promise<readonly Slice1PendingOperationRecord[]>;
  remove(operationId: string, expectedFingerprint: string): Promise<void>;
  discardPrepared(operationId: string, expectedFingerprint: string): Promise<void>;
  close(): Promise<void>;
};

function fail(code: string): Error & { code: string } {
  const error = new Error(code) as Error & { code: string };
  error.code = code;
  return error;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function canonicalize(value: unknown, active = new Set<object>()): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw fail("SLICE1_PENDING_NUMBER_INVALID");
    return value;
  }
  if (typeof value !== "object") throw fail("SLICE1_PENDING_PAYLOAD_NOT_JSON");
  if (active.has(value)) throw fail("SLICE1_PENDING_PAYLOAD_CIRCULAR");
  active.add(value);

  let result: unknown;
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw fail("SLICE1_PENDING_ARRAY_INVALID");
    const keys = Reflect.ownKeys(value).filter((key) => key !== "length");
    if (keys.length !== value.length) throw fail("SLICE1_PENDING_ARRAY_SPARSE_OR_EXTENDED");
    result = value.map((item) => canonicalize(item, active));
  } else {
    if (!isPlainObject(value)) throw fail("SLICE1_PENDING_OBJECT_INVALID");
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw fail("SLICE1_PENDING_PROPERTY_INVALID");
      }
      Object.defineProperty(output, key, {
        value: canonicalize(descriptor.value, active),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    result = output;
  }
  active.delete(value);
  return result;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

async function sha256Hex(value: string, cryptoProvider: Crypto): Promise<string> {
  if (typeof cryptoProvider?.subtle?.digest !== "function") {
    throw fail("SLICE1_PENDING_CRYPTO_UNAVAILABLE");
  }
  const bytes = new TextEncoder().encode(value);
  const digest = await cryptoProvider.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function deepFreeze<T>(value: T): T {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return Object.freeze(value);
}

function validateClock(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) throw fail("SLICE1_PENDING_CLOCK_INVALID");
  return value as number;
}

function validateOperationId(value: unknown): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 128 ||
      value !== value.trim() || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw fail("SLICE1_PENDING_OPERATION_ID_INVALID");
  }
  return value;
}

function validateAuthUid(value: unknown): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 128) {
    throw fail("SLICE1_PENDING_AUTH_UID_INVALID");
  }
  return value;
}

function assertCurrentAuthUid(authUid: string, getAuthenticatedUid: () => string | null): void {
  let currentUid: string | null;
  try {
    currentUid = getAuthenticatedUid();
  } catch {
    throw fail("SLICE1_PENDING_AUTH_CONTEXT_UNAVAILABLE");
  }
  if (currentUid !== authUid) throw fail("SLICE1_PENDING_AUTH_SCOPE_CHANGED");
}

function assertRequest(request: unknown): asserts request is Slice1PendingOperationRequest {
  if (!isPlainObject(request) ||
      !["bean.create", "purchase.create", "purchase.correct", "purchase.anchored.create", "purchase.correction-selected.create", "product.create", "lot.create", "product.profile.append", "purchase.selected.create", "recipe.create", "recipe.version.append"].includes(String(request.kind))) {
    throw fail("SLICE1_PENDING_REQUEST_INVALID");
  }
  const forbidden = new Set([
    "ownerUserId", "owner_user_id", "ownerActorId", "owner_actor_id",
    "actorId", "actor_id", "authUid", "auth_uid",
  ]);
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    for (const [key, child] of Object.entries(value)) {
      if (forbidden.has(key)) throw fail("SLICE1_PENDING_OWNER_INJECTION_REJECTED");
      visit(child);
    }
  };
  visit(request);
  const timestamp = request.kind === "bean.create" || request.kind === "purchase.create" || request.kind === "purchase.correct" || request.kind === "purchase.anchored.create" || request.kind === "purchase.correction-selected.create" || request.kind === "product.create" || request.kind === "lot.create" || request.kind === "product.profile.append" || request.kind === "purchase.selected.create"
    ? request.createdAt
    : request.publishedAt;
  if (typeof timestamp !== "string" || !Number.isFinite(Date.parse(timestamp))) {
    throw fail("SLICE1_PENDING_TIMESTAMP_INVALID");
  }
  if (!isPlainObject(request.input)) throw fail("SLICE1_PENDING_INPUT_INVALID");
  if (request.kind === "purchase.correct") {
    const i=request.input as Record<string,unknown>, c=i.changes;
    const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
    if(!exact(request,["kind","input","createdAt"])||!exact(i,["purchaseId","operationId","expectedRevision","changes","reason","confirmed"])||
       typeof i.purchaseId!=="string"||!/^[-A-Za-z0-9_]{1,150}$/.test(i.purchaseId)||
       !Number.isSafeInteger(i.expectedRevision)||(i.expectedRevision as number)<0||(i.expectedRevision as number)>=100||
       i.confirmed!==true||typeof i.reason!=="string"||!i.reason.trim()||i.reason.length>500||
       !isPlainObject(c)||!exact(c,["quantity","unit","amount","currency"])||
       typeof c.quantity!=="number"||!Number.isFinite(c.quantity)||c.quantity<=0||
       !["g","kg"].includes(String(c.unit))||c.quantity*(c.unit==="kg"?1000:1)>1000000||
       typeof c.amount!=="string"||(c.amount.trim()!==""&&(!/^\d+(?:\.\d+)?$/.test(c.amount.trim())||!Number.isFinite(Number(c.amount))||Number(c.amount)>1e12))||
       typeof c.currency!=="string"||! /^[A-Z]{3}$/.test(c.currency))throw fail("SLICE1_PENDING_CORRECTION_INVALID");
    validateOperationId(i.operationId);
  }
  if (request.kind === "recipe.version.append" &&
      (typeof request.parentId !== "string" || !request.parentId.trim())) {
    throw fail("SLICE1_PENDING_PARENT_ID_INVALID");
  }
}

function openDatabase(
  indexedDBProvider: IDBFactory,
  databaseName: string,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDBProvider.open(databaseName, STORE_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OBJECT_STORE)) {
        db.createObjectStore(OBJECT_STORE, { keyPath: "operationId" });
      }
    };
    request.onerror = () => reject(request.error || fail("SLICE1_PENDING_OPEN_FAILED"));
    request.onblocked = () => reject(fail("SLICE1_PENDING_OPEN_BLOCKED"));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore, setResult: (value: T) => void, abort: (error: unknown) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    let result: T;
    let actionError: unknown = null;
    try {
      tx = db.transaction(OBJECT_STORE, mode);
      const store = tx.objectStore(OBJECT_STORE);
      const abort = (error: unknown) => {
        actionError = error || fail("SLICE1_PENDING_TRANSACTION_ABORTED");
        try { tx.abort(); } catch {}
      };
      action(store, (value) => { result = value; }, abort);
    } catch (error) {
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(actionError || tx.error || fail("SLICE1_PENDING_TRANSACTION_FAILED"));
    tx.onabort = () => reject(actionError || tx.error || fail("SLICE1_PENDING_TRANSACTION_ABORTED"));
  });
}

async function verifyRecord(
  raw: unknown,
  cryptoProvider: Crypto,
): Promise<Slice1PendingOperationRecord> {
  if (!isPlainObject(raw) || raw.recordVersion !== STORE_VERSION ||
      !["PREPARED", "SUBMITTED"].includes(String(raw.state))) {
    throw fail("SLICE1_PENDING_RECORD_CORRUPT");
  }
  const operationId = validateOperationId(raw.operationId);
  validateClock(raw.createdAtMs);
  if (raw.state === "PREPARED") {
    if (raw.lastAttemptAtMs !== null) throw fail("SLICE1_PENDING_RECORD_CORRUPT");
  } else {
    validateClock(raw.lastAttemptAtMs);
  }
  assertRequest(raw.request);
  if(raw.request.kind==="purchase.correct"&&raw.request.input.operationId!==operationId)throw fail("SLICE1_PENDING_OPERATION_CONFLICT");
  const fingerprint = "sha256:" + await sha256Hex(canonicalJson(raw.request), cryptoProvider);
  if (raw.requestFingerprint !== fingerprint) throw fail("SLICE1_PENDING_FINGERPRINT_MISMATCH");
  return deepFreeze({
    recordVersion: STORE_VERSION,
    operationId,
    request: canonicalize(raw.request) as Slice1PendingOperationRequest,
    requestFingerprint: fingerprint,
    state: raw.state as "PREPARED" | "SUBMITTED",
    createdAtMs: raw.createdAtMs as number,
    lastAttemptAtMs: raw.lastAttemptAtMs as number | null,
  });
}

/**
 * Durable, browser-local Slice 1 write-intent store.
 *
 * Database namespaces are SHA-256-derived from the settled Firebase Auth UID.
 * The raw UID is not stored in the database name, records, or request payload.
 * This local namespace is a data-mix-up guard, not an authorization boundary.
 * Firestore/Auth ownership checks remain authoritative.
 *
 * Each PREPARED/SUBMITTED record retains the exact request and operationId,
 * including the original createdAt/publishedAt timestamp used by idempotent
 * Firestore writes. Records are removed only after the repository confirms
 * success, so a lost response can be retried after reload using identical data.
 */
export function createFirebaseAuthScopedSlice1PendingOperationStore({
  auth,
  namespace = "demo",
  indexedDBProvider = globalThis.indexedDB,
  cryptoProvider = globalThis.crypto,
  now = () => Date.now(),
}: {
  auth: { currentUser: { uid: string } | null } | null | undefined;
  namespace?: "demo" | "production" | "correction-candidate";
  indexedDBProvider?: IDBFactory;
  cryptoProvider?: Crypto;
  now?: () => number;
}): Slice1PendingOperationStore {
  if (namespace !== "demo" && namespace !== "production" && namespace !== "correction-candidate") throw fail("SLICE1_PENDING_NAMESPACE_INVALID");
  if (!auth || typeof auth !== "object") throw new TypeError("SLICE1_PENDING_AUTH_REQUIRED");
  if (typeof indexedDBProvider?.open !== "function") throw new TypeError("SLICE1_PENDING_INDEXEDDB_UNAVAILABLE");
  if (typeof now !== "function") throw new TypeError("SLICE1_PENDING_CLOCK_REQUIRED");
  const authUid = validateAuthUid(auth.currentUser?.uid);
  const getAuthenticatedUid = () => auth.currentUser?.uid ?? null;
  assertCurrentAuthUid(authUid, getAuthenticatedUid);

  const assertNamespace=(request:Slice1PendingOperationRequest)=>{
    if((namespace==="correction-candidate")!==(["purchase.correct","purchase.anchored.create","purchase.correction-selected.create"].includes(request.kind)))throw fail("SLICE1_PENDING_NAMESPACE_INVALID");
  };
  let databasePromise: Promise<IDBDatabase> | null = null;
  function db(): Promise<IDBDatabase> {
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    if (!databasePromise) {
      databasePromise = (async () => {
        const namespaceHash = await sha256Hex(
          "BrewMap Slice 1 Pending Operation Store namespace v1\n" + authUid,
          cryptoProvider,
        );
        assertCurrentAuthUid(authUid, getAuthenticatedUid);
        return openDatabase(indexedDBProvider, DATABASE_PREFIX + (namespace==="demo"?"":namespace+"-") + namespaceHash);
      })().catch((error) => {
        databasePromise = null;
        throw error;
      });
    }
    return databasePromise;
  }

  async function get(operationId: string): Promise<Slice1PendingOperationRecord | null> {
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    validateOperationId(operationId);
    const database = await db();
    const raw = await transact<unknown | null>(database, "readonly", (store, setResult) => {
      const request = store.get(operationId);
      request.onsuccess = () => setResult(request.result || null);
    });
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    const record = raw ? await verifyRecord(raw, cryptoProvider) : null;
    if(record)assertNamespace(record.request);
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    return record;
  }

  async function prepare(
    operationIdValue: string,
    requestValue: Slice1PendingOperationRequest,
  ): Promise<{ status: "CREATED" | "EXISTING"; record: Slice1PendingOperationRecord }> {
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    const operationId = validateOperationId(operationIdValue);
    assertRequest(requestValue);
    assertNamespace(requestValue);
    if(requestValue.kind==="purchase.correct"&&requestValue.input.operationId!==operationId)throw fail("SLICE1_PENDING_OPERATION_CONFLICT");
    const request = canonicalize(requestValue) as Slice1PendingOperationRequest;
    const requestFingerprint = "sha256:" + await sha256Hex(canonicalJson(request), cryptoProvider);
    const createdAtMs = validateClock(now());
    const record: Slice1PendingOperationRecord = Object.freeze({
      recordVersion: STORE_VERSION,
      operationId,
      request,
      requestFingerprint,
      state: "PREPARED",
      createdAtMs,
      lastAttemptAtMs: null,
    });
    const database = await db();
    try {
      assertCurrentAuthUid(authUid, getAuthenticatedUid);
      await transact<void>(database, "readwrite", (store, setResult, abort) => {
        try {
          assertCurrentAuthUid(authUid, getAuthenticatedUid);
        } catch (error) {
          abort(error);
          return;
        }
        const add = store.add(record);
        add.onsuccess = () => setResult(undefined);
      });
      assertCurrentAuthUid(authUid, getAuthenticatedUid);
      return { status: "CREATED", record: deepFreeze(record) };
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== "ConstraintError") throw error;
      const existing = await get(operationId);
      if (existing && existing.requestFingerprint === requestFingerprint &&
          canonicalJson(existing.request) === canonicalJson(request)) {
        return { status: "EXISTING", record: existing };
      }
      throw fail("SLICE1_PENDING_OPERATION_CONFLICT");
    }
  }

  async function markSubmitted(
    operationId: string,
    expectedFingerprint: string,
  ): Promise<Slice1PendingOperationRecord> {
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    const existing = await get(operationId);
    if (!existing) throw fail("SLICE1_PENDING_NOT_FOUND");
    if (existing.requestFingerprint !== expectedFingerprint) throw fail("SLICE1_PENDING_RECORD_CHANGED");
    const timestamp = validateClock(now());
    const database = await db();
    const updated = await transact<Slice1PendingOperationRecord>(database, "readwrite", (store, setResult, abort) => {
      const read = store.get(operationId);
      read.onsuccess = () => {
        try {
          assertCurrentAuthUid(authUid, getAuthenticatedUid);
        } catch (error) {
          abort(error);
          return;
        }
        const current = read.result as Slice1PendingOperationRecord | undefined;
        if (!current || current.requestFingerprint !== expectedFingerprint) {
          abort(fail("SLICE1_PENDING_RECORD_CHANGED"));
          return;
        }
        const next: Slice1PendingOperationRecord = {
          ...current,
          state: "SUBMITTED",
          lastAttemptAtMs: timestamp,
        };
        const write = store.put(next);
        write.onsuccess = () => setResult(next);
      };
    });
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    return deepFreeze(updated);
  }

  async function listRecoverable(): Promise<readonly Slice1PendingOperationRecord[]> {
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    const database = await db();
    const rawRows = await transact<unknown[]>(database, "readonly", (store, setResult) => {
      const request = store.getAll();
      request.onsuccess = () => setResult(request.result || []);
    });
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    const records = await Promise.all(rawRows.map((row) => verifyRecord(row, cryptoProvider)));
    for(const record of records)assertNamespace(record.request);
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    return Object.freeze(records.sort((a, b) => a.createdAtMs - b.createdAtMs));
  }

  async function remove(operationId: string, expectedFingerprint: string): Promise<void> {
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    const database = await db();
    await transact<void>(database, "readwrite", (store, setResult, abort) => {
      const read = store.get(operationId);
      read.onsuccess = () => {
        try {
          assertCurrentAuthUid(authUid, getAuthenticatedUid);
        } catch (error) {
          abort(error);
          return;
        }
        const current = read.result as Slice1PendingOperationRecord | undefined;
        if (!current) { setResult(undefined); return; }
        if (current.requestFingerprint !== expectedFingerprint) {
          abort(fail("SLICE1_PENDING_RECORD_CHANGED"));
          return;
        }
        const request = store.delete(operationId);
        request.onsuccess = () => setResult(undefined);
      };
    });
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
  }

  async function discardPrepared(operationId: string, expectedFingerprint: string): Promise<void> {
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
    validateOperationId(operationId);
    if (typeof expectedFingerprint !== "string" || !expectedFingerprint.startsWith("sha256:")) {
      throw fail("SLICE1_PENDING_RECORD_CHANGED");
    }

    // Verify the complete record before entering the atomic state check/delete.
    const existing = await get(operationId);
    if (!existing) throw fail("SLICE1_PENDING_NOT_FOUND");
    if (existing.requestFingerprint !== expectedFingerprint) {
      throw fail("SLICE1_PENDING_RECORD_CHANGED");
    }
    if (existing.state !== "PREPARED") throw fail("SLICE1_PENDING_NOT_PREPARED");
    const expectedRequest = canonicalJson(existing.request);

    const database = await db();
    await transact<void>(database, "readwrite", (store, setResult, abort) => {
      const read = store.get(operationId);
      read.onsuccess = () => {
        try {
          assertCurrentAuthUid(authUid, getAuthenticatedUid);
        } catch (error) {
          abort(error);
          return;
        }
        const current = read.result as Slice1PendingOperationRecord | undefined;
        if (!current) {
          abort(fail("SLICE1_PENDING_NOT_FOUND"));
          return;
        }
        if (current.requestFingerprint !== expectedFingerprint) {
          abort(fail("SLICE1_PENDING_RECORD_CHANGED"));
          return;
        }
        if (current.state !== "PREPARED") {
          abort(fail("SLICE1_PENDING_NOT_PREPARED"));
          return;
        }
        if (canonicalJson(current.request) !== expectedRequest) {
          abort(fail("SLICE1_PENDING_RECORD_CHANGED"));
          return;
        }
        const request = store.delete(operationId);
        request.onsuccess = () => setResult(undefined);
      };
    });
    assertCurrentAuthUid(authUid, getAuthenticatedUid);
  }

  async function close(): Promise<void> {
    if (!databasePromise) return;
    const database = await databasePromise.catch(() => null);
    database?.close();
    databasePromise = null;
  }

  return Object.freeze({ prepare, markSubmitted, listRecoverable, remove, discardPrepared, close });
}
