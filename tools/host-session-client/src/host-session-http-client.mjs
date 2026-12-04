import { validateFirestoreDocumentId, validateHostOperationId } from "./host-session-id-issuer.mjs";

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function plainRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

const OWNER_IDENTITY_KEYS = new Set([
  "owner_actor_id", "ownerActorId",
  "owner_user_id", "ownerUserId",
  "owner_scope_id", "ownerScopeId",
  "actor_id", "actorId",
  "auth_uid", "authUid",
]);

function rejectOwnerIdentity(value) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) rejectOwnerIdentity(item);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (OWNER_IDENTITY_KEYS.has(key)) throw fail("HOST_SESSION_OWNER_INJECTION_REJECTED");
    rejectOwnerIdentity(child);
  }
}

function normalizeBaseUrl(value) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value !== value.trim()) {
    throw new TypeError("HOST_HTTP_BASE_URL_INVALID");
  }
  const withoutTrailingSlash = value.replace(/\/+$/, "");
  if (withoutTrailingSlash.startsWith("/")) return withoutTrailingSlash;
  let parsed;
  try { parsed = new URL(withoutTrailingSlash); }
  catch { throw new TypeError("HOST_HTTP_BASE_URL_INVALID"); }
  if (!["http:", "https:"].includes(parsed.protocol) ||
      parsed.username || parsed.password || parsed.hash) {
    throw new TypeError("HOST_HTTP_BASE_URL_INVALID");
  }
  return withoutTrailingSlash;
}

async function parseResponse(response) {
  let body;
  try { body = await response.json(); }
  catch { throw fail("HOST_HTTP_RESPONSE_INVALID"); }
  if (!plainRecord(body)) throw fail("HOST_HTTP_RESPONSE_INVALID");
  if (!response.ok) {
    const error = fail(
      typeof body.error === "string" ? body.error : "HOST_HTTP_REQUEST_FAILED"
    );
    error.httpStatus = response.status;
    throw error;
  }
  return body;
}

/**
 * Browser client for the approved HostSession HTTP routes.
 * It never retries or generates IDs: retry identity belongs to the durable
 * pending-operation coordinator and must remain unchanged after uncertainty.
 */
export function createHostSessionHttpClient({
  baseUrl = "",
  getIdToken,
  fetchImpl = globalThis.fetch,
} = {}) {
  const base = normalizeBaseUrl(baseUrl);
  if (typeof getIdToken !== "function") throw new TypeError("HOST_HTTP_ID_TOKEN_PROVIDER_REQUIRED");
  if (typeof fetchImpl !== "function") throw new TypeError("HOST_HTTP_FETCH_REQUIRED");

  async function post(path, payload) {
    if (!plainRecord(payload)) throw fail("HOST_HTTP_PAYLOAD_INVALID");
    const idToken = await getIdToken();
    if (typeof idToken !== "string" || !idToken.trim()) throw fail("UNAUTHENTICATED");
    const response = await fetchImpl(base + path, {
      method: "POST",
      headers: {
        authorization: "Bearer " + idToken,
        "content-type": "application/json",
        accept: "application/json",
      },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      body: JSON.stringify(payload),
    });
    return parseResponse(response);
  }

  async function createBrewSession(payload) {
    if (!plainRecord(payload) ||
        Object.keys(payload).length !== 3 ||
        !Object.hasOwn(payload, "sessionId") ||
        !Object.hasOwn(payload, "operationId") ||
        !Object.hasOwn(payload, "sessionDraft") ||
        !plainRecord(payload.sessionDraft)) {
      throw fail("HOST_CREATE_INPUT_INVALID");
    }
    try {
      validateFirestoreDocumentId(payload.sessionId);
      validateHostOperationId(payload.operationId);
      if (payload.sessionId === payload.operationId) throw new Error("HOST_CREATE_IDS_NOT_DISTINCT");
    } catch { throw fail("HOST_CREATE_INPUT_INVALID"); }
    rejectOwnerIdentity(payload.sessionDraft);
    const result = await post("/v1/brew-sessions", payload);
    if (result.status !== "COMMITTED" ||
        result.sessionId !== payload.sessionId ||
        !["OPEN", "START_COMMITTED", "CANCEL_COMMITTED"].includes(result.gateStatus) ||
        typeof result.replay !== "boolean") {
      throw fail("HOST_CREATE_RESPONSE_UNVERIFIED");
    }
    return Object.freeze({
      status: result.status,
      sessionId: result.sessionId,
      gateStatus: result.gateStatus,
      replay: result.replay,
    });
  }

  async function cancelSession({ sessionId, operationId, reason = "USER_CANCELLED" } = {}) {
    if (reason !== "USER_CANCELLED") throw fail("HOST_CANCEL_INPUT_INVALID");
    try {
      validateFirestoreDocumentId(sessionId);
      validateHostOperationId(operationId);
    } catch { throw fail("HOST_CANCEL_INPUT_INVALID"); }
    const result = await post(
      "/v1/brew-sessions/" + encodeURIComponent(sessionId) + "/cancel",
      { operationId, reason },
    );
    if (result.status !== "CANCELLED" || result.sessionId !== sessionId ||
        result.operationId !== operationId || result.reason !== reason ||
        !Number.isSafeInteger(result.committedAtMs) || result.committedAtMs < 0 ||
        typeof result.replay !== "boolean") {
      throw fail("HOST_CANCEL_RESPONSE_UNVERIFIED");
    }
    return Object.freeze({
      status: result.status,
      sessionId,
      operationId,
      reason,
      committedAtMs: result.committedAtMs,
      replay: result.replay,
    });
  }

  return Object.freeze({ createBrewSession, cancelSession });
}
