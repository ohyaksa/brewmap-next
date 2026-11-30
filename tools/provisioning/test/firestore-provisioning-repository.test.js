import test from "node:test";
import assert from "node:assert/strict";
import { Firestore, FieldValue, Timestamp } from "@google-cloud/firestore";
import { createFirestoreProvisioningRepository } from "../src/firestore-provisioning-repository.js";

const PROJECT = "demo-brewmap-next";
const OWNER = "usr1_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const REQUEST = "prv_11111111-1111-4111-8111-111111111111";
const NOW = 1_800_000_000_000;
let firestore;

function refs() {
  return {
    account: firestore.doc(`user_accounts/${OWNER}`),
    request: firestore.doc(`user_accounts/${OWNER}/provisioning_requests/${REQUEST}`)
  };
}
function repository(counter = null, options = {}) {
  const {
    verifyNoExternalSideEffect = async () => ({ verified: true, authUid: null })
  } = options;
  const countedFirestore = counter ? {
    doc: (...args) => firestore.doc(...args),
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
    verifyNoExternalSideEffect
  });
}
async function seed({ status = "REQUESTED", generation = 0, leaseOwner = null, expires = null } = {}) {
  const { account, request } = refs();
  await firestore.runTransaction(async tx => {
    tx.create(account, {
      owner_user_id: OWNER, canonical_user_id: "user123", internal_alias: "synthetic-only",
      account_lifecycle_status: "PENDING_ACTIVATION", auth_uid: null, actor_id: null,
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
  if (firestore) await firestore.recursiveDelete(firestore.doc("user_accounts/" + OWNER));
});

test.after(async () => { await firestore?.recursiveDelete(firestore.doc("user_accounts/" + OWNER)); await firestore?.terminate(); });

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
