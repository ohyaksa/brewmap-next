import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { createSchemaValidator } from "../../tools/database/src/schema-validator.js";
import { BM_SDB_BREW_SESSION_ITEM_V1_1_0_GZIP_BASE64 } from "../../tools/database/src/bm-sdb-brew-session-item-v1.1.0.mjs";
import { createBrewSessionDraftMapper } from "../../tools/timer-authority/src/brew-session-mapper.mjs";
import { createCloudflareTimerWorkerHandler } from "../../tools/timer-authority/src/cloudflare-worker-handler.mjs";
import { createTimerAuthorityService } from "../../tools/timer-authority/src/timer-authority-service.mjs";
import { createFirestoreRestTransactionClient } from "../../tools/database/src/firestore-rest-transaction-client.mjs";
import { createFirestoreRestHostSessionGateTransactionPort } from "../../tools/timer-authority/src/firestore-rest-timer-persistence.mjs";

const PROJECT_ID = "demo-brewmap-next";
const EMULATOR_ROOT = "http://127.0.0.1:8080";
const DATABASE_ID = "(default)";
const nowMs = 1_800_000_000_000;
const DEVICE_ID = "DEV-BLUE-BOTTLE-DRIPPER";
// Explicit test-only locator. It is not an approved Production Device Master path.
const DEVICE_MASTER_TEST_PATH = (deviceId) => "brewing_devices/" + deviceId;
const brewSessionItemSchema = JSON.parse(
  gunzipSync(Buffer.from(BM_SDB_BREW_SESSION_ITEM_V1_1_0_GZIP_BASE64, "base64")).toString("utf8")
);
const validateOfficialBrewSessionRecord = createSchemaValidator(brewSessionItemSchema);

function decodeFirestoreValue(value) {
  if (Object.hasOwn(value, "stringValue")) return value.stringValue;
  if (Object.hasOwn(value, "integerValue")) return Number(value.integerValue);
  if (Object.hasOwn(value, "doubleValue")) return Number(value.doubleValue);
  if (Object.hasOwn(value, "booleanValue")) return value.booleanValue;
  if (Object.hasOwn(value, "nullValue")) return null;
  if (Object.hasOwn(value, "arrayValue")) return (value.arrayValue.values || []).map(decodeFirestoreValue);
  if (Object.hasOwn(value, "mapValue")) {
    return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, decodeFirestoreValue(item)]));
  }
  throw new Error("EMULATOR_TEST_VALUE_UNSUPPORTED");
}

function b64url(bytes) { return Buffer.from(bytes).toString("base64url"); }
function der(tag, body) {
  const bytes = Buffer.from(body);
  if (bytes.length < 128) return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
  const parts = [];
  let length = bytes.length;
  while (length > 0) { parts.unshift(length & 255); length >>>= 8; }
  return Buffer.concat([Buffer.from([tag, 0x80 | parts.length, ...parts]), bytes]);
}
function certFixture() {
  const oid = der(0x06, Buffer.from([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01]));
  const algorithm = der(0x30, oid);
  const publicKeyBits = der(0x03, Buffer.from([0x00, 0x01, 0x02, 0x03]));
  const spki = der(0x30, Buffer.concat([algorithm, publicKeyBits]));
  const emptySequence = der(0x30, Buffer.alloc(0));
  const serial = der(0x02, Buffer.from([0x01]));
  const tbs = der(0x30, Buffer.concat([serial, algorithm, emptySequence, emptySequence, emptySequence, spki]));
  const signature = der(0x03, Buffer.from([0x00, 0x01]));
  const certificate = der(0x30, Buffer.concat([tbs, algorithm, signature]));
  return "-----BEGIN CERTIFICATE-----\n" +
    certificate.toString("base64").match(/.{1,64}/g).join("\n") +
    "\n-----END CERTIFICATE-----";
}

const cryptoMock = {
  subtle: {
    async importKey() { return { testKey: true }; },
    async verify() { return true; },
    async sign() { return Uint8Array.from([7, 8, 9]).buffer; },
  },
  randomUUID,
};

function makeIdToken() {
  const header = b64url(Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-kid" })));
  const payload = b64url(Buffer.from(JSON.stringify({
    aud: PROJECT_ID,
    iss: "https://securetoken.google.com/" + PROJECT_ID,
    sub: "auth-user-1",
    exp: Math.floor(nowMs / 1000) + 3600,
    iat: Math.floor(nowMs / 1000),
    auth_time: Math.floor(nowMs / 1000) - 30,
  })));
  return header + "." + payload + "." + b64url(Buffer.from([1, 2, 3]));
}

async function emulatorFetch(url, init = {}) {
  const urlText = String(url);
  if (urlText.includes("/robot/v1/metadata/x509/")) {
    return new Response(JSON.stringify({ "test-kid": certFixture() }), {
      status: 200,
      headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
    });
  }
  if (urlText === "https://oauth2.googleapis.com/token") {
    return new Response(JSON.stringify({ access_token: "owner", expires_in: 3600 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }
  const headers = new Headers(init.headers || {});
  headers.set("authorization", "Bearer owner");
  // Firestore calls in this suite must never reach the production Google API.
  const parsed = new URL(urlText);
  let emulatorUrl;
  if (parsed.origin === new URL(EMULATOR_ROOT).origin) {
    // The Worker test can target the Emulator directly through apiRoot.
    emulatorUrl = urlText;
  } else if (parsed.origin === "https://firestore.googleapis.com") {
    // If the default production endpoint is used, redirect it into the local
    // Emulator. No request may leave this test for production Firestore.
    emulatorUrl = EMULATOR_ROOT + parsed.pathname + parsed.search;
  } else {
    throw new Error("NON_EMULATOR_FIRESTORE_REQUEST_BLOCKED:" + parsed.origin);
  }
  const response = await fetch(emulatorUrl, { ...init, headers });
  if (!response.ok) {
    console.error("EMULATOR_REST_FAILURE", init.method || "GET", urlText, response.status, await response.clone().text());
  }
  return response;
}

const docsRoot = EMULATOR_ROOT + "/v1/projects/" + PROJECT_ID +
  "/databases/" + DATABASE_ID + "/documents";
const clearUrl = EMULATOR_ROOT + "/emulator/v1/projects/" + PROJECT_ID +
  "/databases/" + DATABASE_ID + "/documents";

async function clearDatabase() {
  const response = await fetch(clearUrl, { method: "DELETE" });
  if (!response.ok) throw new Error("EMULATOR_CLEAR_FAILED:" + response.status + ":" + await response.text());
}
function createEmulatorRestClient() {
  return createFirestoreRestTransactionClient({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    getAccessToken: async () => "owner",
    fetchImpl: emulatorFetch,
    apiRoot: EMULATOR_ROOT + "/v1",
  });
}
const hostGatePort = createFirestoreRestHostSessionGateTransactionPort({
  projectId: PROJECT_ID,
  databaseId: DATABASE_ID,
});

async function seedDevice() {
  const client = createEmulatorRestClient();
  const devicePath = DEVICE_MASTER_TEST_PATH(DEVICE_ID);
  await client.runTransaction(async (transaction) => {
    const existing = await transaction.getDocument({ documentPath: devicePath });
    if (existing) {
      if (existing.fields?.device_id?.stringValue !== DEVICE_ID) {
        throw new Error("WORKER_EMULATOR_DEVICE_FIXTURE_MISMATCH");
      }
      return;
    }
    transaction.stageWrite({
      update: {
        name: "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID + "/documents/" + devicePath,
        fields: { device_id: { stringValue: DEVICE_ID } },
      },
      currentDocument: { exists: false },
    });
  });
}

async function seedSession(sessionId, ownerActorId = "actor-1") {
  await seedDevice();
  const client = createEmulatorRestClient();
  const sessionPath = "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID +
    "/documents/brew_sessions/" + sessionId;
  // BrewSession and its initial OPEN Gate are staged in one caller-owned
  // Firestore REST transaction, as required by the Host creation boundary.
  await client.runTransaction(async (transaction) => {
    const actorPath = "actors/" + ownerActorId;
    const existingActor = await transaction.getDocument({ documentPath: actorPath });
    if (!existingActor) {
      transaction.stageWrite({
        update: {
          name: "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID +
            "/documents/" + actorPath,
          fields: {
            actor_id: { stringValue: ownerActorId },
            actor_type: { stringValue: "person" },
            display_name: { stringValue: "Worker Emulator Actor" },
            status: { stringValue: "active" },
            created_at: { timestampValue: new Date(nowMs).toISOString() },
          },
        },
        currentDocument: { exists: false },
      });
    } else if (
      existingActor.name.split("/documents/").at(-1) !== actorPath ||
      existingActor.fields?.actor_id?.stringValue !== ownerActorId ||
      existingActor.fields?.status?.stringValue !== "active"
    ) {
      throw new Error("WORKER_EMULATOR_ACTOR_FIXTURE_MISMATCH");
    }
    transaction.stageWrite({
      update: {
        name: sessionPath,
        fields: {
          brew_session_id: { stringValue: sessionId },
          owner_actor_id: { stringValue: ownerActorId },
          brew_type: { stringValue: "single" },
          device_id: { stringValue: DEVICE_ID },
          plan_snapshot: { mapValue: { fields: {
            parameters: { mapValue: { fields: {} } },
            pour_events: { arrayValue: { values: [] } },
          } } },
          execution_events: { arrayValue: { values: [] } },
          session_status: { stringValue: "committed" },
          created_at: { timestampValue: new Date(nowMs).toISOString() },
        },
      },
      currentDocument: { exists: false },
    });
    hostGatePort.stageOpenGate({
      transaction,
      sessionId,
      sessionDocumentId: sessionId,
      ownerScopeId: ownerActorId,
    });
  });
}
function createHandler() {
  return createCloudflareTimerWorkerHandler({
    createAuthorityService: createTimerAuthorityService,
    fetchImpl: emulatorFetch,
    cryptoImpl: cryptoMock,
    now: () => nowMs,
    resolveOwnerActorInTransaction: async ({ authUid }) => ({
      authUid, ownerUserId: "user-1", ownerActorId: "actor-1",
      lifecycleStatus: "ACTIVE", identityMappingVerified: true,
      actorOwnershipVerified: true, actorStatusVerified: true, oneToOneVerified: true,
    }),
    mapBrewSessionDraft: createBrewSessionDraftMapper({ now: () => nowMs }),
    validateBrewSessionRecord: validateOfficialBrewSessionRecord,
    getDeviceMasterDocumentPath: ({ deviceId }) => DEVICE_MASTER_TEST_PATH(deviceId),
  });
}
function workerRequest(handler, method, sessionId, body) {
  return handler(new Request(
    "https://worker.test/v1/brew-sessions/" + encodeURIComponent(sessionId) + "/timer",
    {
      method,
      headers: {
        authorization: "Bearer " + makeIdToken(),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  ), {
    FIREBASE_PROJECT_ID: PROJECT_ID,
    FIRESTORE_DATABASE_ID: DATABASE_ID,
    FIRESTORE_API_ROOT: EMULATOR_ROOT + "/v1",
    FIRESTORE_SERVICE_ACCOUNT_EMAIL: "timer-worker@test.iam.gserviceaccount.com",
    FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nAQIDBA==\\n-----END PRIVATE KEY-----",
    // Synthetic Emulator test only; production must not enable before Host Cancel integration is proven.
    BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED: "true",
  });
}

function hostWorkerRequest(handler, method, route, body) {
  return handler(new Request(
    "https://worker.test" + route,
    {
      method,
      headers: {
        authorization: "Bearer " + makeIdToken(),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  ), {
    FIREBASE_PROJECT_ID: PROJECT_ID,
    FIRESTORE_DATABASE_ID: DATABASE_ID,
    FIRESTORE_API_ROOT: EMULATOR_ROOT + "/v1",
    FIRESTORE_SERVICE_ACCOUNT_EMAIL: "timer-worker@test.iam.gserviceaccount.com",
    FIRESTORE_SERVICE_ACCOUNT_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nAQIDBA==\\n-----END PRIVATE KEY-----",
    BM_HOST_CANCEL_GATE_INTEGRATION_VERIFIED: "true",
  });
}

before(async () => { await clearDatabase(); });
after(async () => { await clearDatabase(); });

test("Worker handler commits Timer START through Firestore REST Emulator and reads it back", async () => {
  await seedSession("worker-session-1");
  const handler = createHandler();
  const start = await workerRequest(handler, "POST", "worker-session-1", {
    command: "START", operationId: "worker-start-1", expectedSequence: 0,
  });
  const startBody = await start.json();
  assert.equal(start.status, 200, JSON.stringify(startBody));
  assert.equal(startBody.verification, "SERVER_CONFIRMED");
  assert.equal(startBody.sequence, 1);
  assert.equal(startBody.event.type, "START");

  const read = await workerRequest(handler, "GET", "worker-session-1");
  const readBody = await read.json();
  assert.equal(read.status, 200, JSON.stringify(readBody));
  assert.equal(readBody.verification, "SERVER_CONFIRMED");
  assert.equal(readBody.authoritativeLastSequence, 1);
  assert.equal(readBody.events.length, 1);
  assert.equal(readBody.events[0].eventId, startBody.event.eventId);
});

test("concurrent START requests produce at most one committed Timer lifecycle winner", async () => {
  await seedSession("worker-session-race");
  const handler = createHandler();
  const responses = await Promise.all([
    workerRequest(handler, "POST", "worker-session-race", {
      command: "START", operationId: "race-start-a", expectedSequence: 0,
    }),
    workerRequest(handler, "POST", "worker-session-race", {
      command: "START", operationId: "race-start-b", expectedSequence: 0,
    }),
  ]);
  const bodies = await Promise.all(responses.map((response) => response.json()));
  assert.equal(bodies.filter((body) => body.verification === "SERVER_CONFIRMED").length, 1);
  const read = await workerRequest(handler, "GET", "worker-session-race");
  const readBody = await read.json();
  assert.equal(readBody.authoritativeLastSequence, 1);
  assert.equal(readBody.events.length, 1);
});

test("pre-start Host Cancel gate blocks Timer START in the Firestore Emulator", async () => {
  await seedSession("worker-session-cancelled");
  const client = createEmulatorRestClient();
  const cancelDecision = await client.runTransaction(async (transaction) =>
    hostGatePort.stageHostCancel({
      transaction,
      sessionId: "worker-session-cancelled",
      sessionDocumentId: "worker-session-cancelled",
      ownerScopeId: "actor-1",
      operationId: "host-cancel-1",
      requestFingerprint: "a".repeat(64),
      committedAtMs: nowMs,
      result: { command: "HOST_CANCEL", operationId: "host-cancel-1" },
    }),
  );
  assert.equal(cancelDecision.result.nextGate.result.operationId, "host-cancel-1");

  const start = await workerRequest(createHandler(), "POST", "worker-session-cancelled", {
    command: "START", operationId: "after-cancel-start", expectedSequence: 0,
  });
  const body = await start.json();
  assert.equal(start.status, 409, JSON.stringify(body));
  assert.equal(body.error, "HOST_CANCEL_WON");
});


test("Host Create HTTP route commits BrewSession and OPEN Gate atomically and supports semantic replay", async () => {
  await seedDevice();
  const handler = createHandler();
  const sessionId = "bs-" + randomUUID();
  const requestBody = {
    sessionId,
    operationId: "op-" + randomUUID(),
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    },
  };

  const created = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", requestBody);
  const createdBody = await created.json();
  assert.equal(created.status, 201, JSON.stringify(createdBody));
  assert.deepEqual(createdBody, {
    status: "COMMITTED",
    sessionId,
    gateStatus: "OPEN",
    replay: false,
  });
  assert.equal(Object.hasOwn(createdBody, "ownerActorId"), false);
  assert.equal(Object.hasOwn(createdBody, "sessionDocumentId"), false);

  const client = createEmulatorRestClient();
  const readBackRun = await client.runTransaction(async (transaction) => ({
    parent: await transaction.getDocument({ documentPath: "brew_sessions/" + sessionId }),
    gate: await transaction.getDocument({ documentPath: "brew_sessions/" + sessionId + "/host_session_gate/current" }),
  }));
  const readBack = readBackRun.result;
  assert.ok(readBack.parent);
  assert.ok(readBack.gate);
  assert.equal(readBack.parent.fields.brew_session_id.stringValue, sessionId);
  assert.equal(readBack.parent.fields.owner_actor_id.stringValue, "actor-1");
  assert.equal(readBack.parent.fields.brew_type.stringValue, "single");
  assert.equal(readBack.parent.fields.device_id.stringValue, DEVICE_ID);
  assert.equal(readBack.parent.fields.session_status.stringValue, "committed");
  assert.deepEqual(decodeFirestoreValue(readBack.parent.fields.plan_snapshot), {
    parameters: {},
    pour_events: [],
  });
  assert.equal(Object.hasOwn(readBack.parent.fields, "operation_id"), false);

  const replay = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", {
    ...requestBody,
    operationId: "op-" + randomUUID(),
  });
  const replayBody = await replay.json();
  assert.equal(replay.status, 200, JSON.stringify(replayBody));
  assert.equal(replayBody.replay, true);
  assert.equal(replayBody.sessionId, sessionId);

  const conflict = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", {
    ...requestBody,
    sessionDraft: {
      ...requestBody.sessionDraft,
      plan_snapshot: { ...requestBody.sessionDraft.plan_snapshot, parameters: { test_revision: 2 } },
    },
  });
  const conflictBody = await conflict.json();
  assert.equal(conflict.status, 409, JSON.stringify(conflictBody));
  assert.equal(conflictBody.error, "BREW_SESSION_IDEMPOTENCY_CONFLICT");
});

test("Host Cancel HTTP route commits shared Gate winner and prevents a later Timer START", async () => {
  await seedDevice();
  const handler = createHandler();
  const sessionId = "bs-" + randomUUID();
  const created = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", {
    sessionId,
    operationId: "op-" + randomUUID(),
    sessionDraft: { brew_type: "single", device_id: DEVICE_ID, plan_snapshot: { parameters: {}, pour_events: [] } },
  });
  assert.equal(created.status, 201, await created.clone().text());

  const cancelled = await hostWorkerRequest(
    handler,
    "POST",
    "/v1/brew-sessions/" + encodeURIComponent(sessionId) + "/cancel",
    { operationId: "op-" + randomUUID(), reason: "USER_CANCELLED" },
  );
  const cancelBody = await cancelled.json();
  assert.equal(cancelled.status, 200, JSON.stringify(cancelBody));
  assert.equal(cancelBody.status, "CANCELLED");
  assert.equal(cancelBody.sessionId, sessionId);
  assert.equal(cancelBody.reason, "USER_CANCELLED");
  assert.equal(typeof cancelBody.committedAtMs, "number");
  assert.equal(Object.hasOwn(cancelBody, "ownerScopeId"), false);

  const createReplay = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", {
    sessionId,
    operationId: "op-" + randomUUID(),
    sessionDraft: { brew_type: "single", device_id: DEVICE_ID, plan_snapshot: { parameters: {}, pour_events: [] } },
  });
  const createReplayBody = await createReplay.json();
  assert.equal(createReplay.status, 200, JSON.stringify(createReplayBody));
  assert.equal(createReplayBody.replay, true);
  assert.equal(createReplayBody.gateStatus, "CANCEL_COMMITTED");

  const start = await workerRequest(handler, "POST", sessionId, {
    command: "START",
    operationId: "timer-op-" + randomUUID(),
    expectedSequence: 0,
  });
  const startBody = await start.json();
  assert.equal(start.status, 409, JSON.stringify(startBody));
  assert.equal(startBody.error, "HOST_CANCEL_WON");
});

test("Host HTTP routes reject malformed payloads and fail closed when the approved Session mapper is absent", async () => {
  const handlerWithoutMapper = createCloudflareTimerWorkerHandler({
    createAuthorityService: createTimerAuthorityService,
    fetchImpl: emulatorFetch,
    cryptoImpl: cryptoMock,
    now: () => nowMs,
    resolveOwnerActorInTransaction: async () => {
      throw new Error("The mapper gate must stop before owner resolution");
    },
  });
  const missingMapper = await hostWorkerRequest(
    handlerWithoutMapper,
    "POST",
    "/v1/brew-sessions",
    {
      sessionId: "bs-" + randomUUID(),
      operationId: "op-" + randomUUID(),
      sessionDraft: { brew_type: "POUR_OVER" },
    },
  );
  const missingMapperBody = await missingMapper.json();
  assert.equal(missingMapper.status, 503, JSON.stringify(missingMapperBody));
  assert.equal(missingMapperBody.error, "AUTHORITY_UNAVAILABLE");

  const invalid = await hostWorkerRequest(createHandler(), "POST", "/v1/brew-sessions", {
    sessionId: "invalid/id",
    operationId: "op-" + randomUUID(),
    sessionDraft: { brew_type: "POUR_OVER" },
  });
  const invalidBody = await invalid.json();
  assert.equal(invalid.status, 400, JSON.stringify(invalidBody));
  assert.equal(invalidBody.error, "INVALID_REQUEST");

  const nestedOwner = await hostWorkerRequest(createHandler(), "POST", "/v1/brew-sessions", {
    sessionId: "bs-" + randomUUID(),
    operationId: "op-" + randomUUID(),
    sessionDraft: {
      brew_type: "POUR_OVER",
      parameters: { owner_actor_id: "attacker-controlled" },
    },
  });
  const nestedOwnerBody = await nestedOwner.json();
  assert.equal(nestedOwner.status, 400, JSON.stringify(nestedOwnerBody));
  assert.equal(nestedOwnerBody.error, "INVALID_REQUEST");

  const oversized = await hostWorkerRequest(createHandler(), "POST", "/v1/brew-sessions", {
    sessionId: "bs-" + randomUUID(),
    operationId: "op-" + randomUUID(),
    sessionDraft: { brew_type: "POUR_OVER", note: "x".repeat(33 * 1024) },
  });
  const oversizedBody = await oversized.json();
  assert.equal(oversized.status, 400, JSON.stringify(oversizedBody));
  assert.equal(oversizedBody.error, "INVALID_REQUEST");

  const duplicatedIds = await hostWorkerRequest(createHandler(), "POST", "/v1/brew-sessions", {
    sessionId: "same-id",
    operationId: "same-id",
    sessionDraft: { brew_type: "POUR_OVER" },
  });
  const duplicatedIdsBody = await duplicatedIds.json();
  assert.equal(duplicatedIds.status, 400, JSON.stringify(duplicatedIdsBody));
  assert.equal(duplicatedIdsBody.error, "INVALID_REQUEST");
});


test("Host Create enforces official BrewSession Schema v1.1.0 and leaves no Session/Gate writes for invalid input", async () => {
  const handler = createHandler();
  await seedDevice();
  const invalidCases = [
    { label: "invalid brew_type", draft: { brew_type: "POUR_OVER", device_id: DEVICE_ID, plan_snapshot: { parameters: {}, pour_events: [] } } },
    { label: "missing device_id", draft: { brew_type: "single", plan_snapshot: { parameters: {}, pour_events: [] } } },
    { label: "missing parameters", draft: { brew_type: "single", device_id: DEVICE_ID, plan_snapshot: { pour_events: [] } } },
    { label: "non-array pour_events", draft: { brew_type: "single", device_id: DEVICE_ID, plan_snapshot: { parameters: {}, pour_events: {} } } },
  ];
  const client = createEmulatorRestClient();
  for (const item of invalidCases) {
    const sessionId = "invalid-" + randomUUID();
    const response = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", {
      sessionId, operationId: "op-" + randomUUID(), sessionDraft: item.draft,
    });
    const body = await response.json();
    assert.equal(response.status, 400, item.label + ": " + JSON.stringify(body));
    const documents = await client.runTransaction(async (transaction) => ({
      parent: await transaction.getDocument({ documentPath: "brew_sessions/" + sessionId }),
      gate: await transaction.getDocument({ documentPath: "brew_sessions/" + sessionId + "/host_session_gate/current" }),
    }));
    assert.equal(documents.result.parent, null, item.label + " must not write a BrewSession");
    assert.equal(documents.result.gate, null, item.label + " must not write a HostSessionGate");
  }

  const missingDeviceSessionId = "invalid-device-" + randomUUID();
  const missingDevice = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", {
    sessionId: missingDeviceSessionId,
    operationId: "op-" + randomUUID(),
    sessionDraft: {
      brew_type: "single",
      device_id: "DEV-NOT-REGISTERED",
      plan_snapshot: { parameters: {}, pour_events: [] },
    },
  });
  const missingDeviceBody = await missingDevice.json();
  assert.equal(missingDevice.status, 400, JSON.stringify(missingDeviceBody));
  assert.equal(missingDeviceBody.error, "INVALID_REQUEST");
  const missingDeviceDocuments = await client.runTransaction(async (transaction) => ({
    parent: await transaction.getDocument({ documentPath: "brew_sessions/" + missingDeviceSessionId }),
    gate: await transaction.getDocument({ documentPath: "brew_sessions/" + missingDeviceSessionId + "/host_session_gate/current" }),
  }));
  assert.equal(missingDeviceDocuments.result.parent, null);
  assert.equal(missingDeviceDocuments.result.gate, null);
});


test("Host Create fails closed without an approved Device Master locator and performs no writes", async () => {
  const handler = createCloudflareTimerWorkerHandler({
    createAuthorityService: createTimerAuthorityService,
    fetchImpl: emulatorFetch,
    cryptoImpl: cryptoMock,
    now: () => nowMs,
    resolveOwnerActorInTransaction: async ({ authUid }) => ({
      authUid, ownerUserId: "user-1", ownerActorId: "actor-1",
      lifecycleStatus: "ACTIVE", identityMappingVerified: true,
      actorOwnershipVerified: true, actorStatusVerified: true, oneToOneVerified: true,
    }),
    mapBrewSessionDraft: createBrewSessionDraftMapper({ now: () => nowMs }),
    validateBrewSessionRecord: validateOfficialBrewSessionRecord,
    // Intentionally no Device Master locator: production physical mapping is not yet approved.
  });
  const sessionId = "locator-unconfigured-" + randomUUID();
  const client = createEmulatorRestClient();
  const response = await hostWorkerRequest(handler, "POST", "/v1/brew-sessions", {
    sessionId,
    operationId: "op-" + randomUUID(),
    sessionDraft: {
      brew_type: "single",
      device_id: DEVICE_ID,
      plan_snapshot: { parameters: {}, pour_events: [] },
    },
  });
  assert.equal(response.status, 503);
  const docs = await client.runTransaction(async (transaction) => ({
    parent: await transaction.getDocument({ documentPath: "brew_sessions/" + sessionId }),
    gate: await transaction.getDocument({ documentPath: "brew_sessions/" + sessionId + "/host_session_gate/current" }),
  }));
  assert.equal(docs.result.parent, null);
  assert.equal(docs.result.gate, null);
});
