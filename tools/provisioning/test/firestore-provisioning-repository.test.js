import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { Firestore, FieldValue, Timestamp } from "@google-cloud/firestore";
import { createFirestoreProvisioningRepository } from "../src/firestore-provisioning-repository.js";

const PROJECT = "demo-brewmap-next";
const OWNER = "usr1_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const REQUEST = "prv_11111111-1111-4111-8111-111111111111";
const AUTH_UID = "synthetic-auth-uid";
const OTHER_AUTH_UID = "other-synthetic-auth-uid";
const NOW = 1_800_000_000_000;
const sidecarSchemaPath = new URL("../../../docs/contracts/platform-support-identity-sidecar-schema-1.0-draft.json", import.meta.url);
const sidecarSchema = JSON.parse(await readFile(fileURLToPath(sidecarSchemaPath), "utf8"));
const sidecarAjv = new Ajv2020({ allErrors: true, strict: false });
addFormats(sidecarAjv);
const validateSidecarRecord = sidecarAjv.compile(sidecarSchema);

function toSidecarJson(value) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(toSidecarJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toSidecarJson(item)]));
  }
  return value;
}

function assertSidecarRecord(recordType, record) {
  const envelope = { record_type: recordType, record: toSidecarJson(record) };
  assert.equal(
    validateSidecarRecord(envelope),
    true,
    JSON.stringify(validateSidecarRecord.errors),
  );
}
let firestore;

function refs() {
  return {
    account: firestore.doc(`user_accounts/${OWNER}`),
    request: firestore.doc(`user_accounts/${OWNER}/provisioning_requests/${REQUEST}`)
  };
}
function repository(counter = null, options = {}) {
  const {
    verifyNoExternalSideEffect = async () => ({ verified: true, authUid: null }),
    verifyAuthUidForRequest,
    verifyAuthEnabled
  } = options;
  const countedFirestore = counter ? {
    doc: (...args) => firestore.doc(...args),
    collection: (...args) => firestore.collection(...args),
    runTransaction: (work) => {
      counter.transactionEntryCount = (counter.transactionEntryCount || 0) + 1;
      return firestore.runTransaction((tx) => work(new Proxy(tx, {
        get(target, property) {
          if (property === "update" || property === "create" || property === "set" || property === "delete") {
            return (...args) => {
              counter.writeCount += 1;
              if (counter.failOnWriteNumber === counter.writeCount) {
                throw new Error("FORCED_WRITE_ABORT");
              }
              return target[property](...args);
            };
          }
          const value = target[property];
          return typeof value === "function" ? value.bind(target) : value;
        }
      })));
    }
  } : firestore;
  return createFirestoreProvisioningRepository({
    firestore: countedFirestore,
    timestampFromMillis: (ms) => Timestamp.fromMillis(ms),
    serverTimestamp: () => FieldValue.serverTimestamp(),
    now: () => NOW,
    verifyNoExternalSideEffect,
    verifyAuthUidForRequest,
    verifyAuthEnabled
  });
}
async function seed({ status = "REQUESTED", lifecycleStatus = "PENDING_ACTIVATION", generation = 0, leaseOwner = null, expires = null } = {}) {
  const { account, request } = refs();
  await firestore.runTransaction(async tx => {
    tx.create(account, {
      owner_user_id: OWNER, canonical_user_id: "user123", internal_alias: "user123@example.invalid",
      account_lifecycle_status: lifecycleStatus, auth_uid: null, actor_id: null,
      active_provisioning_request_id: REQUEST,
      provisioning_lease_owner_id: leaseOwner,
      provisioning_lease_expires_at: expires === null ? null : Timestamp.fromMillis(expires),
      provisioning_lease_generation: generation,
      created_at: FieldValue.serverTimestamp(), updated_at: FieldValue.serverTimestamp()
    });
    tx.create(request, {
      request_id: REQUEST, owner_user_id: OWNER, canonical_user_id: "user123",
      status, auth_uid: null, attempt_count: 0, claim_generation: generation,
      last_error_code: null, created_at: FieldValue.serverTimestamp(),
      updated_at: FieldValue.serverTimestamp(), completed_at: null
    });
  });
}
async function readState() {
  const { account, request } = refs();
  const [a, r] = await Promise.all([account.get(), request.get()]);
  return { account: a.data(), request: r.data() };
}

test.before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host || process.env.GCLOUD_PROJECT !== PROJECT) {
    throw new Error("DEMO_FIRESTORE_EMULATOR_REQUIRED");
  }
  firestore = new Firestore({ projectId: PROJECT, host: host.split(":")[0], port: Number(host.split(":")[1]), ssl: false });
});
test.beforeEach(async () => {
  // Each Emulator test uses the same deterministic fixture IDs. Remove prior state
  // before seeding so one test cannot leak documents into the next test.
  if (firestore) {
    await firestore.recursiveDelete(firestore.doc("user_accounts/" + OWNER));
    await firestore.doc("identity_crosswalks/" + AUTH_UID).delete();
    await firestore.doc("identity_crosswalks/" + OTHER_AUTH_UID).delete();
  }
});


test("T0 creates USER_ACCOUNT and REQUESTED child atomically, then exact replay is zero-write", async () => {
  const counter = { writeCount: 0 };
  const repo = repository(counter);
  const input = {
    ownerUserId: OWNER,
    canonicalUserId: "user123",
    internalAlias: "user123@example.invalid",
    requestId: REQUEST
  };
  const created = await repo.createOrReadRequest(input);
  assert.equal(created.created, true);
  assert.equal(created.replay, false);
  assert.equal(counter.writeCount, 2);
  assert.equal(created.account.active_provisioning_request_id, REQUEST);
  assert.equal(created.account.account_lifecycle_status, "PENDING_ACTIVATION");
  assert.equal(created.account.auth_uid, null);
  assert.equal(created.request.status, "REQUESTED");
  assert.equal(created.request.claim_generation, 0);
  const state = await readState();
  assert.equal(state.account.owner_user_id, OWNER);
  assert.equal(state.request.request_id, REQUEST);
  const replayCounter = { writeCount: 0 };
  const replay = await repository(replayCounter).createOrReadRequest(input);
  assert.equal(replay.created, false);
  assert.equal(replay.replay, true);
  assert.equal(replayCounter.writeCount, 0);
});

test("Repository T0/T2 persisted records conform to the pinned Sidecar JSON Schema", async () => {
  const repo = repository(null, {
    verifyAuthUidForRequest: async ({ authUid, requestId }) => ({
      verified: authUid === AUTH_UID && requestId === REQUEST,
      authUid,
      provisioningRequestId: requestId,
    }),
  });
  await repo.createOrReadRequest({
    ownerUserId: OWNER,
    canonicalUserId: "user123",
    internalAlias: "user123@example.invalid",
    requestId: REQUEST,
  });

  let state = await readState();
  assertSidecarRecord("USER_ACCOUNT", state.account);
  assertSidecarRecord("PROVISIONING_REQUEST", state.request);

  const claim = await repo.claim({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-schema",
    leaseMs: 30_000,
  });
  assert.equal(claim.acquired, true);
  await repo.recordAuthCreated({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-schema",
    claimGeneration: claim.generation,
    authUid: AUTH_UID,
  });
  await repo.persistAuthUidAndCrosswalk({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-schema",
    claimGeneration: claim.generation,
    authUid: AUTH_UID,
  });

  state = await readState();
  assertSidecarRecord("USER_ACCOUNT", state.account);
  assertSidecarRecord("PROVISIONING_REQUEST", state.request);
  const crosswalk = await firestore.doc("identity_crosswalks/" + AUTH_UID).get();
  assertSidecarRecord("IDENTITY_CROSSWALK", crosswalk.data());
});

test("T0 rejects malformed internal_alias before Firestore transaction entry", async () => {
  const invalidAliases = [
    "",
    "synthetic-only",
    "user123@",
    "@example.invalid",
    "user 123@example.invalid",
    "user123@@example.invalid",
    "user123@example..invalid",
    "user123@-example.invalid",
  ];
  for (const internalAlias of invalidAliases) {
    const counter = { writeCount: 0, transactionEntryCount: 0 };
    await assert.rejects(() => repository(counter).createOrReadRequest({
      ownerUserId: OWNER,
      canonicalUserId: "user123",
      internalAlias,
      requestId: REQUEST,
    }), /INTERNAL_ALIAS_FORMAT_INVALID/);
    assert.equal(counter.transactionEntryCount, 0);
    assert.equal(counter.writeCount, 0);
  }
});

test("T0 rejects stored internal_alias that no longer conforms to the Sidecar field contract", async () => {
  await seed();
  const { account } = refs();
  await account.update({ internal_alias: "synthetic-only" });
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).createOrReadRequest({
    ownerUserId: OWNER,
    canonicalUserId: "user123",
    internalAlias: "user123@example.invalid",
    requestId: REQUEST,
  }), /INTERNAL_ALIAS_FORMAT_INVALID/);
  assert.equal(counter.writeCount, 0);
});

test("T0 rejects unknown Sidecar Provisioning Request status before returning replay", async () => {
  await seed({ status: "UNKNOWN" });
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).createOrReadRequest({
    ownerUserId: OWNER,
    canonicalUserId: "user123",
    internalAlias: "user123@example.invalid",
    requestId: REQUEST,
  }), /PROVISIONING_REQUEST_STATUS_INVALID/);
  assert.equal(counter.writeCount, 0);
});

test("T0 rejects unknown Sidecar account lifecycle status before returning replay", async () => {
  await seed({ lifecycleStatus: "SUSPENDED" });
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).createOrReadRequest({
    ownerUserId: OWNER,
    canonicalUserId: "user123",
    internalAlias: "user123@example.invalid",
    requestId: REQUEST,
  }), /ACCOUNT_LIFECYCLE_STATUS_INVALID/);
  assert.equal(counter.writeCount, 0);
});

test("Claim rejects unknown persisted Request and Lifecycle values before any write", async () => {
  for (const fixture of [
    { status: "NOT_A_SCHEMA_STATUS", lifecycleStatus: "PENDING_ACTIVATION" },
    { status: "REQUESTED", lifecycleStatus: "SUSPENDED" },
  ]) {
    // This loop contains multiple fixtures within one Node test; isolate their
    // deterministic document IDs just as the top-level beforeEach does.
    await firestore.recursiveDelete(firestore.doc("user_accounts/" + OWNER));
    await firestore.doc("identity_crosswalks/" + AUTH_UID).delete();
    await firestore.doc("identity_crosswalks/" + OTHER_AUTH_UID).delete();
    await seed(fixture);
    const counter = { writeCount: 0 };
    await assert.rejects(() => repository(counter).claim({
      ownerUserId: OWNER,
      requestId: REQUEST,
      leaseOwnerId: "worker-A",
      leaseMs: 30_000,
    }), /(?:PROVISIONING_REQUEST_STATUS_INVALID|ACCOUNT_LIFECYCLE_STATUS_INVALID)/);
    assert.equal(counter.writeCount, 0);
  }
});

test("T0 rejects a second request while the Parent lock is unresolved", async () => {
  await seed();
  const before = await readState();
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).createOrReadRequest({
    ownerUserId: OWNER,
    canonicalUserId: "user123",
    internalAlias: "user123@example.invalid",
    requestId: "prv_22222222-2222-4222-8222-222222222222"
  }), /ACCOUNT_HAS_UNRESOLVED_PROVISIONING_REQUEST/);
  assert.equal(counter.writeCount, 0);
  assert.deepEqual(await readState(), before);
});

test("AUTH_CREATED UID is verified outside Firestore and saved under the current lease fence", async () => {
  await seed({ generation: 1, leaseOwner: "worker-A", expires: NOW + 60_000 });
  let verifierCalls = 0;
  const counter = { writeCount: 0 };
  const repo = repository(counter, {
    verifyAuthUidForRequest: async input => {
      verifierCalls += 1;
      assert.equal(input.authUid, AUTH_UID);
      assert.equal(input.requestId, REQUEST);
      return { verified: true, authUid: AUTH_UID, provisioningRequestId: REQUEST };
    }
  });
  const result = await repo.recordAuthCreated({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 1,
    authUid: AUTH_UID
  });
  assert.deepEqual(result, { recorded: true, replay: false });
  assert.equal(verifierCalls, 1);
  assert.equal(counter.transactionEntryCount, 1);
  assert.equal(counter.writeCount, 1);
  const state = await readState();
  assert.equal(state.request.status, "AUTH_CREATED");
  assert.equal(state.request.auth_uid, AUTH_UID);
  assert.equal(state.account.auth_uid, null);
});

test("AUTH_CREATED is an exact no-write replay after T2 Crosswalk commit", async () => {
  await seed({ status: "CROSSWALK_CREATED", generation: 2, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const { account, request } = refs();
  await account.update({ auth_uid: AUTH_UID });
  await request.update({ auth_uid: AUTH_UID });
  await firestore.doc("identity_crosswalks/" + AUTH_UID).create({
    auth_uid: AUTH_UID,
    owner_user_id: OWNER,
    provisioning_request_id: REQUEST,
    created_at: Timestamp.fromMillis(NOW)
  });
  const counter = { writeCount: 0 };
  const repo = repository(counter, {
    verifyAuthUidForRequest: async input => ({
      verified: input.authUid === AUTH_UID && input.requestId === REQUEST,
      authUid: AUTH_UID,
      provisioningRequestId: REQUEST
    })
  });
  const result = await repo.recordAuthCreated({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 2,
    authUid: AUTH_UID
  });
  assert.deepEqual(result, { recorded: false, replay: true });
  assert.equal(counter.writeCount, 0);
  const state = await readState();
  assert.equal(state.request.status, "CROSSWALK_CREATED");
  assert.equal(state.account.auth_uid, AUTH_UID);
});

test("AUTH_CREATED rejects unverified UID before Firestore transaction entry", async () => {
  await seed({ generation: 1, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const counter = { writeCount: 0, transactionEntryCount: 0 };
  const repo = repository(counter, {
    verifyAuthUidForRequest: async () => ({ verified: false, authUid: null, provisioningRequestId: null })
  });
  await assert.rejects(() => repo.recordAuthCreated({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 1,
    authUid: AUTH_UID
  }), /AUTH_UID_REQUEST_PROVENANCE_UNVERIFIED/);
  assert.equal(counter.transactionEntryCount, 0);
  assert.equal(counter.writeCount, 0);
});

test("T2 creates Crosswalk, Parent backpointer and Request status in one transaction", async () => {
  await seed({ status: "AUTH_CREATED", generation: 2, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const { request } = refs();
  await request.update({ auth_uid: AUTH_UID });
  const counter = { writeCount: 0 };
  const result = await repository(counter).persistAuthUidAndCrosswalk({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 2,
    authUid: AUTH_UID
  });
  assert.deepEqual(result, { linked: true, replay: false });
  assert.equal(counter.writeCount, 3);
  const state = await readState();
  assert.equal(state.account.auth_uid, AUTH_UID);
  assert.equal(state.request.auth_uid, AUTH_UID);
  assert.equal(state.request.status, "CROSSWALK_CREATED");
  const crosswalk = await firestore.doc("identity_crosswalks/" + AUTH_UID).get();
  assert.equal(crosswalk.get("auth_uid"), AUTH_UID);
  assert.equal(crosswalk.get("owner_user_id"), OWNER);
  assert.equal(crosswalk.get("provisioning_request_id"), REQUEST);
  assert.ok(crosswalk.get("created_at") instanceof Timestamp);
});

test("T2 transaction abort leaves Crosswalk, Parent and Request unchanged", async () => {
  await seed({ status: "AUTH_CREATED", generation: 2, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const { request } = refs();
  await request.update({ auth_uid: AUTH_UID });
  const before = await readState();
  const counter = { writeCount: 0, failOnWriteNumber: 2 };
  await assert.rejects(() => repository(counter).persistAuthUidAndCrosswalk({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 2,
    authUid: AUTH_UID
  }), /FORCED_WRITE_ABORT/);
  assert.deepEqual(await readState(), before);
  assert.equal(counter.writeCount, 2);
  const crosswalk = await firestore.doc("identity_crosswalks/" + AUTH_UID).get();
  assert.equal(crosswalk.exists, false);
});


test("T2 rejects an orphan reverse Crosswalk for the same owner before any write", async () => {
  await seed({ status: "AUTH_CREATED", generation: 2, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const { request } = refs();
  await request.update({ auth_uid: AUTH_UID });
  await firestore.doc("identity_crosswalks/" + OTHER_AUTH_UID).create({
    auth_uid: OTHER_AUTH_UID,
    owner_user_id: OWNER,
    provisioning_request_id: "prv_33333333-3333-4333-8333-333333333333",
    created_at: Timestamp.fromMillis(NOW)
  });
  const before = await readState();
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).persistAuthUidAndCrosswalk({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 2,
    authUid: AUTH_UID
  }), /OWNER_ALREADY_MAPPED/);
  assert.equal(counter.writeCount, 0);
  assert.deepEqual(await readState(), before);
  const targetCrosswalk = await firestore.doc("identity_crosswalks/" + AUTH_UID).get();
  assert.equal(targetCrosswalk.exists, false);
});

test("T2 exact replay does not create additional Crosswalk or Parent/Request writes", async () => {
  await seed({ status: "CROSSWALK_CREATED", generation: 2, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const { account, request } = refs();
  await account.update({ auth_uid: AUTH_UID });
  await request.update({ auth_uid: AUTH_UID });
  await firestore.doc("identity_crosswalks/" + AUTH_UID).create({
    auth_uid: AUTH_UID, owner_user_id: OWNER, provisioning_request_id: REQUEST,
    created_at: Timestamp.fromMillis(NOW)
  });
  const counter = { writeCount: 0 };
  const result = await repository(counter).persistAuthUidAndCrosswalk({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 2,
    authUid: AUTH_UID
  });
  assert.deepEqual(result, { linked: false, replay: true });
  assert.equal(counter.writeCount, 0);
});

test("Lifecycle transition requires the exact Crosswalk and moves only PENDING_ACTIVATION to ACTIVATING", async () => {
  await seed({ status: "CROSSWALK_CREATED", generation: 4, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const { account, request } = refs();
  await account.update({ auth_uid: AUTH_UID });
  await request.update({ auth_uid: AUTH_UID });
  await firestore.doc("identity_crosswalks/" + AUTH_UID).create({
    auth_uid: AUTH_UID, owner_user_id: OWNER, provisioning_request_id: REQUEST,
    created_at: Timestamp.fromMillis(NOW)
  });
  const result = await repository().transitionLifecycle({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 4,
    expectedStatus: "PENDING_ACTIVATION",
    nextStatus: "ACTIVATING"
  });
  assert.deepEqual(result, { transitioned: true, replay: false });
  const state = await readState();
  assert.equal(state.account.account_lifecycle_status, "ACTIVATING");
  assert.equal(state.request.status, "CROSSWALK_CREATED");
});

test("completeProvisioning atomically commits ACTIVE, COMPLETED and Parent lock release after Auth proof", async () => {
  await seed({ status: "CROSSWALK_CREATED", generation: 5, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const { account, request } = refs();
  await account.update({ account_lifecycle_status: "ACTIVATING", auth_uid: AUTH_UID });
  await request.update({ auth_uid: AUTH_UID });
  await firestore.doc("identity_crosswalks/" + AUTH_UID).create({
    auth_uid: AUTH_UID, owner_user_id: OWNER, provisioning_request_id: REQUEST,
    created_at: Timestamp.fromMillis(NOW)
  });
  let verifierCalls = 0;
  const counter = { writeCount: 0 };
  const repo = repository(counter, {
    verifyAuthEnabled: async input => {
      verifierCalls += 1;
      assert.equal(input.authUid, AUTH_UID);
      assert.equal(input.requestId, REQUEST);
      return { verified: true, enabled: true, authUid: AUTH_UID, provisioningRequestId: REQUEST };
    }
  });
  const result = await repo.completeProvisioning({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 5,
    authUid: AUTH_UID
  });
  assert.deepEqual(result, { completed: true, replay: false });
  assert.equal(verifierCalls, 1);
  assert.equal(counter.writeCount, 2);
  const state = await readState();
  assert.equal(state.account.account_lifecycle_status, "ACTIVE");
  assert.equal(state.account.active_provisioning_request_id, null);
  assert.equal(state.account.provisioning_lease_owner_id, null);
  assert.equal(state.account.provisioning_lease_expires_at, null);
  assert.equal(state.account.provisioning_lease_generation, 5);
  assert.equal(state.request.status, "COMPLETED");
  assert.ok(state.request.completed_at instanceof Timestamp);
});

test("completeProvisioning refuses unknown Auth enabled state before transaction entry", async () => {
  await seed({ status: "CROSSWALK_CREATED", generation: 5, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const counter = { writeCount: 0, transactionEntryCount: 0 };
  const repo = repository(counter, {
    verifyAuthEnabled: async () => ({ verified: false, enabled: false, authUid: null, provisioningRequestId: null })
  });
  await assert.rejects(() => repo.completeProvisioning({
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-A",
    claimGeneration: 5,
    authUid: AUTH_UID
  }), /AUTH_ENABLED_STATE_UNVERIFIED/);
  assert.equal(counter.transactionEntryCount, 0);
  assert.equal(counter.writeCount, 0);
});

test.after(async () => {
  await firestore?.recursiveDelete(firestore.doc("user_accounts/" + OWNER));
  await firestore?.doc("identity_crosswalks/" + AUTH_UID).delete();
  await firestore?.doc("identity_crosswalks/" + OTHER_AUTH_UID).delete();
  await firestore?.terminate();
});

test("claim increments lease generation and attempt count atomically", async () => {
  await seed();
  const result = await repository().claim({ ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A", leaseMs: 30_000 });
  assert.deepEqual(result, { acquired: true, generation: 1, attemptCount: 1 });
  const state = await readState();
  assert.equal(state.account.provisioning_lease_generation, 1);
  assert.equal(state.request.claim_generation, 1);
  assert.equal(state.request.attempt_count, 1);
  assert.equal(state.account.provisioning_lease_owner_id, "worker-A");
});

test("expired lease takeover increments generation and stale worker release writes nothing", async () => {
  await seed({ generation: 4, leaseOwner: "worker-A", expires: NOW - 1 });
  const repo = repository();
  const takeover = await repo.claim({ ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-B", leaseMs: 30_000 });
  assert.equal(takeover.generation, 5);
  const before = await readState();
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).release({
    ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A", claimGeneration: 4
  }), /LEASE_FENCE_MISMATCH/);
  const after = await readState();
  assert.deepEqual(after, before);
  assert.equal(counter.writeCount, 0);
  assert.equal(after.account.provisioning_lease_owner_id, "worker-B");
  assert.equal(after.account.provisioning_lease_generation, 5);
});

test("stale worker FAILED attempt is zero-write and preserves newer lock", async () => {
  await seed({ generation: 8, leaseOwner: "worker-B", expires: NOW + 60_000 });
  const before = await readState();
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).markFailed({
    ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A",
    expectedGeneration: 7, safeErrorCode: "DEFINITIVE_FAILURE",
    definitiveNoExternalSideEffect: true
  }), /LEASE_FENCE_MISMATCH/);
  assert.deepEqual(await readState(), before);
  assert.equal(counter.writeCount, 0);
});

test("claim rejects missing Parent request lock before any write", async () => {
  await seed();
  const { account } = refs();
  await account.update({ active_provisioning_request_id: null });
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).claim({
    ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A", leaseMs: 30_000
  }), /PARENT_REQUEST_LOCK_MISMATCH/);
  assert.equal(counter.writeCount, 0);
});

test("claim rejects Parent and Request generation mismatch before any write", async () => {
  await seed();
  const { account } = refs();
  await account.update({ provisioning_lease_generation: 1 });
  const counter = { writeCount: 0 };
  await assert.rejects(() => repository(counter).claim({
    ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A", leaseMs: 30_000
  }), /LEASE_GENERATION_STATE_MISMATCH/);
  assert.equal(counter.writeCount, 0);
});

test("mutation identifiers are validated before Firestore transaction entry", async () => {
  const counter = { writeCount: 0, transactionEntryCount: 0 };
  const repo = repository(counter);
  await assert.rejects(() => repo.claim({
    ownerUserId: "invalid-owner", requestId: REQUEST, leaseOwnerId: "worker-A", leaseMs: 30_000
  }), /OWNER_USER_ID_FORMAT_INVALID/);
  await assert.rejects(() => repo.release({
    ownerUserId: OWNER, requestId: "not-a-request-id", leaseOwnerId: "worker-A", claimGeneration: 0
  }), /REQUEST_ID_FORMAT_INVALID/);
  await assert.rejects(() => repo.markFailed({
    ownerUserId: OWNER, requestId: "not-a-request-id", leaseOwnerId: "worker-A",
    expectedGeneration: 0, safeErrorCode: "DEFINITIVE_FAILURE"
  }), /REQUEST_ID_FORMAT_INVALID/);
  assert.equal(counter.transactionEntryCount, 0);
  assert.equal(counter.writeCount, 0);
});

test("repository requires an explicitly injected trusted server clock", () => {
  assert.throws(() => createFirestoreProvisioningRepository({
    firestore,
    timestampFromMillis: ms => Timestamp.fromMillis(ms),
    serverTimestamp: () => FieldValue.serverTimestamp()
  }), /TRUSTED_SERVER_CLOCK_REQUIRED/);
});

test("FAILED status and parent lock release commit atomically", async () => {
  await seed({ generation: 3, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const counter = { writeCount: 0 };
  const result = await repository(counter).markFailed({
    ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A",
    expectedGeneration: 3, safeErrorCode: "DEFINITIVE_FAILURE"
  });
  assert.equal(result.failed, true);
  assert.equal(counter.writeCount, 2);
  const state = await readState();
  assert.equal(state.request.status, "FAILED");
  assert.equal(state.request.last_error_code, "DEFINITIVE_FAILURE");
  assert.equal(state.account.active_provisioning_request_id, null);
  assert.equal(state.account.provisioning_lease_owner_id, null);
  assert.equal(state.account.provisioning_lease_expires_at, null);
  assert.equal(state.account.provisioning_lease_generation, 3);
});

test("FAILED transaction abort leaves Request and Parent unchanged", async () => {
  await seed({ generation: 3, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const before = await readState();
  const counter = { writeCount: 0, failOnWriteNumber: 2 };
  await assert.rejects(() => repository(counter).markFailed({
    ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A",
    expectedGeneration: 3, safeErrorCode: "DEFINITIVE_FAILURE"
  }), /FORCED_WRITE_ABORT/);
  assert.deepEqual(await readState(), before);
});

test("FAILED refuses unknown external side-effect reconciliation before transaction", async () => {
  await seed({ generation: 2, leaseOwner: "worker-A", expires: NOW + 60_000 });
  const deniedRepository = repository(null, {
    verifyNoExternalSideEffect: async () => ({ verified: false, authUid: null })
  });
  await assert.rejects(() => deniedRepository.markFailed({
    ownerUserId: OWNER, requestId: REQUEST, leaseOwnerId: "worker-A",
    expectedGeneration: 2, safeErrorCode: "DEFINITIVE_FAILURE",
    // A client-supplied flag must not override the server-side reconciliation result.
    definitiveNoExternalSideEffect: true
  }), /FAILED_EXTERNAL_SIDE_EFFECT_UNVERIFIED/);
  const state = await readState();
  assert.equal(state.request.status, "REQUESTED");
  assert.equal(state.account.active_provisioning_request_id, REQUEST);
});
