import test from "node:test";
import assert from "node:assert/strict";
import { createUserAccountActorBindingAdapter } from "../../tools/database/src/user-account-actor-binding.mjs";

const OWNER = "owner-1";
const ACTOR = "actor-1";
const ACCOUNT_PATH = "user_accounts/account-1";
const ACTOR_PATH = "actors/actor-1";

function querySpec(collectionId, fieldPath, value) {
  return {
    collectionId,
    structuredQuery: {
      from: [{ collectionId }],
      where: { fieldFilter: { field: { fieldPath }, op: "EQUAL", value: { stringValue: value } } }
    }
  };
}

function fixture({ actorId = null, actorStatus = "ACTIVE", verifier = async ({ status }) => status === "ACTIVE",
  writeMode = "disabled", attestation = async () => true, duplicateActorOwner = null } = {}) {
  const account = { name: "projects/demo-brewmap-next/databases/(default)/documents/" + ACCOUNT_PATH,
    fields: { owner_user_id: { stringValue: OWNER }, ...(actorId ? { actor_id: { stringValue: actorId } } : {}) } };
  const actor = { name: "projects/demo-brewmap-next/databases/(default)/documents/" + ACTOR_PATH,
    fields: { actor_id: { stringValue: ACTOR }, actor_type: { stringValue: "person" }, status: { stringValue: actorStatus } } };
  const docs = new Map([[ACCOUNT_PATH, account], [ACTOR_PATH, actor]]);
  const writes = [];
  const calls = [];
  const txClient = {
    async runTransaction(work) {
      const pending = [];
      const tx = {
        async getDocument({ documentPath }) { calls.push(["get", documentPath]); return docs.get(documentPath) || null; },
        async runQuery({ collectionId, structuredQuery }) {
          calls.push(["query", collectionId, structuredQuery.where.fieldFilter.field.fieldPath]);
          const filter = structuredQuery.where.fieldFilter;
          const all = collectionId === "user_accounts" ? [account] : [];
          const extra = duplicateActorOwner && filter.field.fieldPath === "actor_id"
            ? [{ name: "projects/demo-brewmap-next/databases/(default)/documents/user_accounts/other",
                fields: { owner_user_id: { stringValue: duplicateActorOwner }, actor_id: { stringValue: ACTOR } } }]
            : [];
          return all.concat(extra).filter(d => d.fields[filter.field.fieldPath]?.stringValue === filter.value.stringValue);
        },
        stageWrite(write) { pending.push(write); }
      };
      const result = await work(tx);
      writes.push(...pending);
      return { result, commit: pending.length ? { ok: true } : null };
    }
  };
  const adapter = createUserAccountActorBindingAdapter({
    transactionClient: txClient,
    locators: {
      userAccountsByOwnerUserIdQuery: ({ ownerUserId }) => querySpec("user_accounts", "owner_user_id", ownerUserId),
      userAccountsByActorIdQuery: ({ actorId: id }) => querySpec("user_accounts", "actor_id", id),
      actorMasterDocument: ({ actorId: id }) => "actors/" + id
    },
    mappers: {
      userAccountFromDocument: d => ({
        ownerUserId: d.fields.owner_user_id?.stringValue,
        actorId: d.fields.actor_id?.stringValue || null
      }),
      actorMasterFromDocument: d => ({
        actorId: d.fields.actor_id?.stringValue,
        actorType: d.fields.actor_type?.stringValue,
        status: d.fields.status?.stringValue
      }),
      mapActorBindingUpdate: ({ accountDocumentName, actorId: id }) => ({
        update: { name: accountDocumentName, fields: { actor_id: { stringValue: id } } },
        updateMask: { fieldPaths: ["actor_id"] }
      })
    },
    verifyActorStatus: verifier,
    assertEmulatorTarget: attestation,
    writeMode
  });
  return { adapter, docs, writes, calls };
}

test("A mapping Reader resolves USER_ACCOUNT.actor_id and checks Actor Master in one transaction", async () => {
  const { adapter, writes, calls } = fixture({ actorId: ACTOR });
  const result = await adapter.resolveByOwnerUserId({ ownerUserId: OWNER });
  assert.equal(result.result.actorId, ACTOR);
  assert.equal(writes.length, 0);
  assert.ok(calls.some(c => c[0] === "get" && c[1] === ACTOR_PATH));
  assert.ok(calls.some(c => c[0] === "query" && c[2] === "actor_id"));
});

test("missing USER_ACCOUNT.actor_id fails closed without writes", async () => {
  const { adapter, writes } = fixture();
  await assert.rejects(adapter.resolveByOwnerUserId({ ownerUserId: OWNER }), /USER_ACCOUNT_ACTOR_BINDING_MISSING/);
  assert.equal(writes.length, 0);
});

test("duplicate Actor binding across USER_ACCOUNT records fails closed", async () => {
  const { adapter, writes } = fixture({ actorId: ACTOR, duplicateActorOwner: "owner-2" });
  await assert.rejects(adapter.resolveByOwnerUserId({ ownerUserId: OWNER }), /USER_ACCOUNT_ACTOR_BINDING_NOT_UNIQUE/);
  assert.equal(writes.length, 0);
});

test("unknown Actor status fails closed without writes", async () => {
  const { adapter, writes } = fixture({ actorId: ACTOR, actorStatus: "SOME_UNKNOWN", verifier: async () => false });
  await assert.rejects(adapter.resolveByOwnerUserId({ ownerUserId: OWNER }), /ACTOR_STATUS_UNVERIFIED/);
  assert.equal(writes.length, 0);
});

test("Actor binding write is disabled until schema approval", async () => {
  const { adapter, writes } = fixture();
  await assert.rejects(adapter.bindActorToUserAccount({ ownerUserId: OWNER, actorId: ACTOR }),
    /USER_ACCOUNT_ACTOR_WRITE_DISABLED_PENDING_SCHEMA_APPROVAL/);
  assert.equal(writes.length, 0);
});

test("Emulator-only binding write checks uniqueness and stages only actor_id", async () => {
  const { adapter, writes } = fixture({ writeMode: "emulator-only" });
  const result = await adapter.bindActorToUserAccount({ ownerUserId: OWNER, actorId: ACTOR });
  assert.equal(result.result.replayed, false);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].updateMask.fieldPaths, ["actor_id"]);
  assert.equal(writes[0].update.fields.actor_id.stringValue, ACTOR);
});

test("Actor already assigned to another account is rejected", async () => {
  const { adapter, writes } = fixture({ writeMode: "emulator-only", duplicateActorOwner: "owner-2" });
  await assert.rejects(adapter.bindActorToUserAccount({ ownerUserId: OWNER, actorId: ACTOR }),
    /ACTOR_ALREADY_BOUND_TO_DIFFERENT_USER_ACCOUNT/);
  assert.equal(writes.length, 0);
});

test("unattested or non-demo emulator target is rejected before transaction", async () => {
  const { adapter, writes } = fixture({ writeMode: "emulator-only", attestation: async () => false });
  await assert.rejects(adapter.bindActorToUserAccount({ ownerUserId: OWNER, actorId: ACTOR }),
    /NON_DEMO_EMULATOR_TARGET_REJECTED/);
  assert.equal(writes.length, 0);
});

test("Actor status verifier failure or exception fails closed", async () => {
  for (const verifier of [async () => false, async () => { throw new Error("unavailable"); }]) {
    const { adapter, writes } = fixture({ actorId: ACTOR, verifier });
    await assert.rejects(adapter.resolveByOwnerUserId({ ownerUserId: OWNER }), /ACTOR_STATUS_UNVERIFIED/);
    assert.equal(writes.length, 0);
  }
});


test("same Actor binding retry is idempotent and stages no additional write", async () => {
  const { adapter, writes } = fixture({ actorId: ACTOR, writeMode: "emulator-only" });
  const result = await adapter.bindActorToUserAccount({ ownerUserId: OWNER, actorId: ACTOR });
  assert.equal(result.result.replayed, true);
  assert.equal(writes.length, 0);
});


test("Local Actor account-link creates same-ID Actor Master and USER_ACCOUNT binding atomically using trusted UID context", async () => {
  const localActorId = "local_existing_actor-001";
  const accountDocumentName = "projects/demo-brewmap-next/databases/(default)/documents/user_accounts/account-1";
  const actorDocumentName = "projects/demo-brewmap-next/databases/(default)/documents/actors/" + localActorId;
  const accountDocument = {
    name: accountDocumentName,
    fields: { owner_user_id: { stringValue: OWNER } }
  };
  const pendingWrites = [];
  const transactionQueries = [];
  const tx = {
    async getDocument({ documentPath }) {
      assert.equal(documentPath, "actors/" + localActorId);
      return null;
    },
    async runQuery(spec) {
      const field = spec.structuredQuery.where.fieldFilter.field.fieldPath;
      const value = spec.structuredQuery.where.fieldFilter.value.stringValue;
      transactionQueries.push({ collectionId: spec.collectionId, field, value });
      if (spec.collectionId === "user_accounts" && field === "owner_user_id" && value === OWNER) {
        return [accountDocument];
      }
      if (spec.collectionId === "user_accounts" && field === "actor_id") return [];
      if (spec.collectionId === "identity_crosswalks" &&
          ((field === "auth_uid" && value === "uid-trusted") ||
           (field === "owner_user_id" && value === OWNER))) {
        return [{
          name: "projects/demo-brewmap-next/databases/(default)/documents/identity_crosswalks/xw-1",
          fields: {
            auth_uid: { stringValue: "uid-trusted" },
            owner_user_id: { stringValue: OWNER }
          }
        }];
      }
      return [];
    },
    stageWrite(write) { pendingWrites.push(write); }
  };
  const transactionClient = {
    async runTransaction(work) {
      const result = await work(tx);
      return { result, commit: pendingWrites.length ? { ok: true } : null };
    }
  };
  const adapter = createUserAccountActorBindingAdapter({
    transactionClient,
    locators: {
      userAccountsByOwnerUserIdQuery: ({ ownerUserId }) => querySpec("user_accounts", "owner_user_id", ownerUserId),
      userAccountsByActorIdQuery: ({ actorId }) => querySpec("user_accounts", "actor_id", actorId),
      actorMasterDocument: ({ actorId }) => "actors/" + actorId,
      actorMasterDocumentName: ({ actorId }) =>
        "projects/demo-brewmap-next/databases/(default)/documents/actors/" + actorId,
      identityCrosswalkByAuthUidQuery: ({ authUid }) =>
        querySpec("identity_crosswalks", "auth_uid", authUid),
      identityCrosswalkByOwnerUserIdQuery: ({ ownerUserId }) =>
        querySpec("identity_crosswalks", "owner_user_id", ownerUserId)
    },
    mappers: {
      userAccountFromDocument: document => ({
        ownerUserId: document.fields.owner_user_id?.stringValue,
        actorId: document.fields.actor_id?.stringValue || null
      }),
      actorMasterFromDocument: document => ({
        actorId: document.fields.actor_id?.stringValue,
        actorType: document.fields.actor_type?.stringValue,
        status: document.fields.status?.stringValue
      }),
      mapActorBindingUpdate: ({ accountDocumentName: name, actorId }) => ({
        update: { name, fields: { actor_id: { stringValue: actorId } } },
        updateMask: { fieldPaths: ["actor_id"] }
      }),
      identityCrosswalkFromDocument: document => ({
        authUid: document.fields.auth_uid?.stringValue,
        ownerUserId: document.fields.owner_user_id?.stringValue
      })
    },
    getAuthenticatedUid: async () => "uid-trusted",
    getInitialActorStatus: async ({ actorId }) => {
      assert.equal(actorId, localActorId);
      return "ACTIVE";
    },
    verifyActorStatus: async ({ actorId, status }) => actorId === localActorId && status === "ACTIVE",
    assertEmulatorTarget: async () => true,
    now: () => new Date("2026-11-29T10:00:00.000Z"),
    writeMode: "emulator-only"
  });

  const outcome = await adapter.ensureAndBindLocalActor({
    localActorId,
    displayName: "Home Profile"
  });

  assert.deepEqual(outcome.result, {
    authUid: "uid-trusted",
    ownerUserId: OWNER,
    actorId: localActorId,
    actorCreated: true,
    bindingCreated: true,
    replayed: false
  });
  assert.ok(transactionQueries.some(query =>
    query.collectionId === "identity_crosswalks" && query.field === "auth_uid" && query.value === "uid-trusted"
  ));
  assert.ok(transactionQueries.some(query =>
    query.collectionId === "identity_crosswalks" && query.field === "owner_user_id" && query.value === OWNER
  ));
  assert.equal(pendingWrites.length, 2, "Actor Master and account binding must be one atomic write set");
  const actorWrite = pendingWrites.find(write => write.update.name === actorDocumentName);
  const accountWrite = pendingWrites.find(write => write.update.name === accountDocumentName);
  assert.ok(actorWrite);
  assert.ok(accountWrite);
  assert.deepEqual(actorWrite.currentDocument, { exists: false });
  assert.equal(actorWrite.update.fields.actor_id.stringValue, localActorId);
  assert.equal(actorWrite.update.fields.actor_type.stringValue, "person");
  assert.equal(actorWrite.update.fields.display_name.stringValue, "Home Profile");
  assert.equal(actorWrite.update.fields.status.stringValue, "ACTIVE");
  assert.equal(actorWrite.update.fields.created_at.timestampValue, "2026-11-29T10:00:00.000Z");
  assert.deepEqual(accountWrite.updateMask.fieldPaths, ["actor_id"]);
  assert.equal(accountWrite.update.fields.actor_id.stringValue, localActorId);
});

test("Local Actor account-link ignores caller-supplied owner IDs and fails closed without trusted identity dependencies", async () => {
  const localActorId = "local_existing_actor-002";
  const transactionClient = { runTransaction: async () => { throw new Error("transaction must not start"); } };
  const adapter = createUserAccountActorBindingAdapter({
    transactionClient,
    locators: {
      userAccountsByOwnerUserIdQuery: () => querySpec("user_accounts", "owner_user_id", OWNER),
      userAccountsByActorIdQuery: () => querySpec("user_accounts", "actor_id", localActorId),
      actorMasterDocument: () => "actors/" + localActorId,
      actorMasterDocumentName: () => "projects/demo-brewmap-next/databases/(default)/documents/actors/" + localActorId
    },
    mappers: {
      userAccountFromDocument: () => ({ ownerUserId: OWNER, actorId: null }),
      actorMasterFromDocument: () => ({ actorId: localActorId, actorType: "person", status: "ACTIVE" }),
      mapActorBindingUpdate: () => ({})
    },
    verifyActorStatus: async () => true,
    assertEmulatorTarget: async () => true,
    getAuthenticatedUid: async () => "uid-trusted",
    writeMode: "emulator-only"
  });

  await assert.rejects(
    adapter.ensureAndBindLocalActor({ localActorId, displayName: "Home", ownerUserId: "attacker-selected-owner" }),
    /IDENTITY_CROSSWALK_PHYSICAL_ADAPTER_REQUIRED/
  );
});
