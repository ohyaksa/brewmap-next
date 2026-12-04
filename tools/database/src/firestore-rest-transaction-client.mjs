const DEFAULT_API_ROOT = "https://firestore.googleapis.com/v1";
const RETRYABLE_TRANSACTION_STATUSES = new Set(["ABORTED", "FAILED_PRECONDITION"]);
const MAX_TRANSACTION_ATTEMPTS = 3;

function requiredText(value, label) {
  if (typeof value !== "string" || !value.trim() || value.trim() !== value) {
    throw new TypeError(label + "_REQUIRED");
  }
  return value;
}

function encodePathSegments(path) {
  requiredText(path, "FIRESTORE_DOCUMENT_PATH");
  const segments = path.split("/");
  if (segments.some((part) => !part || part === "." || part === "..")) {
    throw new TypeError("FIRESTORE_DOCUMENT_PATH_INVALID");
  }
  return segments.map(encodeURIComponent).join("/");
}

function normalizeFirestoreError(status, payload) {
  const apiStatus = payload?.error?.status || "UNKNOWN";
  const message = payload?.error?.message || "Firestore REST request failed";
  const error = new Error("FIRESTORE_REST_" + apiStatus + ": " + message);
  error.name = "FirestoreRestError";
  error.httpStatus = status;
  error.status = apiStatus;
  error.code = apiStatus === "RESOURCE_EXHAUSTED" ? "FIRESTORE_FREE_QUOTA_EXCEEDED"
    : apiStatus === "ABORTED" ? "FIRESTORE_TRANSACTION_ABORTED"
    : apiStatus === "PERMISSION_DENIED" || apiStatus === "UNAUTHENTICATED" ? "FIRESTORE_ACCESS_DENIED"
    : apiStatus === "NOT_FOUND" ? "FIRESTORE_DOCUMENT_NOT_FOUND"
    : "FIRESTORE_REST_FAILURE";
  return error;
}

export function createFirestoreRestTransactionClient({
  projectId,
  databaseId = "(default)",
  getAccessToken,
  fetchImpl = globalThis.fetch,
  apiRoot = DEFAULT_API_ROOT,
  maxAttempts = MAX_TRANSACTION_ATTEMPTS,
} = {}) {
  requiredText(projectId, "FIRESTORE_PROJECT_ID");
  requiredText(databaseId, "FIRESTORE_DATABASE_ID");
  if (typeof getAccessToken !== "function") throw new TypeError("FIRESTORE_ACCESS_TOKEN_PROVIDER_REQUIRED");
  if (typeof fetchImpl !== "function") throw new TypeError("FETCH_IMPLEMENTATION_REQUIRED");
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
    throw new RangeError("FIRESTORE_TRANSACTION_ATTEMPTS_INVALID");
  }

  const base = apiRoot.replace(/\/$/, "") +
    "/projects/" + encodeURIComponent(projectId) +
    "/databases/" + encodeURIComponent(databaseId) + "/documents";

  async function request(url, { method = "GET", body, accessToken } = {}) {
    const token = accessToken || await getAccessToken();
    requiredText(token, "FIRESTORE_OAUTH_ACCESS_TOKEN");
    const response = await fetchImpl(url, {
      method,
      headers: {
        authorization: "Bearer " + token,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    let payload = null;
    const raw = await response.text();
    if (raw) {
      try { payload = JSON.parse(raw); }
      catch { throw new Error("FIRESTORE_REST_RESPONSE_NOT_JSON"); }
    }
    if (!response.ok) throw normalizeFirestoreError(response.status, payload);
    return payload;
  }

  async function beginTransaction() {
    const payload = await request(base + ":beginTransaction", {
      method: "POST",
      body: { options: { readWrite: {} } },
    });
    if (typeof payload?.transaction !== "string" || !payload.transaction) {
      throw new Error("FIRESTORE_TRANSACTION_ID_MISSING");
    }
    return payload.transaction;
  }

  async function getDocument({ documentPath, transaction }) {
    requiredText(transaction, "FIRESTORE_TRANSACTION_ID");
    requiredText(documentPath, "FIRESTORE_DOCUMENT_PATH");
    const segments = documentPath.split("/");
    if (segments.some((part) => !part || part === "." || part === "..")) {
      throw new TypeError("FIRESTORE_DOCUMENT_PATH_INVALID");
    }
    const documentName = "projects/" + projectId + "/databases/" + databaseId +
      "/documents/" + segments.join("/");
    // Firestore REST GetDocument does not accept a transaction selector.
    // BatchGetDocuments is the REST read method that supports an existing
    // read-write transaction, so every point read participates in the same
    // transaction snapshot as runQuery and commit.
    const payload = await request(base + ":batchGet", {
      method: "POST",
      body: { documents: [documentName], transaction },
    });
    const entries = Array.isArray(payload) ? payload : [payload];
    for (const entry of entries) {
      if (entry?.found) return entry.found;
      if (entry?.missing === documentName) return null;
    }
    throw new Error("FIRESTORE_BATCH_GET_RESPONSE_INVALID");
  }

  async function runQuery({ parentDocumentPath, collectionId, structuredQuery, transaction }) {
    requiredText(transaction, "FIRESTORE_TRANSACTION_ID");
    requiredText(collectionId, "FIRESTORE_COLLECTION_ID");
    const parent = parentDocumentPath
      ? "/" + encodePathSegments(parentDocumentPath)
      : "";
    const url = base + parent + ":runQuery";
    const query = structuredQuery && typeof structuredQuery === "object"
      ? structuredQuery
      : { from: [{ collectionId }] };
    if (!Array.isArray(query.from) || query.from.length !== 1 ||
        query.from[0]?.collectionId !== collectionId) {
      throw new TypeError("FIRESTORE_QUERY_COLLECTION_SCOPE_INVALID");
    }
    const payload = await request(url, {
      method: "POST",
      body: { structuredQuery: query, transaction },
    });
    if (!Array.isArray(payload)) throw new Error("FIRESTORE_QUERY_RESPONSE_INVALID");
    return payload.filter((entry) => entry && entry.document).map((entry) => entry.document);
  }

  async function commit({ transaction, writes }) {
    requiredText(transaction, "FIRESTORE_TRANSACTION_ID");
    if (!Array.isArray(writes)) throw new TypeError("FIRESTORE_WRITES_ARRAY_REQUIRED");
    if (writes.length === 0) throw new TypeError("EMPTY_TRANSACTION_COMMIT_REJECTED");
    return request(base + ":commit", {
      method: "POST",
      body: { transaction, writes },
    });
  }

  async function rollback({ transaction }) {
    requiredText(transaction, "FIRESTORE_TRANSACTION_ID");
    return request(base + ":rollback", {
      method: "POST",
      body: { transaction },
    });
  }

  async function runTransaction(work, { attempts = maxAttempts } = {}) {
    if (typeof work !== "function") throw new TypeError("TRANSACTION_WORK_REQUIRED");
    if (!Number.isSafeInteger(attempts) || attempts < 1 || attempts > maxAttempts) {
      throw new RangeError("FIRESTORE_TRANSACTION_ATTEMPTS_INVALID");
    }

    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const transaction = await beginTransaction();
      const writes = [];
      let writesStarted = false;
      let finished = false;

      const tx = Object.freeze({
        transactionId: transaction,
        attempt,
        async getDocument(input) {
          if (writesStarted) throw new Error("FIRESTORE_TRANSACTION_READ_AFTER_WRITE");
          return getDocument({ ...input, transaction });
        },
        async runQuery(input) {
          if (writesStarted) throw new Error("FIRESTORE_TRANSACTION_READ_AFTER_WRITE");
          return runQuery({ ...input, transaction });
        },
        stageWrite(write) {
          if (!write || typeof write !== "object" || Array.isArray(write)) {
            throw new TypeError("FIRESTORE_WRITE_OBJECT_REQUIRED");
          }
          writesStarted = true;
          writes.push(write);
          return writes.length;
        },
      });

      try {
        const result = await work(tx);
        if (writes.length) {
          const committed = await commit({ transaction, writes });
          finished = true;
          return Object.freeze({ result, commit: committed, attempts: attempt });
        }
        await rollback({ transaction });
        finished = true;
        return Object.freeze({ result, commit: null, attempts: attempt });
      } catch (error) {
        lastError = error;
        if (!finished) {
          try { await rollback({ transaction }); } catch { /* original outcome remains authoritative */ }
        }
        if (!RETRYABLE_TRANSACTION_STATUSES.has(error?.status) || attempt === attempts) {
          throw error;
        }
        // The callback is rerun with a new transaction ID. It must reread all
        // state and sample server UTC again; no attempt-local data is reused.
      }
    }
    throw lastError || new Error("FIRESTORE_TRANSACTION_FAILED");
  }

  return Object.freeze({
    beginTransaction,
    getDocument,
    runQuery,
    commit,
    rollback,
    runTransaction,
  });
}

export function encodeFirestoreSequenceKey(sequence) {
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new RangeError("TIMER_SEQUENCE_INVALID");
  }
  return "s" + String(sequence).padStart(16, "0");
}

export function encodeFirestoreOperationKey(operationId) {
  requiredText(operationId, "TIMER_OPERATION_ID");
  const bytes = new TextEncoder().encode(operationId);
  if (bytes.length > 1100) throw new RangeError("TIMER_OPERATION_ID_TOO_LONG");
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return "op1_" + encoded;
}
