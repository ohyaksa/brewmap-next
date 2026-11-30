import test from "node:test";
import assert from "node:assert/strict";
import { provisionUser } from "../src/provisioning-service.js";
import { ProvisioningStatus } from "../src/provisioning-state.js";

const OWNER = "usr1_" + "A".repeat(43);

function makeAdapters({
  failCrosswalk = false,
  unknownAuthCreate = false,
  failAuthEnable = false,
  failT3ResponseAfterCommit = false,
  failCompletionAudit = false,
  mfaPass = true,
  allowFailed = true
} = {}) {
  const requests = new Map();
  const accounts = new Map();
  const authUsers = new Map();
  const crosswalks = new Map();
  const audits = [];
  const events = [];
  let authCreates = 0;
  let crosswalkCreates = 0;
  let authEnables = 0;
  let authEnableFailure = failAuthEnable;
  let t3ResponsePending = failT3ResponseAfterCommit;

  function cloneRequest(request) { return request ? { ...request } : null; }
  function cloneAccount(account) { return account ? { ...account } : null; }
  function ensureFence({ ownerUserId, requestId, leaseOwnerId, claimGeneration }) {
    const account = accounts.get(ownerUserId);
    const request = requests.get(requestId);
    if (!account || !request ||
        account.activeProvisioningRequestId !== requestId ||
        account.leaseOwnerId !== leaseOwnerId ||
        account.generation !== claimGeneration ||
        request.claimGeneration !== claimGeneration ||
        request.ownerUserId !== ownerUserId) {
      throw new Error("LEASE_FENCE_MISMATCH");
    }
    return { account, request };
  }

  const repository = {
    async createOrReadRequest({ canonicalUserId, internalAlias, requestId }) {
      events.push("T0:createOrReadRequest");
      const existing = requests.get(requestId);
      if (existing) {
        if (existing.canonicalUserId !== canonicalUserId ||
            existing.internalAlias !== internalAlias ||
            existing.ownerUserId !== OWNER) {
          throw new Error("REQUEST_ID_REUSED_FOR_DIFFERENT_USER");
        }
        return {
          ownerUserId: OWNER,
          request: cloneRequest(existing),
          account: cloneAccount(accounts.get(OWNER)),
          replayed: true
        };
      }
      if (accounts.has(OWNER)) throw new Error("ACCOUNT_REQUEST_PAIR_INCOMPLETE");
      const account = {
        ownerUserId: OWNER,
        canonicalUserId,
        internalAlias,
        accountLifecycleStatus: "PENDING_ACTIVATION",
        authUid: null,
        activeProvisioningRequestId: requestId,
        leaseOwnerId: null,
        leaseExpiresAt: null,
        generation: 0
      };
      const request = {
        requestId,
        ownerUserId: OWNER,
        canonicalUserId,
        internalAlias,
        status: ProvisioningStatus.REQUESTED,
        authUid: null,
        attemptCount: 0,
        claimGeneration: 0,
        lastErrorCode: null
      };
      accounts.set(OWNER, account);
      requests.set(requestId, request);
      return {
        ownerUserId: OWNER,
        request: cloneRequest(request),
        account: cloneAccount(account),
        replayed: false
      };
    },
    async claim({ ownerUserId, requestId, leaseOwnerId, leaseMs }) {
      events.push("T1:claim");
      const account = accounts.get(ownerUserId);
      const request = requests.get(requestId);
      if (!account || !request || account.activeProvisioningRequestId !== requestId) {
        throw new Error("PARENT_REQUEST_LOCK_MISMATCH");
      }
      if (account.leaseOwnerId) return { acquired: false, reasonCode: "LEASE_HELD" };
      account.generation += 1;
      account.leaseOwnerId = leaseOwnerId;
      account.leaseExpiresAt = leaseMs;
      request.claimGeneration = account.generation;
      request.attemptCount += 1;
      return { acquired: true, generation: account.generation };
    },
    async recordAuthCreated(tuple) {
      events.push("A1:recordAuthCreated");
      const { request } = ensureFence(tuple);
      if (request.authUid && request.authUid !== tuple.authUid) {
        throw new Error("REQUEST_AUTH_UID_IMMUTABLE_CONFLICT");
      }
      request.authUid = tuple.authUid;
      request.status = ProvisioningStatus.AUTH_CREATED;
      return cloneRequest(request);
    },
    async persistAuthUidAndCrosswalk(tuple) {
      events.push("T2:persistAuthUidAndCrosswalk");
      const { account, request } = ensureFence(tuple);
      if (failCrosswalk) throw new Error("SIMULATED_CROSSWALK_FAILURE");
      if (request.authUid !== tuple.authUid) throw new Error("REQUEST_AUTH_UID_MISMATCH");
      const byUid = crosswalks.get(tuple.authUid);
      const byOwner = [...crosswalks.values()].find(row => row.ownerUserId === tuple.ownerUserId);
      if (byUid && byUid.ownerUserId !== tuple.ownerUserId) throw new Error("UID_ALREADY_MAPPED");
      if (byOwner && byOwner.authUid !== tuple.authUid) throw new Error("OWNER_ALREADY_MAPPED");
      if (!byUid) {
        crosswalks.set(tuple.authUid, {
          authUid: tuple.authUid,
          ownerUserId: tuple.ownerUserId,
          requestId: tuple.requestId
        });
        crosswalkCreates += 1;
      }
      account.authUid = tuple.authUid;
      request.status = ProvisioningStatus.CROSSWALK_CREATED;
      return cloneRequest(request);
    },
    async transitionLifecycle(tuple) {
      events.push("T3:transitionLifecycle:" + tuple.nextStatus);
      const { account, request } = ensureFence(tuple);
      if (account.accountLifecycleStatus !== tuple.expectedStatus) {
        throw new Error("ACCOUNT_LIFECYCLE_EXPECTED_STATE_MISMATCH");
      }
      if (request.status !== ProvisioningStatus.CROSSWALK_CREATED ||
          request.authUid !== account.authUid ||
          !crosswalks.has(request.authUid)) {
        throw new Error("CROSSWALK_NOT_CONFIRMED_FOR_LIFECYCLE");
      }
      account.accountLifecycleStatus = tuple.nextStatus;
      if (tuple.nextStatus === "ACTIVE") {
        request.status = ProvisioningStatus.COMPLETED;
        request.completedAt = "synthetic-timestamp";
        account.activeProvisioningRequestId = null;
        account.leaseOwnerId = null;
        account.leaseExpiresAt = null;
        if (t3ResponsePending) {
          t3ResponsePending = false;
          throw new Error("simulated T3 commit response loss");
        }
      }
      return {
        ownerUserId: tuple.ownerUserId,
        requestId: tuple.requestId,
        accountLifecycleStatus: account.accountLifecycleStatus,
        requestStatus: request.status
      };
    },
    async recordRecoverableFailure(tuple) {
      events.push("RECOVERABLE:" + tuple.nextStatus);
      const { request } = ensureFence(tuple);
      if (request.status !== tuple.expectedStatus) throw new Error("RECOVERABLE_STATUS_MISMATCH");
      request.status = tuple.nextStatus;
      request.lastErrorCode = tuple.safeErrorCode;
      return cloneRequest(request);
    },
    async release(tuple) {
      events.push("RELEASE");
      const { account } = ensureFence(tuple);
      account.leaseOwnerId = null;
      account.leaseExpiresAt = null;
      return { released: true };
    },
    async markFailed(tuple) {
      events.push("FAILED");
      const { account, request } = ensureFence({
        ...tuple,
        claimGeneration: tuple.expectedGeneration
      });
      if (!allowFailed || authUsers.size > 0 ||
          [...crosswalks.values()].some(row => row.ownerUserId === tuple.ownerUserId)) {
        throw new Error("FAILED_EXTERNAL_SIDE_EFFECT_UNVERIFIED");
      }
      request.status = ProvisioningStatus.FAILED;
      request.lastErrorCode = tuple.safeErrorCode;
      account.activeProvisioningRequestId = null;
      account.leaseOwnerId = null;
      account.leaseExpiresAt = null;
      return { failed: true };
    }
  };

  const auth = {
    async findByEmail(email) {
      events.push("Auth:findByEmail");
      return authUsers.get(email) || null;
    },
    async createUser({ email, password, disabled, provisioningRequestId }) {
      events.push("Auth:createUser");
      authCreates += 1;
      const user = {
        uid: "uid-test",
        email,
        disabled,
        provisioningRequestId,
        passwordWasPassed: typeof password === "string"
      };
      authUsers.set(email, user);
      if (unknownAuthCreate) throw new Error("simulated transport timeout");
      return user;
    },
    async setDisabled({ uid, disabled }) {
      events.push("Auth:setDisabled");
      if (authEnableFailure) throw new Error("simulated enable timeout");
      const user = [...authUsers.values()].find(row => row.uid === uid);
      if (!user) throw new Error("AUTH_USER_NOT_FOUND");
      user.disabled = disabled;
      if (!disabled) authEnables += 1;
    }
  };

  return {
    adapters: {
      repository,
      auth,
      config: { aliasDomain: "auth.fixture.com" },
      adminAuth: {
        async assertMasterMfa({ actorId, proof }) {
          events.push("MFA");
          if (!mfaPass || actorId !== "master-1" || proof !== "verified-mfa") {
            throw new Error("MASTER_MFA_REQUIRED");
          }
        }
      },
      audit: {
        async append(record) {
          events.push("Audit:" + record.event);
          if (failCompletionAudit && record.event === "PROVISIONING_COMPLETED") {
            throw new Error("AUDIT_UNAVAILABLE");
          }
          audits.push(record);
        }
      }
    },
    requests,
    accounts,
    audits,
    authUsers,
    crosswalks,
    events,
    get authCreates() { return authCreates; },
    get crosswalkCreates() { return crosswalkCreates; },
    get authEnables() { return authEnables; },
    setAuthEnableFailure(value) { authEnableFailure = value; }
  };
}

const input = (requestId, extra = {}) => ({
  userId: "User123",
  aliasDomain: "caller-controlled.invalid",
  actorId: "master-1",
  mfaProof: "verified-mfa",
  temporaryPassword: "123456",
  requestId,
  ...extra
});

test("provisions with T0 request-first ordering and atomic T3 completion", async () => {
  const mock = makeAdapters();
  const result = await provisionUser(input("prv_00000000-0000-4000-8000-000000000001"), mock.adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(result.ownerUserId, OWNER);
  assert.equal(result.authUid, "uid-test");
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.crosswalkCreates, 1);
  assert.equal(mock.authEnables, 1);
  assert.equal([...mock.authUsers.values()][0].email, "user123@auth.fixture.com",
    "caller-supplied aliasDomain must be ignored in favor of trusted server config");
  assert.ok(mock.events.indexOf("T0:createOrReadRequest") < mock.events.indexOf("T1:claim"));
  assert.ok(mock.events.indexOf("T1:claim") < mock.events.indexOf("Auth:createUser"));
  assert.ok(mock.events.indexOf("A1:recordAuthCreated") < mock.events.indexOf("T2:persistAuthUidAndCrosswalk"));
  assert.ok(mock.events.indexOf("T2:persistAuthUidAndCrosswalk") < mock.events.indexOf("T3:transitionLifecycle:ACTIVATING"));
  assert.ok(mock.events.indexOf("Auth:setDisabled") < mock.events.indexOf("T3:transitionLifecycle:ACTIVE"));
  assert.equal(mock.requests.get(result.requestId).status, ProvisioningStatus.COMPLETED);
  assert.equal(mock.accounts.get(OWNER).activeProvisioningRequestId, null);
  assert.equal(mock.accounts.get(OWNER).leaseOwnerId, null);
  assert.ok(mock.audits.every(row => !Object.hasOwn(row, "password") && !Object.hasOwn(row, "token")));
});

test("reconciles an Auth create timeout by request marker without duplicate creation", async () => {
  const mock = makeAdapters({ unknownAuthCreate: true });
  const result = await provisionUser(input("prv_00000000-0000-4000-8000-000000000002"), mock.adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.crosswalkCreates, 1);
});

test("failed Crosswalk transaction records PARTIAL and releases only the lease", async () => {
  const mock = makeAdapters({ failCrosswalk: true, allowFailed: false });
  await assert.rejects(
    () => provisionUser(input("prv_00000000-0000-4000-8000-000000000003"), mock.adapters),
    /SIMULATED_CROSSWALK_FAILURE/
  );
  const request = [...mock.requests.values()][0];
  const account = mock.accounts.get(OWNER);
  assert.equal(request.status, ProvisioningStatus.PARTIAL);
  assert.equal(request.authUid, "uid-test");
  assert.equal(account.activeProvisioningRequestId, request.requestId);
  assert.equal(account.leaseOwnerId, null);
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.authEnables, 0);
});

test("rejects request ID reuse for a different canonical user", async () => {
  const mock = makeAdapters();
  const requestId = "prv_00000000-0000-4000-8000-000000000004";
  await provisionUser(input(requestId), mock.adapters);
  await assert.rejects(
    () => provisionUser(input(requestId, { userId: "Other123" }), mock.adapters),
    /REQUEST_ID_REUSED_FOR_DIFFERENT_USER/
  );
});

test("requires a trusted server Alias Domain before T0", async () => {
  const mock = makeAdapters();
  delete mock.adapters.config.aliasDomain;
  await assert.rejects(
    () => provisionUser(input("prv_00000000-0000-4000-8000-000000000013"), mock.adapters),
    /TRUSTED_ALIAS_DOMAIN_CONFIGURATION_REQUIRED/
  );
  assert.equal(mock.events.includes("T0:createOrReadRequest"), false);
  assert.equal(mock.requests.size, 0);
});

test("requires Master MFA before T0 or any repository write", async () => {
  const mock = makeAdapters({ mfaPass: false });
  await assert.rejects(
    () => provisionUser(input("prv_00000000-0000-4000-8000-000000000005"), mock.adapters),
    /MASTER_MFA_REQUIRED/
  );
  assert.equal(mock.events.includes("T0:createOrReadRequest"), false);
  assert.equal(mock.requests.size, 0);
});

test("rejects temporary passwords unless exactly six characters", async () => {
  const mock = makeAdapters();
  await assert.rejects(
    () => provisionUser(input("prv_00000000-0000-4000-8000-000000000006", { temporaryPassword: "12345" }), mock.adapters),
    /EXACTLY_6/
  );
  await assert.rejects(
    () => provisionUser(input("prv_00000000-0000-4000-8000-000000000007", { temporaryPassword: "1234567" }), mock.adapters),
    /EXACTLY_6/
  );
});

test("does not persist temporary password in Request or Audit records", async () => {
  const mock = makeAdapters();
  await provisionUser(input("prv_00000000-0000-4000-8000-000000000008"), mock.adapters);
  const request = [...mock.requests.values()][0];
  assert.equal(Object.hasOwn(request, "temporaryPassword"), false);
  assert.equal(Object.hasOwn(request, "password"), false);
  assert.ok(mock.audits.every(row =>
    !Object.hasOwn(row, "temporaryPassword") && !Object.hasOwn(row, "password")
  ));
});

test("resumes after T2 committed and Auth enable returned an ambiguous result", async () => {
  const mock = makeAdapters({ failAuthEnable: true, allowFailed: false });
  const requestId = "prv_00000000-0000-4000-8000-000000000011";
  await assert.rejects(
    () => provisionUser(input(requestId), mock.adapters),
    /AUTH_ENABLE_RESPONSE_UNKNOWN/
  );
  const request = mock.requests.get(requestId);
  const account = mock.accounts.get(OWNER);
  assert.equal(request.status, ProvisioningStatus.RESPONSE_UNKNOWN);
  assert.equal(account.authUid, "uid-test");
  assert.equal(account.accountLifecycleStatus, "ACTIVATING");
  assert.equal(mock.crosswalkCreates, 1);

  // A second ambiguous attempt keeps RESPONSE_UNKNOWN and must not fail
  // because the Request remains in the same recoverable state.
  await assert.rejects(
    () => provisionUser(input(requestId), mock.adapters),
    /AUTH_ENABLE_RESPONSE_UNKNOWN/
  );
  assert.equal(mock.requests.get(requestId).status, ProvisioningStatus.RESPONSE_UNKNOWN);
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.crosswalkCreates, 1);

  mock.setAuthEnableFailure(false);
  const resumed = await provisionUser(input(requestId), mock.adapters);
  assert.equal(resumed.status, ProvisioningStatus.COMPLETED);
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.crosswalkCreates, 1);
  assert.equal(mock.authEnables, 1);
  assert.equal(mock.requests.get(requestId).status, ProvisioningStatus.COMPLETED);
});

test("returns success and appends completion audit when T3 committed but its response was lost", async () => {
  const mock = makeAdapters({ failT3ResponseAfterCommit: true });
  const requestId = "prv_00000000-0000-4000-8000-000000000012";
  const result = await provisionUser(input(requestId), mock.adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(mock.requests.get(requestId).status, ProvisioningStatus.COMPLETED);
  assert.equal(mock.accounts.get(OWNER).accountLifecycleStatus, "ACTIVE");
  assert.equal(mock.accounts.get(OWNER).activeProvisioningRequestId, null);
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.authEnables, 1);
  assert.equal(mock.audits.filter(a => a.event === "PROVISIONING_COMPLETED").length, 1);
});

test("Auth enable ambiguity leaves Lifecycle ACTIVATING and Request recoverable", async () => {
  const mock = makeAdapters({ failAuthEnable: true, allowFailed: false });
  await assert.rejects(
    () => provisionUser(input("prv_00000000-0000-4000-8000-000000000009"), mock.adapters),
    /AUTH_ENABLE_RESPONSE_UNKNOWN/
  );
  const request = [...mock.requests.values()][0];
  const account = mock.accounts.get(OWNER);
  assert.equal(request.status, ProvisioningStatus.RESPONSE_UNKNOWN);
  assert.equal(account.accountLifecycleStatus, "ACTIVATING");
  assert.equal(account.activeProvisioningRequestId, request.requestId);
  assert.equal(account.leaseOwnerId, null);
});

test("Audit failure after completion does not cause Auth or provisioning retry", async () => {
  const mock = makeAdapters({ failCompletionAudit: true });
  const result = await provisionUser(input("prv_00000000-0000-4000-8000-000000000010"), mock.adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(result.auditPending, true);
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.authEnables, 1);
  assert.equal(mock.requests.get(result.requestId).status, ProvisioningStatus.COMPLETED);
});
