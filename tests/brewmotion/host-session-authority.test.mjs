import test from "node:test";
import assert from "node:assert/strict";
import { createHostSessionAuthority } from "../../tools/host-session-authority/src/host-session-authority.mjs";

function fixture(overrides = {}) {
  const calls = [];
  const persistence = {
    async runCreateBrewSessionTransaction(work) {
      calls.push("create-tx:begin");
      const tx = {
        async resolveOwnerActor() {
          calls.push("resolve-actor");
          return { ownerScopeId: "actor-1", ownerActorId: "actor-1", lifecycleStatus: "ACTIVE", oneToOneVerified: true };
        },
        async createBrewSession(input) {
          calls.push("create-parent");
          assert.equal(input.ownerActorId, "actor-1");
          return { sessionId: input.sessionId, sessionDocumentId: "doc-1", replay: false };
        },
        async stageOpenGate(input) {
          calls.push("stage-open-gate");
          assert.equal(input.sessionDocumentId, "doc-1");
          return { ownerScopeId: input.ownerScopeId, sessionId: input.sessionId, status: "OPEN" };
        }
      };
      const result = await work(tx);
      calls.push("create-tx:commit");
      return result;
    },
    async runHostCancelTransaction(work) {
      calls.push("cancel-tx:begin");
      const tx = {
        async assertSessionOwner() {
          calls.push("assert-owner");
          return { authorized: true, ownerScopeId: "actor-1", sessionDocumentId: "doc-1" };
        },
        async stageHostCancel(input) {
          calls.push("stage-cancel-gate");
          return {
            allowed: true,
            replay: false,
            nextGate: {
              status: "CANCEL_COMMITTED",
              sessionId: input.sessionId,
              ownerScopeId: input.ownerScopeId,
              winnerKind: "HOST_CANCEL",
              winningOperationId: input.operationId,
              requestFingerprint: input.requestFingerprint,
              committedAtMs: input.committedAtMs,
              result: input.result
            }
          };
        },
        async persistHostCancelResult() {
          calls.push("persist-cancel-result");
        }
      };
      const result = await work(tx);
      calls.push("cancel-tx:commit");
      return result;
    },
    ...overrides.persistence
  };
  const timerAuthority = {
    async commitTransition(input) {
      calls.push("timer-start");
      return { accepted: true, ...input };
    }
  };
  const authority = createHostSessionAuthority({
    persistence,
    timerAuthority,
    readServerUtcMs: () => 123456,
    ...overrides.dependencies
  });
  return { authority, calls };
}

test("createBrewSession creates parent and OPEN Gate in one transaction", async () => {
  const { authority, calls } = fixture();
  const result = await authority.createBrewSession({ sessionId: "session-1", operationId: "create-op-1", sessionDraft: { source: "manual" } });
  assert.equal(result.gateStatus, "OPEN");
  assert.deepEqual(calls, [
    "create-tx:begin", "resolve-actor", "create-parent", "stage-open-gate", "create-tx:commit"
  ]);
});

test("createBrewSession rejects caller-supplied owner identity", async () => {
  const { authority, calls } = fixture();
  await assert.rejects(
    authority.createBrewSession({ sessionId: "session-1", operationId: "create-op-1", sessionDraft: { owner_actor_id: "forged" } }),
    { code: "HOST_SESSION_OWNER_INJECTION_REJECTED" }
  );
  assert.deepEqual(calls, []);
});

test("unverified Actor mapping prevents parent creation", async () => {
  const { authority, calls } = fixture({
    persistence: {
      async runCreateBrewSessionTransaction(work) {
        return work({
          async resolveOwnerActor() {
            return { ownerScopeId: "actor-1", ownerActorId: "actor-1", lifecycleStatus: "INACTIVE", oneToOneVerified: true };
          },
          async createBrewSession() { calls.push("unexpected-parent-write"); },
          async stageOpenGate() { calls.push("unexpected-gate-write"); }
        });
      }
    }
  });
  await assert.rejects(authority.createBrewSession({ sessionId: "session-1", operationId: "create-op-1", sessionDraft: {} }), { code: "HOST_OWNER_ACTOR_UNVERIFIED" });
  assert.deepEqual(calls, []);
});

test("Gate initialization failure rejects the whole create transaction callback", async () => {
  let committed = false;
  const { authority } = fixture({
    persistence: {
      async runCreateBrewSessionTransaction(work) {
        const result = await work({
          async resolveOwnerActor() {
            return { ownerScopeId: "actor-1", ownerActorId: "actor-1", lifecycleStatus: "ACTIVE", oneToOneVerified: true };
          },
          async createBrewSession(input) {
            return { sessionId: input.sessionId, sessionDocumentId: "doc-1", replay: false };
          },
          async stageOpenGate() { return null; }
        });
        committed = true;
        return result;
      }
    }
  });
  await assert.rejects(authority.createBrewSession({ sessionId: "session-1", operationId: "create-op-1", sessionDraft: {} }), { code: "HOST_SESSION_GATE_INITIALIZATION_UNVERIFIED" });
  assert.equal(committed, false);
});


test("exact BrewSession create retry returns the existing verified Gate without a duplicate Gate write", async () => {
  const calls = [];
  const { authority } = fixture({
    persistence: {
      async runCreateBrewSessionTransaction(work) {
        return work({
          async resolveOwnerActor() {
            return { ownerScopeId: "actor-1", ownerActorId: "actor-1", lifecycleStatus: "ACTIVE", oneToOneVerified: true };
          },
          async createBrewSession(input) {
            calls.push(input.operationId);
            return {
              sessionId: input.sessionId,
              sessionDocumentId: "doc-1",
              replay: true,
              existingGate: { ownerScopeId: "actor-1", sessionId: "session-1", status: "OPEN" }
            };
          },
          async stageOpenGate() { calls.push("unexpected-gate-create"); }
        });
      }
    }
  });
  const result = await authority.createBrewSession({
    sessionId: "session-1", operationId: "create-op-1", sessionDraft: {}
  });
  assert.equal(result.replay, true);
  assert.equal(result.gateStatus, "OPEN");
  assert.deepEqual(calls, ["create-op-1"]);
});

test("Host Cancel stages shared Gate and Host result in the same transaction", async () => {
  const { authority, calls } = fixture();
  const result = await authority.cancelSession({ sessionId: "session-1", operationId: "cancel-op-1", reason: "USER_CANCELLED" });
  assert.equal(result.replay, false);
  assert.deepEqual(calls, [
    "cancel-tx:begin", "assert-owner", "stage-cancel-gate", "persist-cancel-result", "cancel-tx:commit"
  ]);
});

test("Host Cancel does not persist a second result on exact replay", async () => {
  const calls = [];
  const { authority } = fixture({
    persistence: {
      async runHostCancelTransaction(work) {
        return work({
          async assertSessionOwner() {
            return { authorized: true, ownerScopeId: "actor-1", sessionDocumentId: "doc-1" };
          },
          async stageHostCancel() {
            return {
              allowed: true,
              replay: true,
              result: {
                sessionId: "session-1",
                operationId: "cancel-op-1",
                status: "CANCELLED",
                reason: "USER_CANCELLED",
                committedAtMs: 123455
              }
            };
          },
          async persistHostCancelResult() { calls.push("unexpected-write"); }
        });
      }
    }
  });
  const result = await authority.cancelSession({ sessionId: "session-1", operationId: "cancel-op-1" });
  assert.equal(result.replay, true);
  assert.deepEqual(calls, []);
});

test("Timer START authorization delegates to the existing Timer Authority service", async () => {
  const { authority, calls } = fixture();
  const result = await authority.authorizeTimerStart({
    sessionId: "session-1", operationId: "start-op-1", expectedSequence: 0
  });
  assert.equal(result.command, "START");
  assert.ok(calls.includes("timer-start"));
});

test("invalid server UTC prevents Host Cancel writes", async () => {
  const { authority, calls } = fixture({
    dependencies: { readServerUtcMs: () => Number.NaN }
  });
  await assert.rejects(authority.cancelSession({ sessionId: "session-1", operationId: "cancel-op-1" }), { code: "HOST_SERVER_TIME_UNVERIFIED" });
  assert.deepEqual(calls, ["cancel-tx:begin", "assert-owner"]);
});


test("createBrewSession requires the adapter to classify exact replay explicitly", async () => {
  let gateWrites = 0;
  const { authority } = fixture({
    persistence: {
      async runCreateBrewSessionTransaction(work) {
        return work({
          async resolveOwnerActor() {
            return { ownerScopeId: "actor-1", ownerActorId: "actor-1", lifecycleStatus: "ACTIVE", oneToOneVerified: true };
          },
          async createBrewSession(input) {
            return { sessionId: input.sessionId, sessionDocumentId: "doc-1" };
          },
          async stageOpenGate() { gateWrites += 1; return null; }
        });
      }
    }
  });
  await assert.rejects(
    authority.createBrewSession({ sessionId: "session-1", operationId: "create-op-1", sessionDraft: {} }),
    { code: "HOST_SESSION_CREATE_RESULT_UNVERIFIED" }
  );
  assert.equal(gateWrites, 0);
});

test("createBrewSession deeply freezes the JSON draft before passing it to persistence", async () => {
  let checked = false;
  const { authority } = fixture({
    persistence: {
      async runCreateBrewSessionTransaction(work) {
        return work({
          async resolveOwnerActor() {
            return { ownerScopeId: "actor-1", ownerActorId: "actor-1", lifecycleStatus: "ACTIVE", oneToOneVerified: true };
          },
          async createBrewSession(input) {
            assert.equal(Object.isFrozen(input.sessionDraft), true);
            assert.equal(Object.isFrozen(input.sessionDraft.preferences), true);
            assert.throws(() => { input.sessionDraft.preferences.grind = 99; }, TypeError);
            checked = true;
            return { sessionId: input.sessionId, sessionDocumentId: "doc-1", replay: false };
          },
          async stageOpenGate(input) {
            return { ownerScopeId: input.ownerScopeId, sessionId: input.sessionId, status: "OPEN" };
          }
        });
      }
    }
  });
  await authority.createBrewSession({
    sessionId: "session-1",
    operationId: "create-op-1",
    sessionDraft: { preferences: { grind: 14 } }
  });
  assert.equal(checked, true);
});

test("createBrewSession rejects cyclic or non-JSON draft data before opening a transaction", async () => {
  const { authority, calls } = fixture();
  const cyclic = {};
  cyclic.self = cyclic;
  await assert.rejects(
    authority.createBrewSession({ sessionId: "session-1", operationId: "create-op-1", sessionDraft: cyclic }),
    { code: "HOST_SESSION_INPUT_INVALID" }
  );
  await assert.rejects(
    authority.createBrewSession({ sessionId: "session-1", operationId: "create-op-1", sessionDraft: { value: 1n } }),
    { code: "HOST_SESSION_INPUT_INVALID" }
  );
  assert.deepEqual(calls, []);
});

test("Host Cancel rejects a replay result that does not match the exact request", async () => {
  let resultWrites = 0;
  const { authority } = fixture({
    persistence: {
      async runHostCancelTransaction(work) {
        return work({
          async assertSessionOwner() {
            return { authorized: true, ownerScopeId: "actor-1", sessionDocumentId: "doc-1" };
          },
          async stageHostCancel() {
            return {
              allowed: true,
              replay: true,
              result: {
                sessionId: "session-1",
                operationId: "cancel-op-1",
                status: "CANCELLED",
                reason: "DIFFERENT_REASON",
                committedAtMs: 123456
              }
            };
          },
          async persistHostCancelResult() { resultWrites += 1; }
        });
      }
    }
  });
  await assert.rejects(
    authority.cancelSession({ sessionId: "session-1", operationId: "cancel-op-1", reason: "USER_CANCELLED" }),
    { code: "HOST_CANCEL_RESULT_UNVERIFIED" }
  );
  assert.equal(resultWrites, 0);
});

test("Host Cancel refuses a malformed Gate winner before persisting the Host result", async () => {
  let resultWrites = 0;
  const { authority } = fixture({
    persistence: {
      async runHostCancelTransaction(work) {
        return work({
          async assertSessionOwner() {
            return { authorized: true, ownerScopeId: "actor-1", sessionDocumentId: "doc-1" };
          },
          async stageHostCancel(input) {
            return {
              allowed: true,
              replay: false,
              nextGate: {
                status: "CANCEL_COMMITTED",
                ownerScopeId: input.ownerScopeId,
                sessionId: input.sessionId,
                winnerKind: "TIMER_START",
                winningOperationId: input.operationId,
                requestFingerprint: input.requestFingerprint,
                committedAtMs: input.committedAtMs,
                result: input.result
              }
            };
          },
          async persistHostCancelResult() { resultWrites += 1; }
        });
      }
    }
  });
  await assert.rejects(
    authority.cancelSession({ sessionId: "session-1", operationId: "cancel-op-1" }),
    { code: "HOST_CANCEL_GATE_TRANSITION_UNVERIFIED" }
  );
  assert.equal(resultWrites, 0);
});


test("createBrewSession rejects lossy JSON values, sparse arrays, accessors and provider objects", async () => {
  const { authority, calls } = fixture();
  const accessor = {};
  Object.defineProperty(accessor, "value", {
    enumerable: true,
    get() { return "not a data property"; }
  });
  const symbolKey = { [Symbol("hidden")]: "value" };
  const sparse = { values: new Array(2) };
  const invalidDrafts = [
    { value: undefined },
    { value: () => "hidden" },
    { value: Symbol("hidden") },
    symbolKey,
    sparse,
    { createdAt: new Date("2026-11-28T00:00:00Z") },
    accessor
  ];
  for (const sessionDraft of invalidDrafts) {
    await assert.rejects(
      authority.createBrewSession({ sessionId: "session-1", operationId: "invalid-draft", sessionDraft }),
      { code: "HOST_SESSION_INPUT_INVALID" }
    );
  }
  assert.deepEqual(calls, []);
});


function createIdentityGateFixture(resolveOwnerActor) {
  const calls = [];
  const persistence = {
    async runCreateBrewSessionTransaction(work) {
      calls.push("transaction:begin");
      const result = await work({
        async resolveOwnerActor() {
          calls.push("resolve-owner-actor");
          return resolveOwnerActor();
        },
        async createBrewSession() {
          calls.push("create-parent-writer");
          return { sessionId: "session-local-test", sessionDocumentId: "doc-remote-test", replay: false };
        },
        async stageOpenGate(input) {
          calls.push("open-gate-writer");
          return { ownerScopeId: input.ownerScopeId, sessionId: input.sessionId, status: "OPEN" };
        }
      });
      calls.push("transaction:commit");
      return result;
    },
    async runHostCancelTransaction() {
      throw new Error("Host Cancel is not used by these create-gate tests");
    }
  };
  const authority = createHostSessionAuthority({
    persistence,
    timerAuthority: {
      async commitTransition(input) { return { accepted: true, ...input }; }
    },
    readServerUtcMs: () => 123456
  });
  return { authority, calls };
}

test("Local Actor only: createBrewSession rejects local-only identity before parent and Gate writers", async () => {
  const { authority, calls } = createIdentityGateFixture(() => ({
    ownerScopeId: "local-actor-001",
    ownerActorId: "local-actor-001",
    lifecycleStatus: "LOCAL",
    oneToOneVerified: false
  }));

  await assert.rejects(
    authority.createBrewSession({
      sessionId: "session-local-test",
      operationId: "create-local-001",
      sessionDraft: { source: "local-only" }
    }),
    { code: "HOST_OWNER_ACTOR_UNVERIFIED" }
  );
  assert.deepEqual(calls, ["transaction:begin", "resolve-owner-actor"]);
  assert.equal(calls.includes("create-parent-writer"), false);
  assert.equal(calls.includes("open-gate-writer"), false);
  assert.equal(calls.includes("transaction:commit"), false);
});

test("missing authenticated UID: adapter identity resolution failure prevents parent and Gate writers", async () => {
  const { authority, calls } = createIdentityGateFixture(() => {
    const error = new Error("AUTHENTICATED_UID_REQUIRED");
    error.code = "AUTHENTICATED_UID_REQUIRED";
    throw error;
  });

  await assert.rejects(
    authority.createBrewSession({
      sessionId: "session-no-auth",
      operationId: "create-no-auth",
      sessionDraft: {}
    }),
    { code: "AUTHENTICATED_UID_REQUIRED" }
  );
  assert.deepEqual(calls, ["transaction:begin", "resolve-owner-actor"]);
  assert.equal(calls.includes("create-parent-writer"), false);
  assert.equal(calls.includes("open-gate-writer"), false);
  assert.equal(calls.includes("transaction:commit"), false);
});

test("oneToOneVerified false: cloud BrewSession creation is rejected before parent and Gate writers", async () => {
  const { authority, calls } = createIdentityGateFixture(() => ({
    ownerScopeId: "cloud-actor-001",
    ownerActorId: "cloud-actor-001",
    lifecycleStatus: "ACTIVE",
    oneToOneVerified: false
  }));

  await assert.rejects(
    authority.createBrewSession({
      sessionId: "session-unverified",
      operationId: "create-unverified",
      sessionDraft: {}
    }),
    { code: "HOST_OWNER_ACTOR_UNVERIFIED" }
  );
  assert.deepEqual(calls, ["transaction:begin", "resolve-owner-actor"]);
  assert.equal(calls.includes("create-parent-writer"), false);
  assert.equal(calls.includes("open-gate-writer"), false);
  assert.equal(calls.includes("transaction:commit"), false);
});

test("missing oneToOneVerified ownership proof: HostSessionAuthority fails closed before writes", async () => {
  const { authority, calls } = createIdentityGateFixture(() => ({
    ownerScopeId: "cloud-actor-001",
    ownerActorId: "cloud-actor-001",
    lifecycleStatus: "ACTIVE"
  }));

  await assert.rejects(
    authority.createBrewSession({
      sessionId: "session-proof-missing",
      operationId: "create-proof-missing",
      sessionDraft: {}
    }),
    { code: "HOST_OWNER_ACTOR_UNVERIFIED" }
  );
  assert.deepEqual(calls, ["transaction:begin", "resolve-owner-actor"]);
  assert.equal(calls.includes("create-parent-writer"), false);
  assert.equal(calls.includes("open-gate-writer"), false);
  assert.equal(calls.includes("transaction:commit"), false);
});

test("caller-supplied Local Actor ID as ownerActorId is rejected before opening persistence transaction", async () => {
  const { authority, calls } = createIdentityGateFixture(() => ({
    ownerScopeId: "cloud-actor-verified",
    ownerActorId: "cloud-actor-verified",
    lifecycleStatus: "ACTIVE",
    oneToOneVerified: true
  }));

  await assert.rejects(
    authority.createBrewSession({
      sessionId: "session-client-owner",
      operationId: "create-client-owner",
      ownerActorId: "local-actor-001",
      sessionDraft: {}
    }),
    { code: "HOST_SESSION_OWNER_INJECTION_REJECTED" }
  );
  assert.deepEqual(calls, []);
});
