import test from "node:test";
import assert from "node:assert/strict";
import { createFirestoreRestTransactionClient } from "../../tools/database/src/firestore-rest-transaction-client.mjs";
import { createUserAccountActorBindingAdapter } from "../../tools/database/src/user-account-actor-binding.mjs";

const projectId = "demo-brewmap-next";
const databaseId = "(default)";
const emulatorRoot = "http://127.0.0.1:8080";
const apiRoot = emulatorRoot + "/v1";
const accountPath = "user_accounts/account-a";
const otherAccountPath = "user_accounts/account-b";
const actorPath = "actors/actor-a";
const ownerId = "owner-a";
const actorId = "actor-a";

function fsString(value) { return { stringValue: value }; }
function accountDoc(owner, actor = null) {
  return { name: `projects/${projectId}/databases/${databaseId}/documents/${owner === ownerId ? accountPath : otherAccountPath}`,
    fields: { owner_user_id: fsString(owner), ...(actor ? { actor_id: fsString(actor) } : {}) } };
}
function actorDoc() {
  return { name: `projects/${projectId}/databases/${databaseId}/documents/${actorPath}`,
    fields: { actor_id: fsString(actorId), actor_type: fsString("person"), status: fsString("ACTIVE") } };
}
function querySpec(collectionId, fieldPath, value) {
  return {
    collectionId,
    structuredQuery: {
      from: [{ collectionId }],
      where: { fieldFilter: { field: { fieldPath }, op: "EQUAL", value: fsString(value) } }
    }
  };
}
function encodeDoc(fields) {
  const out = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) out[key] = { nullValue: null };
    else if (typeof value === "string") out[key] = fsString(value);
    else if (typeof value === "boolean") out[key] = { booleanValue: value };
    else if (typeof value === "number") out[key] = Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
    else if (Array.isArray(value)) out[key] = { arrayValue: { values: value.map(v => encodeDoc({ value: v }).value) } };
    else out[key] = { mapValue: { fields: encodeDoc(value) } };
  }
  return out;
}
async function emulatorFetch(url, init = {}) {
  const parsed = new URL(String(url));
  if (parsed.origin !== new URL(emulatorRoot).origin) {
    throw new Error("NON_EMULATOR_FIRESTORE_REQUEST_BLOCKED:" + parsed.origin);
  }
  const headers = new Headers(init.headers || {});
  headers.set("authorization", "Bearer owner");
  return fetch(emulatorRoot + parsed.pathname + parsed.search, { ...init, headers });
}
const clearDatabaseUrl = emulatorRoot + "/emulator/v1/projects/" + projectId +
  "/databases/" + databaseId + "/documents";
async function clearDatabase() {
  const response = await fetch(clearDatabaseUrl, { method: "DELETE" });
  if (!response.ok) throw new Error("EMULATOR_CLEAR_FAILED:" + response.status + ":" + await response.text());
}
async function seed(path, fields) {
  const response = await emulatorFetch(`${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${path}`, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ fields })
  });
  if (!response.ok) throw new Error("EMULATOR_SEED_FAILED:" + await response.text());
}
function buildAdapter() {
  const transactionClient = createFirestoreRestTransactionClient({
    projectId, databaseId, getAccessToken: async () => "owner-a-test-token", apiRoot,
    fetchImpl: emulatorFetch
  });
  return createUserAccountActorBindingAdapter({
    transactionClient,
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
        update: { name: accountDocumentName, fields: { actor_id: fsString(id) } },
        updateMask: { fieldPaths: ["actor_id"] }
      })
    },
    verifyActorStatus: async ({ actorId: id, status }) => id === actorId && status === "ACTIVE",
    assertEmulatorTarget: async () => projectId.startsWith("demo-"),
    writeMode: "emulator-only"
  });
}

test("Firestore Emulator: A binding writes USER_ACCOUNT.actor_id transactionally and resolves it", async () => {
  const fetchImpl = globalThis.fetch;
  await clearDatabase();
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId) });
    await seed(actorPath, { actor_id: fsString(actorId), actor_type: fsString("person"), status: fsString("ACTIVE") });
    const adapter = buildAdapter();
    const bound = await adapter.bindActorToUserAccount({ ownerUserId: ownerId, actorId });
    assert.equal(bound.result.replayed, false);
    const resolved = await adapter.resolveByOwnerUserId({ ownerUserId: ownerId });
    assert.equal(resolved.result.actorId, actorId);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: duplicate actor binding is rejected and no second account is written", async () => {
  await clearDatabase();
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId) });
    await seed(otherAccountPath, { owner_user_id: fsString("owner-b"), actor_id: fsString(actorId) });
    await seed(actorPath, { actor_id: fsString(actorId), actor_type: fsString("person"), status: fsString("ACTIVE") });
    const adapter = buildAdapter();
    await assert.rejects(adapter.bindActorToUserAccount({ ownerUserId: ownerId, actorId }),
      /ACTOR_ALREADY_BOUND_TO_DIFFERENT_USER_ACCOUNT/);
    const account = await emulatorFetch(`${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`);
    const data = await account.json();
    assert.equal(data.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});


test("Firestore Emulator: concurrent binding of one Actor to two accounts has exactly one winner", async () => {
  await clearDatabase();
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId) });
    await seed(otherAccountPath, { owner_user_id: fsString("owner-b") });
    await seed(actorPath, { actor_id: fsString(actorId), actor_type: fsString("person"), status: fsString("ACTIVE") });
    const adapter = buildAdapter();

    const outcomes = await Promise.allSettled([
      adapter.bindActorToUserAccount({ ownerUserId: ownerId, actorId }),
      adapter.bindActorToUserAccount({ ownerUserId: "owner-b", actorId })
    ]);

    assert.equal(outcomes.filter(item => item.status === "fulfilled").length, 1,
      "exactly one account must win the same Actor ID binding race");

    const readActorId = async path => {
      const response = await emulatorFetch(`${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${path}`);
      if (!response.ok) throw new Error("EMULATOR_READ_FAILED:" + await response.text());
      const document = await response.json();
      return document.fields?.actor_id?.stringValue || null;
    };
    const storedBindings = await Promise.all([readActorId(accountPath), readActorId(otherAccountPath)]);
    assert.equal(storedBindings.filter(value => value === actorId).length, 1,
      "exactly one USER_ACCOUNT document may persist the Actor ID");
  } finally {
    await clearDatabase();
  }
});
