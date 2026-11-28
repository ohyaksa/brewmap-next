import { createCloudflareFirebaseAuth } from "./cloudflare-worker-auth.mjs";
import { createFirestoreRestTransactionClient } from "../../database/src/firestore-rest-transaction-client.mjs";
import { createFirestoreRestTimerPersistence } from "./firestore-rest-timer-persistence.mjs";

const MAX_BODY_BYTES = 4096;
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

function errorResponse(error) {
  const code = error?.code || "TIMER_AUTHORITY_UNAVAILABLE";
  if (code.includes("ID_TOKEN") || code.includes("AUTHENTICATED_UID") ||
      code.includes("BEARER") || code.includes("JWT_")) {
    return jsonResponse({ status: "UNVERIFIED", error: "UNAUTHENTICATED" }, 401);
  }
  if (code === "SESSION_ACCESS_DENIED" || code === "OWNER_ACTOR_MAPPING_UNVERIFIED" ||
      code === "FIRESTORE_ACCESS_DENIED") {
    return jsonResponse({ status: "UNVERIFIED", error: "ACCESS_DENIED" }, 403);
  }
  if (code === "EXPECTED_SEQUENCE_CONFLICT" || code === "OPERATION_ID_CONFLICT" ||
      code === "TIMER_TRANSITION_REJECTED" || code === "HOST_CANCEL_WON" ||
      code === "TIMER_START_WON" || code === "HOST_START_ALREADY_COMMITTED" ||
      code === "HOST_CANCEL_ALREADY_COMMITTED") {
    return jsonResponse({ status: "UNVERIFIED", error: code }, 409);
  }
  if (code === "FIRESTORE_FREE_QUOTA_EXCEEDED") {
    return jsonResponse({ status: "UNVERIFIED", error: "FREE_QUOTA_LIMIT" }, 503);
  }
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

function parseRoute(url) {
  const match = /^\/v1\/brew-sessions\/([^/]+)\/timer$/.exec(url.pathname);
  if (!match) return null;
  let sessionId;
  try { sessionId = decodeURIComponent(match[1]); }
  catch {
    const error = new Error("SESSION_ID_ENCODING_INVALID");
    error.code = "SESSION_ID_ENCODING_INVALID";
    throw error;
  }
  if (!sessionId || sessionId.includes("/")) {
    const error = new Error("SESSION_ID_INVALID");
    error.code = "SESSION_ID_INVALID";
    throw error;
  }
  return sessionId;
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

/**
 * Factory for the Cloudflare Worker fetch handler.
 *
 * The verified Actor resolver is intentionally an injected dependency. The
 * repository still needs source-verified physical locators for Crosswalk,
 * USER_ACCOUNT and Actor; without that resolver, callers cannot construct an
 * active Worker and Timer writes remain fail-closed.
 */
export function createCloudflareTimerWorkerHandler({
  createAuthorityService,
  resolveOwnerActorInTransaction,
  resolveBrewSessionDocumentIdInTransaction,
  fetchImpl = globalThis.fetch,
  cryptoImpl = globalThis.crypto,
  now = () => Date.now(),
} = {}) {
  if (typeof createAuthorityService !== "function") {
    throw new TypeError("TIMER_AUTHORITY_SERVICE_FACTORY_REQUIRED");
  }
  if (typeof resolveOwnerActorInTransaction !== "function") {
    throw new TypeError("OWNER_ACTOR_TRANSACTION_RESOLVER_REQUIRED");
  }
  if (typeof resolveBrewSessionDocumentIdInTransaction !== "function") {
    throw new TypeError("BREW_SESSION_DOCUMENT_LOCATOR_REQUIRED");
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
      cachedAuth = createCloudflareFirebaseAuth({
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

      const sessionId = parseRoute(new URL(request.url));
      if (!sessionId) return jsonResponse({ status: "UNVERIFIED", error: "NOT_FOUND" }, 404);

      const auth = getAuth(env);
      const token = parseBearer(request);
      const verified = await auth.verifyFirebaseIdToken(token);
      const client = createFirestoreRestTransactionClient({
        projectId: env.FIREBASE_PROJECT_ID,
        databaseId: env.FIRESTORE_DATABASE_ID || "(default)",
        getAccessToken: auth.getFirestoreAccessToken,
        fetchImpl,
        apiRoot: env.FIRESTORE_API_ROOT || undefined,
      });
      const persistence = createFirestoreRestTimerPersistence({
        client,
        projectId: env.FIREBASE_PROJECT_ID,
        databaseId: env.FIRESTORE_DATABASE_ID || "(default)",
        getAuthenticatedUid: async () => verified.uid,
        resolveOwnerActorInTransaction,
        resolveBrewSessionDocumentIdInTransaction,
        now,
        // Default false in all environments; only a verified Host Cancel writer
        // integration may enable Timer START.
        hostCancelGateIntegrationVerified: env.BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED === "true",
      });
      // 03_4 supplies its existing Timer Authority Service factory at the
      // integration boundary. This 02 branch does not vendor or fork 03_4 code.
      const service = createAuthorityService({
        getAuthenticatedOwnerId: persistence.resolveAuthenticatedOwnerId,
        persistence,
        readServerUtcMs: async () => now(),
        createEventId: async () => cryptoImpl.randomUUID(),
      });

      if (request.method === "GET") {
        const result = await service.readLifecycle({ sessionId });
        return jsonResponse(result, 200, corsHeaders);
      }

      const body = await readJsonBody(request);
      const result = await service.commitTransition({
        sessionId,
        command: body.command,
        operationId: body.operationId,
        expectedSequence: body.expectedSequence,
      });
      return jsonResponse(result, 200, corsHeaders);
    } catch (error) {
      const response = errorResponse(error);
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
