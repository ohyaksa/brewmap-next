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
