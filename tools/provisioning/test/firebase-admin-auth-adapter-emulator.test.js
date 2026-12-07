import test from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { createFirebaseAdminAuthProvisioningAdapter } from "../src/firebase-admin-auth-adapter.js";
import { createProvisioningOrchestrator } from "../src/provisioning-orchestrator.js";
import { deriveProvisioningAuthUid } from "../src/identity.js";

const PROJECT = "demo-brewmap-next";
const REQUEST = "prv_77777777-7777-4777-8777-777777777777";
const OTHER_REQUEST = "prv_88888888-8888-4888-8888-888888888888";
const UID = deriveProvisioningAuthUid(REQUEST);
const OTHER_UID = deriveProvisioningAuthUid(OTHER_REQUEST);
const EMAIL = "user789@auth-emulator.invalid";

let app;
let rawAuth;
let adapter;
let createAttempts;
let failAfterAuthCreate;
const createdUids = new Set();

function makeRepository({ status = "REQUESTED" } = {}) {
  const calls = [];
  const repository = {
    async createOrReadRequest(input) {
      calls.push(["T0", input]);
      return {
        created: true,
        replay: false,
        request: {
          request_id: input.requestId,
          owner_user_id: input.ownerUserId,
          canonical_user_id: input.canonicalUserId,
          status
        }
      };
    },
    async claim(input) {
      calls.push(["CLAIM", input]);
      return { acquired: true, generation: 1 };
    },
    async recordAuthCreated(input) {
      calls.push(["AUTH_CREATED", input]);
      const user = await adapter.getUserByUid(input.authUid);
      return {
        recorded: true,
        replay: false,
        verified: user?.email === input.internalAlias
      };
    },
    async persistAuthUidAndCrosswalk(input) {
      calls.push(["T2", input]);
      return { linked: true, replay: false };
    },
    async transitionLifecycle(input) {
      calls.push(["ACTIVATING", input]);
      return { transitioned: true, replay: false };
    },
    async completeProvisioning(input) {
      calls.push(["T3_COMPLETE", input]);
      const user = await adapter.getUserByUid(input.authUid);
      return user?.email === input.internalAlias && user.disabled === false
        ? { completed: true, replay: false }
        : { completed: false, replay: false };
    },
    async release(input) {
      calls.push(["RELEASE", input]);
      return { released: true };
    }
  };
  return { repository, calls };
}

function makeOrchestrator({ alias = EMAIL, initialStatus = "REQUESTED", authPort = null } = {}) {
  const { repository, calls } = makeRepository({ status: initialStatus });
  const port = authPort || Object.freeze({
    ...adapter,
    async createUser(input) {
      createAttempts += 1;
      const result = await adapter.createUser(input);
      createdUids.add(result.uid);
      if (failAfterAuthCreate) {
        failAfterAuthCreate = false;
        throw new Error("synthetic lost create response after provider commit");
      }
      return result;
    }
  });
  return {
    calls,
    orchestrator: createProvisioningOrchestrator({
      repository,
      ownerIdAllocator: { async allocate() { return "usr1_CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC"; } },
      aliasResolver: { async resolve() { return alias; } },
      authAdmin: port,
      masterAuth: { async assertMasterMfa() { return true; } },
      createRequestId: () => REQUEST,
      createLeaseOwnerId: () => "auth-emulator-worker"
    })
  };
}

async function deleteUserIfPresent(uid) {
  try {
    await rawAuth.deleteUser(uid);
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
  }
  createdUids.delete(uid);
}

test.before(async () => {
  if (process.env.GCLOUD_PROJECT !== PROJECT ||
      !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error("DEMO_FIREBASE_AUTH_EMULATOR_REQUIRED");
  }
  app = initializeApp({ projectId: PROJECT }, "brewmap-admin-auth-emulator-test");
  rawAuth = getAuth(app);
  adapter = createFirebaseAdminAuthProvisioningAdapter({ auth: rawAuth });
});

test.beforeEach(async () => {
  await deleteUserIfPresent(UID);
  await deleteUserIfPresent(OTHER_UID);
  createAttempts = 0;
  failAfterAuthCreate = false;
});

test("Firebase Admin Auth Emulator supports UID-first create/readback and disabled-to-enabled lifecycle", async () => {
  const { orchestrator, calls } = makeOrchestrator();
  const result = await orchestrator.provision({
    userId: "User789",
    actorId: "master-emulator",
    mfaProof: "emulator-only",
    temporaryPassword: "123456"
  });

  assert.deepEqual(result, { status: "COMPLETED", requestId: REQUEST, replay: false });
  const user = await adapter.getUserByUid(UID);
  assert.deepEqual(user, { uid: UID, email: EMAIL, disabled: false });
  assert.equal(createAttempts, 1);
  assert.equal(calls.some(row => row[0] === "AUTH_CREATED"), true);
  assert.equal(calls.some(row => row[0] === "T2"), true);
  assert.equal(calls.at(-1)[0], "T3_COMPLETE");

  const replay = makeOrchestrator({ initialStatus: "COMPLETED" });
  const second = await replay.orchestrator.provision({
    userId: "User789",
    actorId: "master-emulator",
    mfaProof: "emulator-only",
    temporaryPassword: "123456"
  });
  assert.deepEqual(second, { status: "COMPLETED", requestId: REQUEST, replay: true });
  assert.equal(createAttempts, 1);
});

test("lost create response is reconciled by the same deterministic UID without a second create", async () => {
  failAfterAuthCreate = true;
  const { orchestrator } = makeOrchestrator();
  const result = await orchestrator.provision({
    userId: "User789",
    actorId: "master-emulator",
    mfaProof: "emulator-only",
    temporaryPassword: "123456"
  });
  assert.deepEqual(result, { status: "COMPLETED", requestId: REQUEST, replay: false });
  assert.equal(createAttempts, 1);
  assert.deepEqual(await adapter.getUserByUid(UID), {
    uid: UID, email: EMAIL, disabled: false
  });
});

test("an existing alias owned by a different UID is never adopted or rebound", async () => {
  const other = await rawAuth.createUser({
    uid: OTHER_UID,
    email: EMAIL,
    password: "123456",
    disabled: true
  });
  createdUids.add(other.uid);
  const { orchestrator, calls } = makeOrchestrator();
  await assert.rejects(
    () => orchestrator.provision({
      userId: "User789",
      actorId: "master-emulator",
      mfaProof: "emulator-only",
      temporaryPassword: "123456"
    }),
    error => error?.code === "AUTH_ALIAS_UID_CONFLICT"
  );
  assert.equal(createAttempts, 0);
  assert.equal(calls.some(row => row[0] === "AUTH_CREATED"), false);
  assert.equal((await adapter.getUserByUid(OTHER_UID)).email, EMAIL);
  assert.equal(await adapter.getUserByUid(UID), null);
});

test.after(async () => {
  await deleteUserIfPresent(UID);
  await deleteUserIfPresent(OTHER_UID);
  await deleteApp(app);
});
