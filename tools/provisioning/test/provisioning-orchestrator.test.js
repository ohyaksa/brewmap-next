import test from "node:test";
import assert from "node:assert/strict";
import { createProvisioningOrchestrator } from "../src/provisioning-orchestrator.js";
import { deriveProvisioningAuthUid } from "../src/identity.js";

const OWNER = "usr1_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const REQUEST = "prv_11111111-1111-4111-8111-111111111111";
const OTHER_REQUEST = "prv_22222222-2222-4222-8222-222222222222";
const UID = deriveProvisioningAuthUid(REQUEST);
const OTHER_UID = deriveProvisioningAuthUid(OTHER_REQUEST);
const EMAIL = "user123@synthetic.invalid";

function makeHarness(options = {}) {
  const calls = [];
  const authState = {
    user: options.initialAuthUser ? { ...options.initialAuthUser } : null,
    aliasUser: options.initialAliasUser ? { ...options.initialAliasUser } : null,
    createCount: 0,
    setDisabledCount: 0
  };
  const state = {
    requestStatus: options.initialRequestStatus ?? "REQUESTED",
    claim: { acquired: true, generation: 7 },
    complete: { completed: true, replay: false },
    releaseCalls: [],
    markFailedCalls: []
  };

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
          status: state.requestStatus
        }
      };
    },
    async claim(input) {
      calls.push(["CLAIM", input]);
      return state.claim;
    },
    async recordAuthCreated(input) {
      calls.push(["AUTH_CREATED", input]);
      return { recorded: true, replay: false };
    },
    async persistAuthUidAndCrosswalk(input) {
      calls.push(["T2", input]);
      if (options.failCrosswalk) throw Object.assign(new Error("private"), { code: "CROSSWALK_TRANSACTION_FAILED" });
      return { linked: true, replay: false };
    },
    async transitionLifecycle(input) {
      calls.push(["ACTIVATING", input]);
      return { transitioned: true, replay: false };
    },
    async completeProvisioning(input) {
      calls.push(["T3_COMPLETE", input]);
      return state.complete;
    },
    async release(input) {
      calls.push(["RELEASE", input]);
      state.releaseCalls.push(input);
      return { released: true };
    },
    async markFailed(input) {
      state.markFailedCalls.push(input);
      throw new Error("Orchestrator must not call markFailed automatically");
    }
  };

  const authAdmin = {
    async findByEmail(email) {
      calls.push(["AUTH_FIND_BY_ALIAS", email]);
      if (authState.aliasUser) return { ...authState.aliasUser };
      if (authState.user?.email === email) return { ...authState.user };
      return null;
    },
    async createUser(input) {
      calls.push(["AUTH_CREATE", { ...input, password: "[REDACTED]" }]);
      authState.createCount += 1;
      authState.user = {
        uid: input.uid,
        email: input.email,
        disabled: input.disabled
      };
      authState.aliasUser = authState.user;
      if (options.unknownCreate) throw new Error("provider timeout with private details");
      return { uid: input.uid };
    },
    async getUserByUid(uid) {
      calls.push(["AUTH_GET_BY_UID", uid]);
      if (!authState.user || authState.user.uid !== uid) return null;
      return { ...authState.user };
    },
    async setDisabled({ uid, disabled }) {
      calls.push(["AUTH_SET_DISABLED", { uid, disabled }]);
      authState.setDisabledCount += 1;
      if (options.failEnable) throw new Error("provider network error with private details");
      if (!authState.user || authState.user.uid !== uid) throw new Error("AUTH_USER_MISSING");
      authState.user.disabled = disabled;
      if (options.enableThenThrow) throw new Error("provider timeout after applying state");
    }
  };

  const orchestrator = createProvisioningOrchestrator({
    repository,
    ownerIdAllocator: {
      async allocate({ canonicalUserId }) {
        calls.push(["OWNER_ALLOCATE", canonicalUserId]);
        return OWNER;
      }
    },
    aliasResolver: {
      async resolve({ canonicalUserId }) {
        calls.push(["ALIAS_RESOLVE", canonicalUserId]);
        return canonicalUserId + "@synthetic.invalid";
      }
    },
    authAdmin,
    masterAuth: {
      async assertMasterMfa(input) {
        calls.push(["MASTER_MFA", input.actorId]);
        if (options.failMfa) throw new Error("private MFA detail");
        return true;
      }
    },
    createRequestId: () => REQUEST,
    createLeaseOwnerId: () => "test-worker-id"
  });

  return { orchestrator, calls, authState, state };
}

const validInput = () => ({
  userId: "User123",
  actorId: "master-1",
  mfaProof: "synthetic-proof",
  temporaryPassword: "123456"
});

function errorCode(promise, expected) {
  return assert.rejects(promise, error => error?.code === expected && error.message === expected);
}

test("orchestrates T0 -> claim -> deterministic Auth UID -> T2 -> lifecycle -> Auth enable -> T3 in order", async () => {
  const h = makeHarness();
  const result = await h.orchestrator.provision(validInput());
  assert.deepEqual(result, { status: "COMPLETED", requestId: REQUEST, replay: false });
  const names = h.calls.map(row => row[0]);
  const expected = [
    "MASTER_MFA",
    "OWNER_ALLOCATE",
    "ALIAS_RESOLVE",
    "T0",
    "CLAIM",
    "AUTH_GET_BY_UID",
    "AUTH_FIND_BY_ALIAS",
    "AUTH_CREATE",
    "AUTH_GET_BY_UID",
    "AUTH_CREATED",
    "T2",
    "ACTIVATING",
    "AUTH_GET_BY_UID",
    "AUTH_SET_DISABLED",
    "AUTH_GET_BY_UID",
    "T3_COMPLETE"
  ];
  assert.deepEqual(names, expected);
  assert.equal(h.authState.createCount, 1);
  assert.equal(h.authState.setDisabledCount, 1);
  assert.equal(h.state.releaseCalls.length, 0);
  assert.equal(h.state.markFailedCalls.length, 0);
  const createCall = h.calls.find(row => row[0] === "AUTH_CREATE")[1];
  assert.equal(createCall.uid, UID);
  assert.equal(createCall.email, EMAIL);
  assert.equal(createCall.disabled, true);
  assert.equal(Object.hasOwn(createCall, "provisioningRequestId"), false);
  assert.equal(Object.hasOwn(createCall, "ownerUserId"), false);
  assert.equal(Object.hasOwn(createCall, "authUid"), false);
  const recordCall = h.calls.find(row => row[0] === "AUTH_CREATED")[1];
  assert.equal(recordCall.authUid, UID);
  assert.equal(recordCall.internalAlias, EMAIL);
  const completionCall = h.calls.find(row => row[0] === "T3_COMPLETE")[1];
  assert.equal(completionCall.authUid, UID);
  assert.equal(completionCall.internalAlias, EMAIL);
});

test("ambiguous Auth create is reconciled by the same expected UID and never blindly repeated", async () => {
  const h = makeHarness({ unknownCreate: true });
  const result = await h.orchestrator.provision(validInput());
  assert.equal(result.status, "COMPLETED");
  assert.equal(h.authState.createCount, 1);
  assert.equal(h.calls.filter(row => row[0] === "AUTH_CREATE").length, 1);
  assert.equal(h.calls.filter(row => row[0] === "AUTH_GET_BY_UID").length, 4);
  assert.equal(h.calls.filter(row => row[0] === "AUTH_FIND_BY_ALIAS").length, 1);
});

test("an alias already owned by a different Auth UID fails closed before create", async () => {
  const h = makeHarness({
    initialAliasUser: {
      uid: OTHER_UID,
      email: EMAIL,
      disabled: true
    }
  });
  await errorCode(h.orchestrator.provision(validInput()), "AUTH_ALIAS_UID_CONFLICT");
  assert.equal(h.authState.createCount, 0);
  assert.equal(h.calls.some(row => row[0] === "AUTH_CREATED"), false);
  assert.equal(h.calls.some(row => row[0] === "T2"), false);
  assert.equal(h.state.releaseCalls.length, 1);
  assert.deepEqual(h.state.releaseCalls[0], {
    ownerUserId: OWNER,
    requestId: REQUEST,
    leaseOwnerId: "worker-test-worker-id",
    claimGeneration: 7
  });
  assert.equal(h.state.markFailedCalls.length, 0);
});

test("the expected Auth UID cannot be adopted when its email does not match the immutable alias", async () => {
  const h = makeHarness({
    initialAuthUser: {
      uid: UID,
      email: "different@synthetic.invalid",
      disabled: true
    }
  });
  await errorCode(h.orchestrator.provision(validInput()), "AUTH_UID_EMAIL_READBACK_MISMATCH");
  assert.equal(h.authState.createCount, 0);
  assert.equal(h.calls.some(row => row[0] === "AUTH_FIND_BY_ALIAS"), false);
  assert.equal(h.calls.some(row => row[0] === "AUTH_CREATED"), false);
  assert.equal(h.state.releaseCalls.length, 1);
});

test("an existing expected UID and exact alias are reconciled without creating another Auth user", async () => {
  const h = makeHarness({
    initialAuthUser: { uid: UID, email: EMAIL, disabled: true }
  });
  const result = await h.orchestrator.provision(validInput());
  assert.equal(result.status, "COMPLETED");
  assert.equal(h.authState.createCount, 0);
  assert.equal(h.calls.some(row => row[0] === "AUTH_FIND_BY_ALIAS"), false);
  assert.equal(h.calls.some(row => row[0] === "AUTH_CREATE"), false);
});

test("ambiguous Auth enable is accepted only after readback proves enabled", async () => {
  const h = makeHarness({ enableThenThrow: true });
  const result = await h.orchestrator.provision(validInput());
  assert.equal(result.status, "COMPLETED");
  assert.equal(h.authState.user.disabled, false);
  assert.equal(h.authState.setDisabledCount, 1);
  assert.equal(h.calls.filter(row => row[0] === "AUTH_GET_BY_UID").length, 4);
  assert.equal(h.calls.at(-1)[0], "T3_COMPLETE");
  assert.equal(h.state.releaseCalls.length, 0);
  assert.equal(h.state.markFailedCalls.length, 0);
});

test("failed Auth enable readback remains recoverable and does not mark FAILED", async () => {
  const h = makeHarness({ failEnable: true });
  await errorCode(h.orchestrator.provision(validInput()), "AUTH_ENABLE_NOT_CONFIRMED");
  assert.equal(h.calls.some(row => row[0] === "T3_COMPLETE"), false);
  assert.equal(h.state.releaseCalls.length, 1);
  assert.equal(h.state.markFailedCalls.length, 0);
  assert.equal(h.authState.createCount, 1);
});

test("completed T0 replay returns without claiming or calling Firebase Auth", async () => {
  const h = makeHarness({ initialRequestStatus: "COMPLETED" });
  const result = await h.orchestrator.provision(validInput());
  assert.deepEqual(result, { status: "COMPLETED", requestId: REQUEST, replay: true });
  assert.equal(h.calls.some(row => row[0] === "CLAIM"), false);
  assert.equal(h.calls.some(row => row[0].startsWith("AUTH_")), false);
});

test("malformed Request ID is rejected before Master MFA, Repository and Auth", async () => {
  const h = makeHarness();
  await errorCode(
    h.orchestrator.provision({ ...validInput(), requestId: "not-a-request" }),
    "REQUEST_ID_FORMAT_INVALID"
  );
  assert.equal(h.calls.length, 0);
});

test("Master MFA failure occurs before owner allocation, T0 and Auth", async () => {
  const h = makeHarness({ failMfa: true });
  await errorCode(h.orchestrator.provision(validInput()), "MASTER_MFA_REQUIRED");
  assert.equal(h.calls.some(row => row[0] === "OWNER_ALLOCATE"), false);
  assert.equal(h.calls.some(row => row[0] === "T0"), false);
  assert.equal(h.calls.some(row => row[0].startsWith("AUTH_")), false);
});

test("caller-supplied owner, Auth UID or internal alias is rejected", async () => {
  const h = makeHarness();
  await errorCode(
    h.orchestrator.provision({ ...validInput(), owner_user_id: OWNER }),
    "PROVISIONING_IDENTITY_INJECTION_REJECTED"
  );
  assert.equal(h.calls.length, 0);
});

test("identity configuration failure blocks before the first Repository write", async () => {
  const broken = createProvisioningOrchestrator({
    repository: {
      createOrReadRequest: async () => { throw new Error("must not run"); },
      claim: async () => { throw new Error("must not run"); },
      recordAuthCreated: async () => {},
      persistAuthUidAndCrosswalk: async () => {},
      transitionLifecycle: async () => {},
      completeProvisioning: async () => {},
      release: async () => {}
    },
    ownerIdAllocator: { async allocate() { throw new Error("unconfigured HMAC secret"); } },
    aliasResolver: { async resolve() { return "x@synthetic.invalid"; } },
    authAdmin: {
      async findByEmail() { return null; },
      async createUser() { throw new Error("must not run"); },
      async getUserByUid() { return null; },
      async setDisabled() {}
    },
    masterAuth: { async assertMasterMfa() {} },
    createRequestId: () => REQUEST,
    createLeaseOwnerId: () => "test-worker-id"
  });
  await errorCode(broken.provision(validInput()), "PROVISIONING_IDENTITY_CONFIGURATION_UNAVAILABLE");
});
