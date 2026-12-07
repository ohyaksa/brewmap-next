import test from "node:test";
import assert from "node:assert/strict";
import { provisionUser } from "../src/provisioning-service.js";
import { ProvisioningStatus } from "../src/provisioning-state.js";

function makeAdapters({ failCrosswalk = false, unknownAuthCreate = false } = {}) {
  const requests = new Map(), audits = [], authUsers = new Map(), lifecycleRows = new Map();
  let authCreates = 0, crosswalkCreates = 0, enabled = 0, claimed = false;
  const adapters = {
    requests: {
      async get(id) { return requests.get(id) || null; },
      async claim({ requestId, normalizedUserId, leaseOwner }) {
        if (claimed) return { acquired: false, reasonCode: "REQUEST_ALREADY_CLAIMED" };
        const old = requests.get(requestId);
        if (old && old.normalizedUserId !== normalizedUserId) return { acquired: false, reasonCode: "REQUEST_ID_REUSED_FOR_DIFFERENT_USER" };
        claimed = true; return { acquired: true, request: old || null, leaseOwner };
      },
      async save(value) { requests.set(value.requestId, value); },
      async release() { claimed = false; }
    },
    auth: {
      async findByEmail(email) { return authUsers.get(email) || null; },
      async createUser({ email, provisioningRequestId }) {
        authCreates++;
        const user = { uid: "uid-test", email, provisioningRequestId, disabled: true };
        authUsers.set(email, user);
        if (unknownAuthCreate) throw new Error("simulated transport timeout");
        return user;
      },
      async setDisabled({ uid, disabled }) {
        const user = [...authUsers.values()].find(x => x.uid === uid);
        user.disabled = disabled; if (!disabled) enabled++;
      }
    },
    ownerIds: { async getOrAllocateForRequest() { return "owner-test"; } },
    crosswalk: {
      async findPair() { return { byUid: {}, byOwner: {}, exactMatch: false }; },
      async createImmutablePair() { crosswalkCreates++; if (failCrosswalk) throw new Error("SIMULATED_CROSSWALK_FAILURE"); }
    },
    lifecycle: {
      async get() { return lifecycleRows.get("uid-test") || { status: "PENDING_ACTIVATION" }; },
      async transition({ uid, nextStatus }) { lifecycleRows.set(uid, { status: nextStatus }); }
    },
    adminAuth: { async assertMasterMfa({ actorId, proof }) { if (actorId !== "master-1" || proof !== "verified-mfa") throw new Error("MASTER_MFA_REQUIRED"); } },
    audit: { async append(record) { audits.push(record); } }
  };
  return { adapters, requests, audits, authUsers, get authCreates(){return authCreates;}, get crosswalkCreates(){return crosswalkCreates;}, get enabled(){return enabled;} };
}

const input = (requestId) => ({
  userId: "User123", aliasDomain: "auth.brewmap.com", actorId: "master-1",
  mfaProof: "verified-mfa", temporaryPassword: "123456", requestId
});

test("provisions using trusted owner allocation and activates only after Crosswalk", async () => {
  const mock = makeAdapters();
  const result = await provisionUser(input("prv-1"), mock.adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(result.ownerUserId, "owner-test");
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.crosswalkCreates, 1);
  assert.equal(mock.enabled, 1);
  assert.ok(mock.audits.every(row => !Object.hasOwn(row, "password") && !Object.hasOwn(row, "token")));
});

test("reconciles an Auth create timeout by request marker without duplicate creation", async () => {
  const mock = makeAdapters({ unknownAuthCreate: true });
  const result = await provisionUser(input("prv-unknown"), mock.adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(mock.authCreates, 1);
});

test("records partial failure and retains Auth UID for safe retry", async () => {
  const mock = makeAdapters({ failCrosswalk: true });
  await assert.rejects(() => provisionUser(input("prv-2"), mock.adapters), /SIMULATED_CROSSWALK_FAILURE/);
  assert.equal(mock.requests.get("prv-2").status, ProvisioningStatus.PARTIAL);
  assert.equal(mock.authCreates, 1);
});

test("rejects reuse of request ID for a different normalized user", async () => {
  const mock = makeAdapters();
  mock.requests.set("prv-3", { requestId: "prv-3", normalizedUserId: "other123", status: ProvisioningStatus.REQUESTED });
  await assert.rejects(() => provisionUser(input("prv-3"), mock.adapters), /REQUEST_ID_REUSED_FOR_DIFFERENT_USER/);
});

test("requires verified Master MFA and all trusted adapter boundaries", async () => {
  const mock = makeAdapters();
  await assert.rejects(() => provisionUser({ ...input("prv-4"), mfaProof: null }, mock.adapters), /MFA/);
});

test("rejects temporary passwords unless exactly six characters", async () => {
  const mock = makeAdapters();
  await assert.rejects(() => provisionUser({ ...input("prv-temp-5"), temporaryPassword: "12345" }, mock.adapters), /EXACTLY_6/);
  await assert.rejects(() => provisionUser({ ...input("prv-temp-7"), temporaryPassword: "1234567" }, mock.adapters), /EXACTLY_6/);
});

test("does not persist temporary password in provisioning request or audit records", async () => {
  const mock = makeAdapters();
  await provisionUser(input("prv-no-secret"), mock.adapters);
  const request = mock.requests.get("prv-no-secret");
  assert.equal(Object.hasOwn(request, "temporaryPassword"), false);
  assert.equal(Object.hasOwn(request, "password"), false);
  assert.ok(mock.audits.every(row => !Object.hasOwn(row, "temporaryPassword") && !Object.hasOwn(row, "password")));
});
