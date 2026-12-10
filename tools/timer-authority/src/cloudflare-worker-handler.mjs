import { createCloudflareFirebaseAuth } from "./cloudflare-worker-auth.mjs";
import { createFirestoreRestTransactionClient } from "../../database/src/firestore-rest-transaction-client.mjs";
import { createFirestoreRestTimerPersistence } from "./firestore-rest-timer-persistence.mjs";
import { createFirestoreRestHostSessionPersistence } from "./firestore-rest-host-session-persistence.mjs";
import { createHostSessionAuthority } from "../../host-session-authority/src/host-session-authority.mjs";
import { assertBrewSessionDocumentId } from "./brew-session-document-locator.mjs";
import { validateHostOperationId } from "../../host-session-client/src/host-session-id-issuer.mjs";

const MAX_BODY_BYTES = 4096;
const MAX_HOST_CREATE_BODY_BYTES = 32 * 1024;
const ALLOWED_METHODS = new Set(["GET", "POST", "OPTIONS"]);
const COMMANDS = new Set(["START", "PAUSE", "RESUME", "STOP"]);

function jsonResponse(body, status, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });
}

function errorResponse(error, routeKind = "timer") {
  const code = error?.code || "TIMER_AUTHORITY_UNAVAILABLE";
  if (code.includes("ID_TOKEN") || code.includes("AUTHENTICATED_UID") ||
      code.includes("BEARER") || code.includes("JWT_")) {
    return jsonResponse({ status: "UNVERIFIED", error: "UNAUTHENTICATED" }, 401);
  }
  if ([
    "REQUEST_JSON_INVALID", "REQUEST_BODY_INVALID", "REQUEST_BODY_FIELDS_INVALID",
    "REQUEST_BODY_TOO_LARGE", "HOST_CREATE_BODY_INVALID", "HOST_CANCEL_BODY_INVALID",
    "HOST_CREATE_BODY_TOO_LARGE", "HOST_CANCEL_BODY_TOO_LARGE", "HOST_SESSION_INPUT_INVALID",
    "HOST_SESSION_OWNER_INJECTION_REJECTED", "HOST_CREATE_SESSION_DRAFT_INVALID",
    "BREW_SESSION_SCHEMA_VALIDATION_FAILED", "BREW_SESSION_DEVICE_REFERENCE_INVALID",
    "BREW_SESSION_DEVICE_REFERENCE_NOT_FOUND", "HOST_CREATE_PAYLOAD_NOT_JSON",
    "HOST_CREATE_PAYLOAD_NUMBER_INVALID", "HOST_CREATE_PAYLOAD_CIRCULAR",
    "HOST_CREATE_PAYLOAD_OBJECT_INVALID",
    "BREW_SESSION_ID_INVALID", "SESSION_ID_INVALID", "HOST_OPERATION_ID_INVALID",
    "HOST_CREATE_IDS_NOT_DISTINCT", "HOST_CANCEL_REASON_INVALID",
  ].includes(code)) {
    return jsonResponse({ status: "UNVERIFIED", error: "INVALID_REQUEST" }, 400);
  }
  if (code === "BREW_SESSION_NOT_FOUND") {
    return jsonResponse({ status: "UNVERIFIED", error: "SESSION_NOT_FOUND" }, 404);
  }
  if (code === "SESSION_ACCESS_DENIED" || code === "OWNER_ACTOR_MAPPING_UNVERIFIED" ||
      code === "FIRESTORE_ACCESS_DENIED") {
    return jsonResponse({ status: "UNVERIFIED", error: "ACCESS_DENIED" }, 403);
  }
  if ([
    "EXPECTED_SEQUENCE_CONFLICT", "OPERATION_ID_CONFLICT",
    "TIMER_TRANSITION_REJECTED", "HOST_CANCEL_WON", "TIMER_START_WON",
    "HOST_START_ALREADY_COMMITTED", "HOST_CANCEL_ALREADY_COMMITTED",
    "HOST_CANCEL_REJECTED", "BREW_SESSION_IDEMPOTENCY_CONFLICT",
  ].includes(code)) {
    return jsonResponse({ status: "UNVERIFIED", error: code }, 409);
  }
  if (code === "FIRESTORE_FREE_QUOTA_EXCEEDED") {
    return routeKind === "timer"
      ? jsonResponse({ status: "UNVERIFIED", error: "FREE_QUOTA_LIMIT" }, 503)
      : jsonResponse({ status: "UNVERIFIED", error: "AUTHORITY_UNAVAILABLE" }, 503);
  }
  // Internal Actor/Session proof, mapper, schema, and dependency failures
  // deliberately collapse to one public-safe response.
  return jsonResponse({ status: "UNVERIFIED", error: "AUTHORITY_UNAVAILABLE" }, 503);
}

function parseBearer(request) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(authorization);
  if (!match) {
    const error = new Error("BEARER_TOKEN_REQUIRED");
    error.code = "BEARER_TOKEN_REQUIRED";
    throw error;
  }
  return match[1];
}

function decodeSessionId(segment) {
  let sessionId;
  try { sessionId = decodeURIComponent(segment); }
  catch {
    const error = new Error("SESSION_ID_INVALID");
    error.code = "SESSION_ID_INVALID";
    throw error;
  }
  return assertBrewSessionDocumentId(sessionId, "SESSION_ID_INVALID");
}

function parseRoute(url) {
  if (url.pathname === "/v1/brew-sessions") return Object.freeze({ kind: "host-create" });
  let match = /^\/v1\/brew-sessions\/([^/]+)\/timer$/.exec(url.pathname);
  if (match) return Object.freeze({ kind: "timer", sessionId: decodeSessionId(match[1]) });
  match = /^\/v1\/brew-sessions\/([^/]+)\/cancel$/.exec(url.pathname);
  if (match) return Object.freeze({ kind: "host-cancel", sessionId: decodeSessionId(match[1]) });
  return null;
}

async function readJsonBody(request) {
  const declared = Number(request.headers.get("content-length") || "0");
  if (declared > MAX_BODY_BYTES) {
    const error = new Error("REQUEST_BODY_TOO_LARGE");
    error.code = "REQUEST_BODY_TOO_LARGE";
    throw error;
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > MAX_BODY_BYTES) {
    const error = new Error("REQUEST_BODY_TOO_LARGE");
    error.code = "REQUEST_BODY_TOO_LARGE";
    throw error;
  }
  let value;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); }
  catch {
    const error = new Error("REQUEST_JSON_INVALID");
    error.code = "REQUEST_JSON_INVALID";
    throw error;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    const error = new Error("REQUEST_BODY_INVALID");
    error.code = "REQUEST_BODY_INVALID";
    throw error;
  }
  const allowed = new Set(["command", "operationId", "expectedSequence"]);
  if (Object.keys(value).some((key) => !allowed.has(key))) {
    const error = new Error("REQUEST_BODY_FIELDS_INVALID");
    error.code = "REQUEST_BODY_FIELDS_INVALID";
    throw error;
  }
  if (!COMMANDS.has(value.command) ||
      typeof value.operationId !== "string" || !value.operationId ||
      !Number.isSafeInteger(value.expectedSequence) || value.expectedSequence < 0) {
    const error = new Error("REQUEST_BODY_FIELDS_INVALID");
    error.code = "REQUEST_BODY_FIELDS_INVALID";
    throw error;
  }
  return value;
}

function hostBodyFailure(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

async function readHostJsonBody(request, maxBytes, allowedFields, requiredFields, codePrefix) {
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") throw hostBodyFailure(codePrefix + "_BODY_INVALID");
  const declared = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw hostBodyFailure(codePrefix + "_BODY_TOO_LARGE");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw hostBodyFailure(codePrefix + "_BODY_TOO_LARGE");
  let value;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw hostBodyFailure("REQUEST_JSON_INVALID"); }
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((key) => !allowedFields.has(key)) ||
      requiredFields.some((key) => !Object.hasOwn(value, key))) {
    throw hostBodyFailure(codePrefix + "_BODY_INVALID");
  }
  return value;
}

const OWNER_IDENTITY_KEYS = new Set([
  "owner_actor_id", "ownerActorId",
  "owner_user_id", "ownerUserId",
  "owner_scope_id", "ownerScopeId",
  "actor_id", "actorId",
  "auth_uid", "authUid",
]);

function rejectNestedOwnerIdentity(value) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) rejectNestedOwnerIdentity(item);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (OWNER_IDENTITY_KEYS.has(key)) {
      throw hostBodyFailure("HOST_SESSION_OWNER_INJECTION_REJECTED");
    }
    rejectNestedOwnerIdentity(child);
  }
}

async function readHostCreateBody(request) {
  const value = await readHostJsonBody(
    request,
    MAX_HOST_CREATE_BODY_BYTES,
    new Set(["sessionId", "operationId", "sessionDraft"]),
    ["sessionId", "operationId", "sessionDraft"],
    "HOST_CREATE",
  );
  const sessionId = assertBrewSessionDocumentId(value.sessionId, "SESSION_ID_INVALID");
  let operationId;
  try { operationId = validateHostOperationId(value.operationId); }
  catch { throw hostBodyFailure("HOST_OPERATION_ID_INVALID"); }
  if (sessionId === operationId) throw hostBodyFailure("HOST_CREATE_IDS_NOT_DISTINCT");
  if (!value.sessionDraft || typeof value.sessionDraft !== "object" ||
      Array.isArray(value.sessionDraft) ||
      (Object.getPrototypeOf(value.sessionDraft) !== Object.prototype &&
       Object.getPrototypeOf(value.sessionDraft) !== null)) {
    throw hostBodyFailure("HOST_SESSION_INPUT_INVALID");
  }
  rejectNestedOwnerIdentity(value.sessionDraft);
  return Object.freeze({ sessionId, operationId, sessionDraft: value.sessionDraft });
}

async function readHostCancelBody(request) {
  const value = await readHostJsonBody(
    request,
    MAX_BODY_BYTES,
    new Set(["operationId", "reason"]),
    ["operationId"],
    "HOST_CANCEL",
  );
  let operationId;
  try { operationId = validateHostOperationId(value.operationId); }
  catch { throw hostBodyFailure("HOST_OPERATION_ID_INVALID"); }
  const reason = value.reason === undefined ? "USER_CANCELLED" : value.reason;
  // Only the existing authority default is exposed until a reason vocabulary is approved.
  if (reason !== "USER_CANCELLED") throw hostBodyFailure("HOST_CANCEL_REASON_INVALID");
  return Object.freeze({ operationId, reason });
}


/**
 * Factory for the Cloudflare Worker fetch handler.
 *
 * The verified owner/Actor identity resolver and Device Master physical
 * locator remain injected dependencies. BrewSession physical identity is not
 * injected: logical brew_session_id is its approved Firestore document ID.
 */
export function createCloudflareTimerWorkerHandler({
  createAuthorityService,
  resolveOwnerActorInTransaction,
  resolveAccountRecordScopeInTransaction,
  mapBrewSessionDraft,
  validateBrewSessionRecord,
  getDeviceMasterDocumentPath,
  createAuth = createCloudflareFirebaseAuth,
  createFirestoreClient = createFirestoreRestTransactionClient,
  createTimerPersistence = createFirestoreRestTimerPersistence,
  createHostPersistence = createFirestoreRestHostSessionPersistence,
  createHostAuthority = createHostSessionAuthority,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  now = () => Date.now(),
} = {}) {
  if (typeof createAuthorityService !== "function") {
    throw new TypeError("TIMER_AUTHORITY_SERVICE_FACTORY_REQUIRED");
  }
  if (typeof resolveOwnerActorInTransaction !== "function"&&typeof resolveAccountRecordScopeInTransaction!=="function") {
    throw new TypeError("OWNER_ACTOR_TRANSACTION_RESOLVER_REQUIRED");
  }
  for (const [name, value] of [
    ["AUTH_FACTORY", createAuth],
    ["FIRESTORE_CLIENT_FACTORY", createFirestoreClient],
    ["TIMER_PERSISTENCE_FACTORY", createTimerPersistence],
    ["HOST_PERSISTENCE_FACTORY", createHostPersistence],
    ["HOST_AUTHORITY_FACTORY", createHostAuthority],
  ]) {
    if (typeof value !== "function") throw new TypeError(name + "_REQUIRED");
  }
  let cachedAuth = null;
  let cachedConfigKey = null;

  function getAuth(env) {
    const configKey = [
      env.FIREBASE_PROJECT_ID,
      env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,
      env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,
    ].join("\u0000");
    if (!cachedAuth || cachedConfigKey !== configKey) {
      cachedAuth = createAuth({
        projectId: env.FIREBASE_PROJECT_ID,
        serviceAccountEmail: env.FIRESTORE_SERVICE_ACCOUNT_EMAIL,
        serviceAccountPrivateKey: env.FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY,
        fetchImpl,
        cryptoImpl,
        now,
      });
      cachedConfigKey = configKey;
    }
    return cachedAuth;
  }

  return async function fetchHandler(request, env) {
    let routeKind = "timer";
    try {
      if (!ALLOWED_METHODS.has(request.method)) {
        return jsonResponse({ status: "UNVERIFIED", error: "METHOD_NOT_ALLOWED" }, 405, {
          allow: "GET, POST, OPTIONS",
        });
      }

      const origin = request.headers.get("origin");
      const allowedOrigin = env.BREWMAP_ALLOWED_ORIGIN;
      if (origin && (!allowedOrigin || origin !== allowedOrigin)) {
        return jsonResponse({ status: "UNVERIFIED", error: "ORIGIN_NOT_ALLOWED" }, 403);
      }
      const corsHeaders = origin ? {
        "access-control-allow-origin": allowedOrigin,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "Authorization, Content-Type",
        "vary": "Origin",
      } : {};

      if (request.method === "OPTIONS") {
        if (!origin || !allowedOrigin) {
          return jsonResponse({ status: "UNVERIFIED", error: "CORS_NOT_CONFIGURED" }, 403);
        }
        return new Response(null, { status: 204, headers: corsHeaders });
      }

      const route = parseRoute(new URL(request.url));
      if (!route) return jsonResponse({ status: "UNVERIFIED", error: "NOT_FOUND" }, 404);
      routeKind = route.kind;
      const routeMethods = route.kind === "timer" ? new Set(["GET", "POST"]) : new Set(["POST"]);
      if (!routeMethods.has(request.method)) {
        return jsonResponse({ status: "UNVERIFIED", error: "METHOD_NOT_ALLOWED" }, 405, {
          allow: [...routeMethods].join(", ") + ", OPTIONS",
        });
      }

      const auth = getAuth(env);
      const token = parseBearer(request);
      const verified = await auth.verifyFirebaseIdToken(token);
      const client = createFirestoreClient({
        projectId: env.FIREBASE_PROJECT_ID,
        databaseId: env.FIRESTORE_DATABASE_ID || "(default)",
        getAccessToken: auth.getFirestoreAccessToken,
        fetchImpl,
        apiRoot: env.FIRESTORE_API_ROOT || undefined,
      });
      const persistence = createTimerPersistence({
        client,
        projectId: env.FIREBASE_PROJECT_ID,
        databaseId: env.FIRESTORE_DATABASE_ID || "(default)",
        getAuthenticatedUid: async () => verified.uid,
        ...(typeof resolveAccountRecordScopeInTransaction==="function"?{resolveAccountRecordScopeInTransaction}:{resolveOwnerActorInTransaction}),
        now,
        hostCancelGateIntegrationVerified: env.BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED === "true",
      });
      const service = createAuthorityService({
        getAuthenticatedOwnerId: persistence.resolveAuthenticatedOwnerId,
        persistence,
        readServerUtcMs: async () => now(),
        createEventId: async () => cryptoImpl.randomUUID(),
      });

      if (route.kind === "timer") {
        if (request.method === "GET") {
          const result = await service.readLifecycle({ sessionId: route.sessionId });
          return jsonResponse(result, 200, corsHeaders);
        }
        const body = await readJsonBody(request);
        const result = await service.commitTransition({
          sessionId: route.sessionId,
          command: body.command,
          operationId: body.operationId,
          expectedSequence: body.expectedSequence,
        });
        return jsonResponse(result, 200, corsHeaders);
      }

      if (route.kind === "host-create" &&
          (typeof mapBrewSessionDraft !== "function" ||
           typeof validateBrewSessionRecord !== "function")) {
        // The Host HTTP contract is approved, but the BrewInputSnapshot-to-plan_snapshot
        // physical mapper remains a separate DB decision. Do not invent that mapping.
        return jsonResponse({ status: "UNVERIFIED", error: "AUTHORITY_UNAVAILABLE" }, 503, corsHeaders);
      }

      const hostPersistence = createHostPersistence({
        client,
        projectId: env.FIREBASE_PROJECT_ID,
        databaseId: env.FIRESTORE_DATABASE_ID || "(default)",
        getAuthenticatedUid: async () => verified.uid,
        ...(typeof resolveAccountRecordScopeInTransaction==="function"?{resolveAccountRecordScopeInTransaction}:{resolveOwnerActorInTransaction}),
        mapBrewSessionDraft,
        validateBrewSessionRecord,
        getDeviceMasterDocumentPath,
      });
      const hostAuthority = createHostAuthority({
        persistence: hostPersistence,
        timerAuthority: service,
        readServerUtcMs: async () => now(),
      });

      if (route.kind === "host-create") {
        const body = await readHostCreateBody(request);
        const result = await hostAuthority.createBrewSession(body);
        const response = {
          status: "COMMITTED",
          sessionId: result.sessionId,
          gateStatus: result.gateStatus,
          replay: result.replay === true,
        };
        return jsonResponse(response, response.replay ? 200 : 201, corsHeaders);
      }

      const body = await readHostCancelBody(request);
      const result = await hostAuthority.cancelSession({
        sessionId: route.sessionId,
        operationId: body.operationId,
        reason: body.reason,
      });
      const committed = result.result;
      return jsonResponse({
        status: "CANCELLED",
        sessionId: result.sessionId,
        operationId: committed.operationId,
        reason: committed.reason,
        committedAtMs: committed.committedAtMs,
        replay: result.replay === true,
      }, 200, corsHeaders);
    } catch (error) {
      const response = errorResponse(error, routeKind);
      return new Response(response.body, {
        status: response.status,
        headers: new Headers([
          ...response.headers,
          ...(request.headers.get("origin") ? [["vary", "Origin"]] : []),
        ]),
      });
    }
  };
}
