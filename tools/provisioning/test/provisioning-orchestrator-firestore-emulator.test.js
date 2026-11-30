import test from "node:test";
import assert from "node:assert/strict";
import { Firestore, FieldValue, Timestamp } from "@google-cloud/firestore";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createFirestoreProvisioningRepository } from "../src/firestore-provisioning-repository.js";
import { createProvisioningOrchestrator } from "../src/provisioning-orchestrator.js";
import { deriveProvisioningAuthUid } from "../src/identity.js";
import { createFirebaseAdminAuthProvisioningAdapter } from "../src/firebase-admin-auth-adapter.js";

const PROJECT = "demo-brewmap-next";
const OWNER = "usr1_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA";
const REQUEST = "prv_55555555-5555-4555-8555-555555555555";
const UID = deriveProvisioningAuthUid(REQUEST);
const ALIAS = "user456@orchestrator-test.invalid";
const NOW = 1_800_000_000_000;

let firestore;
let authUser;
let failFirstEnable;
let enableCalls;
let createCalls;
let leaseOwnerSequence;

function refs() {
  return {
    account: firestore.doc("user_accounts/" + OWNER),
    request: firestore.doc("user_accounts/" + OWNER + "/provisioning_requests/" + REQUEST),
    crosswalk: firestore.doc("identity_crosswalks/" + UID)
  };
}

function makeRepository() {
  return createFirestoreProvisioningRepository({
    firestore,
    timestampFromMillis: ms => Timestamp.fromMillis(ms),
    serverTimestamp: () => FieldValue.serverTimestamp(),
    now: () => NOW,
    verifyAuthUidForRequest: async ({ authUid, internalAlias }) => ({
      verified: authUser?.uid === authUid &&
        authUser?.email === internalAlias,
      authUid: authUser?.uid ?? null,
      email: authUser?.email ?? null,
      disabled: typeof authUser?.disabled === "boolean" ? authUser.disabled : null
    }),
    verifyAuthEnabled: async ({ authUid, internalAlias }) => ({
      verified: authUser?.uid === authUid &&
        authUser?.email === internalAlias &&
        authUser?.disabled === false,
      enabled: authUser?.disabled === false,
      authUid: authUser?.uid ?? null,
      email: authUser?.email ?? null
    }),
    verifyNoExternalSideEffect: async () => ({
      verified: true,
      authUid: authUser?.uid ?? null
    })
  });
}

function makeOrchestrator() {
  const repository = makeRepository();
  const authAdmin = {
    async findByEmail(email) {
      assert.equal(email, ALIAS);
      return authUser?.email === email ? { ...authUser } : null;
    },
    async createUser(input) {
      createCalls += 1;
      assert.equal(input.uid, UID);
      assert.equal(input.email, ALIAS);
      assert.equal(input.disabled, true);
      assert.equal(Object.hasOwn(input, "provisioningRequestId"), false);
      authUser = {
        uid: input.uid,
        email: input.email,
        disabled: true
      };
      return { uid: input.uid };
    },
    async getUserByUid(uid) {
      if (!authUser || authUser.uid !== uid) return null;
      return { ...authUser };
    },
    async setDisabled({ uid, disabled }) {
      assert.equal(uid, UID);
      enableCalls += 1;
      if (failFirstEnable) {
        failFirstEnable = false;
        throw new Error("synthetic timeout before provider state changed");
      }
      authUser.disabled = disabled;
    }
  };

  return createProvisioningOrchestrator({
    repository,
    ownerIdAllocator: {
      async allocate({ canonicalUserId }) {
        assert.equal(canonicalUserId, "user456");
        return OWNER;
      }
    },
    aliasResolver: {
      async resolve({ canonicalUserId }) {
        assert.equal(canonicalUserId, "user456");
        return ALIAS;
      }
    },
    authAdmin,
    masterAuth: {
      async assertMasterMfa({ actorId, proof }) {
        assert.equal(actorId, "master-test");
        assert.equal(proof, "emulator-only-proof");
      }
    },
    createRequestId: () => REQUEST,
    createLeaseOwnerId: () => "emulator-worker-" + (++leaseOwnerSequence)
  });
}

test.before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host || process.env.GCLOUD_PROJECT !== PROJECT) {
    throw new Error("DEMO_FIRESTORE_EMULATOR_REQUIRED");
  }
  firestore = new Firestore({
    projectId: PROJECT,
    host: host.split(":")[0],
    port: Number(host.split(":")[1]),
    ssl: false
  });
});

test.beforeEach(async () => {
  await firestore?.recursiveDelete(firestore.doc("user_accounts/" + OWNER));
  await firestore?.doc("identity_crosswalks/" + UID).delete();
  authUser = null;
  failFirstEnable = false;
  enableCalls = 0;
  createCalls = 0;
  leaseOwnerSequence = 0;
});

test("T0-T3 Orchestrator commits real Emulator records and replays COMPLETED without duplicate Auth", async () => {
  const orchestrator = makeOrchestrator();
  const input = {
    userId: "User456",
    actorId: "master-test",
    mfaProof: "emulator-only-proof",
    temporaryPassword: "123456"
  };

  const first = await orchestrator.provision(input);
  assert.deepEqual(first, { status: "COMPLETED", requestId: REQUEST, replay: false });

  const { account, request, crosswalk } = refs();
  const [accountSnap, requestSnap, crosswalkSnap] = await Promise.all([
    account.get(), request.get(), crosswalk.get()
  ]);
  assert.equal(accountSnap.get("owner_user_id"), OWNER);
  assert.equal(accountSnap.get("account_lifecycle_status"), "ACTIVE");
  assert.equal(accountSnap.get("auth_uid"), UID);
  assert.equal(accountSnap.get("active_provisioning_request_id"), null);
  assert.equal(accountSnap.get("provisioning_lease_owner_id"), null);
  assert.equal(requestSnap.get("status"), "COMPLETED");
  assert.equal(requestSnap.get("auth_uid"), UID);
  assert.ok(requestSnap.get("completed_at") instanceof Timestamp);
  assert.equal(crosswalkSnap.get("auth_uid"), UID);
  assert.equal(crosswalkSnap.get("owner_user_id"), OWNER);
  assert.equal(crosswalkSnap.get("provisioning_request_id"), REQUEST);
  assert.equal(createCalls, 1);
  assert.equal(enableCalls, 1);

  const replay = await orchestrator.provision(input);
  assert.deepEqual(replay, { status: "COMPLETED", requestId: REQUEST, replay: true });
  assert.equal(createCalls, 1);
  assert.equal(enableCalls, 1);
});

test("Orchestrator resumes the SAME request after an Auth enable failure following T2", async () => {
  failFirstEnable = true;
  const orchestrator = makeOrchestrator();
  const input = {
    userId: "User456",
    actorId: "master-test",
    mfaProof: "emulator-only-proof",
    temporaryPassword: "123456"
  };

  await assert.rejects(
    () => orchestrator.provision(input),
    error => error?.code === "AUTH_ENABLE_NOT_CONFIRMED"
  );

  const { account, request, crosswalk } = refs();
  const [afterFailureAccount, afterFailureRequest, afterFailureCrosswalk] = await Promise.all([
    account.get(), request.get(), crosswalk.get()
  ]);
  assert.equal(afterFailureAccount.get("account_lifecycle_status"), "ACTIVATING");
  assert.equal(afterFailureAccount.get("active_provisioning_request_id"), REQUEST);
  assert.equal(afterFailureAccount.get("provisioning_lease_owner_id"), null);
  assert.equal(afterFailureRequest.get("status"), "CROSSWALK_CREATED");
  assert.equal(afterFailureRequest.get("auth_uid"), UID);
  assert.equal(afterFailureCrosswalk.get("owner_user_id"), OWNER);
  assert.equal(createCalls, 1);

  // The next invocation uses exactly the same request ID and existing Auth marker.
  const resumed = await orchestrator.provision(input);
  assert.deepEqual(resumed, { status: "COMPLETED", requestId: REQUEST, replay: false });
  const [finalAccount, finalRequest, finalCrosswalk] = await Promise.all([
    account.get(), request.get(), crosswalk.get()
  ]);
  assert.equal(finalAccount.get("account_lifecycle_status"), "ACTIVE");
  assert.equal(finalAccount.get("active_provisioning_request_id"), null);
  assert.equal(finalAccount.get("provisioning_lease_owner_id"), null);
  assert.equal(finalRequest.get("status"), "COMPLETED");
  assert.equal(finalRequest.get("auth_uid"), UID);
  assert.equal(finalCrosswalk.get("provisioning_request_id"), REQUEST);
  assert.equal(createCalls, 1);
  assert.equal(enableCalls, 2);
});

test.after(async () => {
  await firestore?.recursiveDelete(firestore.doc("user_accounts/" + OWNER));
  await firestore?.doc("identity_crosswalks/" + UID).delete();
  await firestore?.terminate();
});
