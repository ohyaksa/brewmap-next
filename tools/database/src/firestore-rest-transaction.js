const DEFAULT_API_BASE = "https://firestore.googleapis.com/v1";
const ABORTED = "ABORTED";

function requiredString(value, label) {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value) {
    throw new TypeError(label + " must be a non-empty, unpadded string");
  }
  return value;
}

function safePathSegment(value, label) {
  requiredString(value, label);
  if (value.includes("/") || value === "." || value === "..") {
    throw new TypeError(label + " must be one Firestore path segment");
  }
  return encodeURIComponent(value);
}

export class FirestoreRestError extends Error {
  constructor({ code, status, message }) {
    super(message || "Firestore REST request failed");
    this.name = "FirestoreRestError";
    this.code = code || "FIRESTORE_REST_ERROR";
    this.httpStatus = status || 0;
  }
}

export function createFirestoreRestTransactionClient({
  projectId,
  databaseId = "(default)",
  getAccessToken,
  fetchImpl = globalThis.fetch,
  apiBase = DEFAULT_API_BASE,
  maxAttempts = 3,
}) {
  requiredString(projectId, "projectId");
  requiredString(databaseId, "databaseId");
  if (typeof getAccessToken !== "function") throw new TypeError("getAccessToken function is required");
  if (typeof fetchImpl !== "function") throw new TypeError("fetch implementation is required");
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
    throw new RangeError("maxAttempts must be an integer from 1 to 5");
  }

  const databaseName = "projects/" + encodeURIComponent(projectId) +
    "/databases/" + encodeURIComponent(databaseId);
  const documentsUrl = apiBase.replace(/\/$/, "") + "/v1/" + databaseName + "/documents";

  async function request(path, { method = "POST", body, accessToken } = {}) {
    const token = accessToken || await getAccessToken();
    if (typeof token !== "string" || !token) throw new FirestoreRestError({
      code: "FIRESTORE_ACCESS_TOKEN_UNAVAILABLE",
      message: "Firestore server OAuth token is unavailable",
    });
    const response = await fetchImpl(apiBase.replace(/\/$/, "") + "/v1/" + path, {
      method,
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let payload = null;
    if (text) {
      try { payload = JSON.parse(text); }
      catch { throw new FirestoreRestError({
        code: "FIRESTORE_RESPONSE_INVALID",
        status: response.status,
        message: "Firestore returned a non-JSON response",
      }); }
    }
    if (!response.ok) {
      const error = payload?.error || {};
      throw new FirestoreRestError({
        code: error.status || error.message || "FIRESTORE_HTTP_" + response.status,
        status: response.status,
        message: error.message || "Firestore REST request failed",
      });
    }
    return payload;
  }

  async function beginTransaction() {
    const result = await request(databaseName + "/documents:beginTransaction", {
      body: { options: { readWrite: {} } },
    });
    if (typeof result?.transaction !== "string" || !result.transaction) {
      throw new FirestoreRestError({ code: "FIRESTORE_TRANSACTION_ID_MISSING" });
    }
    return result.transaction;
  }

  async function rollback(transaction) {
    if (typeof transaction !== "string" || !transaction) return;
    await request(databaseName + "/documents:rollback", {
      body: { transaction },
    });
  }

  async function runOnce(work) {
    const transaction = await beginTransaction();
    let writesStarted = false;
    let closed = false;
    const writes = [];

    function assertReadable() {
      if (closed) throw new Error("FIRESTORE_TRANSACTION_CLOSED");
      if (writesStarted) throw new Error("FIRESTORE_TRANSACTION_READ_AFTER_WRITE");
    }
    function assertWritable() {
      if (closed) throw new Error("FIRESTORE_TRANSACTION_CLOSED");
      writesStarted = true;
    }

    const tx = Object.freeze({
      async getDocument(documentPath) {
        assertReadable();
        requiredString(documentPath, "documentPath");
        const url = documentsUrl + "/" + documentPath.split("/").map((part) => safePathSegment(part, "documentPath segment")).join("/");
        const query = new URLSearchParams({ transaction });
        return request(url.slice(apiBase.replace(/\/$/, "").length + 4) + "?" + query.toString(), {
          method: "GET",
        }).catch((error) => {
          if (error.httpStatus === 404) return null;
          throw error;
        });
      },
      async runQuery(parentPath, structuredQuery) {
        assertReadable();
        requiredString(parentPath, "parentPath");
        if (!structuredQuery || typeof structuredQuery !== "object" || Array.isArray(structuredQuery)) {
          throw new TypeError("structuredQuery object is required");
        }
        const parent = parentPath.split("/").map((part) => safePathSegment(part, "parentPath segment")).join("/");
        return request(parent + ":runQuery", {
          body: { structuredQuery, transaction },
        });
      },
      create(documentPath, fields) {
        assertWritable();
        requiredString(documentPath, "documentPath");
        if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new TypeError("Firestore fields map required");
        writes.push({
          update: { name: documentsUrl + "/" + documentPath.split("/").map((part) => safePathSegment(part, "documentPath segment")).join("/"), fields },
          currentDocument: { exists: false },
        });
      },
      update(documentPath, fields, updateMask) {
        assertWritable();
        requiredString(documentPath, "documentPath");
        if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new TypeError("Firestore fields map required");
        const write = {
          update: { name: documentsUrl + "/" + documentPath.split("/").map((part) => safePathSegment(part, "documentPath segment")).join("/"), fields },
          currentDocument: { exists: true },
        };
        if (Array.isArray(updateMask) && updateMask.length) {
          write.updateMask = { fieldPaths: updateMask.map((field) => requiredString(field, "updateMask field")) };
        }
        writes.push(write);
      },
      delete(documentPath, exists = true) {
        assertWritable();
        requiredString(documentPath, "documentPath");
        const name = documentsUrl + "/" + documentPath.split("/").map((part) => safePathSegment(part, "documentPath segment")).join("/");
        writes.push({ delete: name, ...(exists === null ? {} : { currentDocument: { exists } }) });
      },
      get stagedWriteCount() { return writes.length; },
    });

    try {
      const result = await work(tx, { transaction });
      if (closed) throw new Error("FIRESTORE_TRANSACTION_CLOSED");
      closed = true;
      if (writes.length === 0) {
        await rollback(transaction).catch(() => {});
        return result;
      }
      const committed = await request(databaseName + "/documents:commit", {
        body: { writes, transaction },
      });
      return Object.freeze({ result, commitTime: committed?.commitTime ?? null });
    } catch (error) {
      closed = true;
      await rollback(transaction).catch(() => {});
      throw error;
    }
  }

  return Object.freeze({
    async runReadWriteTransaction(work) {
      if (typeof work !== "function") throw new TypeError("transaction callback is required");
      let lastError;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          return await runOnce(work);
        } catch (error) {
          lastError = error;
          if (error?.code !== ABORTED || attempt === maxAttempts) throw error;
          // A retry starts a new transaction and reruns every read and callback.
          // Callers must obtain a fresh trusted UTC value inside the callback.
        }
      }
      throw lastError;
    },
  });
}
