import test from "node:test";
import assert from "node:assert/strict";
import { provisionUser } from "../src/provisioning-service.js";
import { ProvisioningStatus } from "../src/provisioning-state.js";

function makeAdapters({ failCrosswalk = false } = {}) {
  const requests = new Map();
  const audits = [];
  let authCreates = 0;
  let crosswalkCreates = 0;
  const adapters = {
    requests: {
      async get(id) { return requests.get(id) || null; },
      async create(value) { requests.set(value.requestId, value); },
      async save(value) { requests.set(value.requestId, value); }
    },
    auth: {
      async findByEmail() { return null; },
      async createUser() { authCreates += 1; return { uid: "uid-test" }; }
    },
    ownerIds: { async getOrAllocateForRequest() { return "owner-test"; } },
    crosswalk: {
      async findPair() { return { byUid: {}, byOwner: {}, exactMatch: false }; },
      async createImmutablePair() {
        crosswalkCreates += 1;
        if (failCrosswalk) throw new Error("SIMULATED_CROSSWALK_FAILURE");
      }
    },
    audit: { async append(record) { audits.push(record); } }
  };
  return { adapters, requests, audits, get authCreates() { return authCreates; }, get crosswalkCreates() { return crosswalkCreates; } };
}

test("provisions with generated owner ID and completes request", async () => {
  const mock = makeAdapters();
  const result = await provisionUser({ userId: "User123", aliasDomain: "auth.brewmap.example", actorId: "master-1", temporaryPassword: "temporary-password-1", requestId: "prv-1" }, mock.adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(result.ownerUserId, "owner-test");
  assert.equal(mock.authCreates, 1);
  assert.equal(mock.crosswalkCreates, 1);
  assert.ok(mock.audits.every((row) => !Object.hasOwn(row, "password") && !Object.hasOwn(row, "token")));
});

test("records partial failure and does not recreate Auth user on retry", async () => {
  const mock = makeAdapters({ failCrosswalk: true });
  const input = { userId: "User123", aliasDomain: "auth.brewmap.example", actorId: "master-1", temporaryPassword: "temporary-password-1", requestId: "prv-2" };
  await assert.rejects(() => provisionUser(input, mock.adapters), /SIMULATED_CROSSWALK_FAILURE/);
  assert.equal(mock.requests.get("prv-2").status, ProvisioningStatus.PARTIAL);
  assert.equal(mock.authCreates, 1);
});

test("rejects request ID reuse for a different normalized user", async () => {
  const mock = makeAdapters();
  mock.requests.set("prv-3", { requestId: "prv-3", normalizedUserId: "other123", status: ProvisioningStatus.REQUESTED });
  await assert.rejects(() => provisionUser({ userId: "User123", aliasDomain: "auth.brewmap.example", actorId: "master-1", temporaryPassword: "temporary-password-1", requestId: "prv-3" }, mock.adapters), /REQUEST_ID_REUSED_FOR_DIFFERENT_USER/);
});
