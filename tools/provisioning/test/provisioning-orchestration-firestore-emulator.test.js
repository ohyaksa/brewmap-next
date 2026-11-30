import test from "node:test";
import assert from "node:assert/strict";
import { Firestore, FieldValue, Timestamp } from "@google-cloud/firestore";
import { createFirestoreProvisioningRepository } from "../src/firestore-provisioning-repository.js";
import { provisionUser } from "../src/provisioning-service.js";
import { ProvisioningStatus } from "../src/provisioning-state.js";

const PROJECT = "demo-brewmap-next";
const OWNER = "usr1_" + "C".repeat(42) + "A";
const REQUEST = "prv_00000000-0000-4000-8000-000000000021";
const ALIAS_DOMAIN = "auth.fixture.com";
let firestore;

function makeAuthAdapter() {
  const users = new Map();
  let creates = 0;
  let enables = 0;
  return {
    users,
    get creates() { return creates; },
    get enables() { return enables; },
    async findByEmail(email) {
      return users.get(email) || null;
    },
    async createUser({ email, password, disabled, provisioningRequestId }) {
      creates += 1;
      assert.equal(typeof password, "string");
      const user = {
        uid: "emulator-auth-uid-" + creates,
        email,
        disabled,
        provisioningRequestId
      };
      users.set(email, user);
      return user;
    },
    async setDisabled({ uid, disabled }) {
      const user = [...users.values()].find(item => item.uid === uid);
      if (!user) throw new Error("AUTH_USER_NOT_FOUND");
      user.disabled = disabled;
      if (disabled === false) enables += 1;
    }
  };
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

test.after(async () => {
  if (firestore) {
    await firestore.recursiveDelete(firestore.doc("user_accounts/" + OWNER));
    await firestore.recursiveDelete(firestore.doc("identity_crosswalks/emulator-auth-uid-1"));
    await firestore.terminate();
  }
});

test("Provisioning Orchestrator completes T0-T3 using Firestore Demo Emulator and typed Repository", async () => {
  const auth = makeAuthAdapter();
  const auditRecords = [];
  const repository = createFirestoreProvisioningRepository({
    firestore,
    timestampFromMillis: ms => Timestamp.fromMillis(ms),
    serverTimestamp: () => FieldValue.serverTimestamp(),
    now: () => Date.now(),
    ownerUserIdFromCanonicalUserId: async ({ canonicalUserId }) => {
      assert.equal(canonicalUserId, "user123");
      return OWNER;
    },
    verifyNoExternalSideEffect: async () => ({ verified: true, authUid: null })
  });

  const adapters = {
    repository,
    auth,
    config: { aliasDomain: ALIAS_DOMAIN },
    adminAuth: {
      async assertMasterMfa({ actorId, proof }) {
        assert.equal(actorId, "synthetic-master");
        assert.equal(proof, "synthetic-verified-mfa");
      }
    },
    audit: {
      async append(record) { auditRecords.push(record); }
    }
  };

  const input = {
    userId: "User123",
    // This caller-controlled value must be ignored.
    aliasDomain: "caller-controlled.invalid",
    actorId: "synthetic-master",
    mfaProof: "synthetic-verified-mfa",
    temporaryPassword: "123456",
    requestId: REQUEST
  };

  const result = await provisionUser(input, adapters);
  assert.equal(result.status, ProvisioningStatus.COMPLETED);
  assert.equal(result.ownerUserId, OWNER);
  assert.equal(result.authUid, "emulator-auth-uid-1");
  assert.equal(result.lifecycleStatus, "ACTIVE");
  assert.equal(auth.creates, 1);
  assert.equal(auth.enables, 1);

  const accountRef = firestore.doc("user_accounts/" + OWNER);
  const requestRef = firestore.doc("user_accounts/" + OWNER + "/provisioning_requests/" + REQUEST);
  const crosswalkRef = firestore.doc("identity_crosswalks/emulator-auth-uid-1");
  const [accountSnap, requestSnap, crosswalkSnap] = await Promise.all([
    accountRef.get(), requestRef.get(), crosswalkRef.get()
  ]);

  assert.equal(accountSnap.get("owner_user_id"), OWNER);
  assert.equal(accountSnap.get("canonical_user_id"), "user123");
  assert.equal(accountSnap.get("internal_alias"), "user123@" + ALIAS_DOMAIN);
  assert.equal(accountSnap.get("auth_uid"), "emulator-auth-uid-1");
  assert.equal(accountSnap.get("account_lifecycle_status"), "ACTIVE");
  assert.equal(accountSnap.get("active_provisioning_request_id"), null);
  assert.equal(accountSnap.get("provisioning_lease_owner_id"), null);
  assert.equal(accountSnap.get("provisioning_lease_expires_at"), null);
  assert.equal(accountSnap.get("provisioning_lease_generation"), 1);
  assert.equal(accountSnap.get("actor_id"), null);

  assert.equal(requestSnap.get("request_id"), REQUEST);
  assert.equal(requestSnap.get("owner_user_id"), OWNER);
  assert.equal(requestSnap.get("canonical_user_id"), "user123");
  assert.equal(requestSnap.get("status"), "COMPLETED");
  assert.equal(requestSnap.get("auth_uid"), "emulator-auth-uid-1");
  assert.equal(requestSnap.get("claim_generation"), 1);
  assert.ok(requestSnap.get("completed_at") instanceof Timestamp);

  assert.equal(crosswalkSnap.get("auth_uid"), "emulator-auth-uid-1");
  assert.equal(crosswalkSnap.get("owner_user_id"), OWNER);
  assert.equal(crosswalkSnap.get("provisioning_request_id"), REQUEST);
  assert.ok(crosswalkSnap.get("created_at") instanceof Timestamp);

  assert.ok(auditRecords.some(record => record.event === "PROVISIONING_CLAIMED"));
  assert.ok(auditRecords.some(record => record.event === "PROVISIONING_COMPLETED"));
  assert.ok(auditRecords.every(record =>
    !Object.hasOwn(record, "password") &&
    !Object.hasOwn(record, "temporaryPassword") &&
    !Object.hasOwn(record, "token")
  ));

  // Exact replay returns the completed state without re-creating or re-enabling Auth.
  const replay = await provisionUser(input, adapters);
  assert.equal(replay.status, ProvisioningStatus.COMPLETED);
  assert.equal(replay.requestId, REQUEST);
  assert.equal(auth.creates, 1);
  assert.equal(auth.enables, 1);
});
