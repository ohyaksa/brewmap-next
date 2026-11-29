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
    fields: { owner_user_id: fsString(owner), account_lifecycle_status: fsString("ACTIVE"), ...(actor ? { actor_id: fsString(actor) } : {}) } };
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
function buildAdapter({ authUid = "uid-a", initialActorStatus = async () => "ACTIVE", statusVerifier = async ({ status }) => status === "ACTIVE", now = () => new Date("2026-11-29T10:00:00.000Z"), accountOwnerQueryField = "owner_user_id", crosswalkForwardQueryField = "auth_uid", crosswalkReverseQueryField = "owner_user_id" } = {}) {
  const transactionClient = createFirestoreRestTransactionClient({
    projectId, databaseId, getAccessToken: async () => "owner-a-test-token", apiRoot,
    fetchImpl: emulatorFetch
  });
  return createUserAccountActorBindingAdapter({
    transactionClient,
    locators: {
      userAccountsByOwnerUserIdQuery: ({ ownerUserId }) => querySpec("user_accounts", accountOwnerQueryField, ownerUserId),
      userAccountsByActorIdQuery: ({ actorId: id }) => querySpec("user_accounts", "actor_id", id),
      actorMasterDocument: ({ actorId: id }) => "actors/" + id,
      actorMasterDocumentName: ({ actorId: id }) => `projects/${projectId}/databases/${databaseId}/documents/actors/${id}`,
      identityCrosswalkByAuthUidQuery: ({ authUid: id }) =>
        querySpec("identity_crosswalks", crosswalkForwardQueryField, id),
      identityCrosswalkByOwnerUserIdQuery: ({ ownerUserId: id }) =>
        querySpec("identity_crosswalks", crosswalkReverseQueryField, id)
    },
    mappers: {
      userAccountFromDocument: d => ({
        ownerUserId: d.fields.owner_user_id?.stringValue,
        actorId: d.fields.actor_id?.stringValue || null,
        lifecycleStatus: d.fields.account_lifecycle_status?.stringValue
      }),
      actorMasterFromDocument: d => ({
        actorId: d.fields.actor_id?.stringValue,
        actorType: d.fields.actor_type?.stringValue,
        status: d.fields.status?.stringValue
      }),
      mapActorBindingUpdate: ({ accountDocumentName, actorId: id }) => ({
        update: { name: accountDocumentName, fields: { actor_id: fsString(id) } },
        updateMask: { fieldPaths: ["actor_id"] }
      }),
      identityCrosswalkFromDocument: d => ({
        authUid: d.fields.auth_uid?.stringValue,
        ownerUserId: d.fields.owner_user_id?.stringValue
      })
    },
    getAuthenticatedUid: async () => authUid,
    getInitialActorStatus: initialActorStatus,
    verifyActorStatus: async ({ actorId: id, status, creating }) =>
      statusVerifier({ actorId: id, status, creating }),
    assertEmulatorTarget: async () => projectId.startsWith("demo-"),
    now,
    writeMode: "emulator-only"
  });
}

test("Firestore Emulator: A binding writes USER_ACCOUNT.actor_id transactionally and resolves it", async () => {
  const fetchImpl = globalThis.fetch;
  await clearDatabase();
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId), account_lifecycle_status: fsString("ACTIVE") });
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
    await seed(accountPath, { owner_user_id: fsString(ownerId), account_lifecycle_status: fsString("ACTIVE") });
    await seed(otherAccountPath, { owner_user_id: fsString("owner-b"), account_lifecycle_status: fsString("ACTIVE"), actor_id: fsString(actorId) });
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
    await seed(accountPath, { owner_user_id: fsString(ownerId), account_lifecycle_status: fsString("ACTIVE") });
    await seed(otherAccountPath, { owner_user_id: fsString("owner-b"), account_lifecycle_status: fsString("ACTIVE") });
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


test("Firestore Emulator: Local Actor linking creates same-ID Actor Master and USER_ACCOUNT binding atomically, then retries idempotently", async () => {
  await clearDatabase();
  const localId = "local_existing_actor-001";
  const xwalkPath = "identity_crosswalks/xw-a";
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId), account_lifecycle_status: fsString("ACTIVE") });
    await seed(xwalkPath, { auth_uid: fsString("uid-a"), owner_user_id: fsString(ownerId) });

    const adapter = buildAdapter();
    const result = await adapter.ensureAndBindLocalActor({
      localActorId: localId,
      displayName: "Home Profile"
    });
    assert.equal(result.result.actorId, localId);
    assert.equal(result.result.actorCreated, true);
    assert.equal(result.result.bindingCreated, true);
    assert.equal(result.result.replayed, false);

    const actorResponse = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    if (!actorResponse.ok) {
      throw new Error("LOCAL_ACTOR_MASTER_READ_FAILED:" + await actorResponse.text());
    }
    const actor = await actorResponse.json();
    assert.equal(actor.fields.actor_id.stringValue, localId);
    assert.equal(actor.fields.actor_type.stringValue, "person");
    assert.equal(actor.fields.display_name.stringValue, "Home Profile");
    assert.equal(actor.fields.status.stringValue, "ACTIVE");
    assert.equal(Date.parse(actor.fields.created_at.timestampValue), Date.parse("2026-11-29T10:00:00.000Z"));

    const accountResponse = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountResponse.json();
    assert.equal(account.fields.actor_id.stringValue, localId);

    const replay = await adapter.ensureAndBindLocalActor({
      localActorId: localId,
      displayName: "Home Profile"
    });
    assert.equal(replay.result.replayed, true);
    assert.equal(replay.result.actorCreated, false);
    assert.equal(replay.result.bindingCreated, false);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: unapproved Actor status blocks Actor Master and USER_ACCOUNT writes", async () => {
  await clearDatabase();
  const localId = "local_status_blocked-001";
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId), account_lifecycle_status: fsString("ACTIVE") });
    await seed("identity_crosswalks/xw-a", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });

    const adapter = buildAdapter({
      initialActorStatus: async () => "UNAPPROVED_STATUS",
      statusVerifier: async () => false
    });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Home Profile" }),
      /ACTOR_STATUS_UNVERIFIED/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);

    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: concurrent same Local Actor ID linking has exactly one winning account", async () => {
  await clearDatabase();
  const localId = "local_concurrent_actor-001";
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId), account_lifecycle_status: fsString("ACTIVE") });
    await seed(otherAccountPath, { owner_user_id: fsString("owner-b"), account_lifecycle_status: fsString("ACTIVE") });
    await seed("identity_crosswalks/xw-a", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });
    await seed("identity_crosswalks/xw-b", {
      auth_uid: fsString("uid-b"),
      owner_user_id: fsString("owner-b")
    });

    const first = buildAdapter({ authUid: "uid-a" });
    const second = buildAdapter({ authUid: "uid-b" });
    const outcomes = await Promise.allSettled([
      first.ensureAndBindLocalActor({ localActorId: localId, displayName: "First" }),
      second.ensureAndBindLocalActor({ localActorId: localId, displayName: "Second" })
    ]);

    assert.equal(outcomes.filter(item => item.status === "fulfilled").length, 1,
      "only one authenticated owner may claim the same Local Actor ID");
    const readActorId = async path => {
      const response = await emulatorFetch(
        `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${path}`
      );
      return response.status === 404 ? null : (await response.json()).fields.actor_id?.stringValue || null;
    };
    const accountBindings = await Promise.all([readActorId(accountPath), readActorId(otherAccountPath)]);
    assert.equal(accountBindings.filter(value => value === localId).length, 1);
    const actorResponse = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorResponse.ok, true);
  } finally {
    await clearDatabase();
  }
});


test("Firestore Emulator: duplicate IdentityCrosswalk reverse mapping blocks same-ID Local Actor linking without writes", async () => {
  await clearDatabase();
  const localId = "local_crosswalk_duplicate-001";
  try {
    await seed(accountPath, { owner_user_id: fsString(ownerId), account_lifecycle_status: fsString("ACTIVE") });
    await seed("identity_crosswalks/xw-a", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });
    await seed("identity_crosswalks/xw-conflict", {
      auth_uid: fsString("uid-other"),
      owner_user_id: fsString(ownerId)
    });

    const adapter = buildAdapter({ authUid: "uid-a" });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Home Profile" }),
      /IDENTITY_CROSSWALK_OWNER_USER_ID_NOT_UNIQUE/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});


test("Firestore Emulator: HostSession owner resolver reads UID, Crosswalk, USER_ACCOUNT and Actor in caller transaction", async () => {
  await clearDatabase();
  const localId = "local_host_resolver-001";
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE"),
      actor_id: fsString(localId)
    });
    await seed("identity_crosswalks/xw-host", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });
    await seed("actors/" + localId, {
      actor_id: fsString(localId),
      actor_type: fsString("person"),
      status: fsString("ACTIVE")
    });

    const adapter = buildAdapter();
    const transactionClient = createFirestoreRestTransactionClient({
      projectId, databaseId,
      getAccessToken: async () => "owner-a-test-token",
      apiRoot,
      fetchImpl: emulatorFetch
    });

    const outcome = await transactionClient.runTransaction(tx =>
      adapter.resolveOwnerActorInTransaction({ tx, authUid: "uid-a" })
    );
    assert.deepEqual(outcome.result, {
      authUid: "uid-a",
      ownerUserId: ownerId,
      ownerActorId: localId,
      lifecycleStatus: "ACTIVE",
      oneToOneVerified: true
    });
    assert.equal(outcome.commit, null, "identity resolution must remain read-only");
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: inactive USER_ACCOUNT blocks HostSession owner resolver before Actor acceptance", async () => {
  await clearDatabase();
  const localId = "local_inactive_account-001";
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("PENDING_ACTIVATION"),
      actor_id: fsString(localId)
    });
    await seed("identity_crosswalks/xw-host", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });
    await seed("actors/" + localId, {
      actor_id: fsString(localId),
      actor_type: fsString("person"),
      status: fsString("ACTIVE")
    });

    const adapter = buildAdapter();
    const transactionClient = createFirestoreRestTransactionClient({
      projectId, databaseId,
      getAccessToken: async () => "owner-a-test-token",
      apiRoot,
      fetchImpl: emulatorFetch
    });

    await assert.rejects(
      transactionClient.runTransaction(tx =>
        adapter.resolveOwnerActorInTransaction({ tx, authUid: "uid-a" })
      ),
      /USER_ACCOUNT_NOT_ACTIVE/
    );
    const accountResponse = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountResponse.json();
    assert.equal(account.fields.actor_id.stringValue, localId);
  } finally {
    await clearDatabase();
  }
});


test("Firestore Emulator: missing Auth UID fails closed before Actor or USER_ACCOUNT writes", async () => {
  await clearDatabase();
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE")
    });
    const adapter = buildAdapter({ authUid: "" });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({
        localActorId: "local_missing_auth_uid_001",
        displayName: "Missing UID"
      }),
      /AUTHENTICATED_UID_REQUIRED/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/local_missing_auth_uid_001`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: missing IdentityCrosswalk UID mapping fails closed without Actor or account binding writes", async () => {
  await clearDatabase();
  const localId = "local_missing_crosswalk_001";
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE")
    });
    const adapter = buildAdapter({ authUid: "uid-a" });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Missing Crosswalk" }),
      /IDENTITY_CROSSWALK_AUTH_UID_NOT_UNIQUE/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: duplicate forward IdentityCrosswalk UID mappings fail closed without writes", async () => {
  await clearDatabase();
  const localId = "local_duplicate_crosswalk_uid_001";
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE")
    });
    await seed("identity_crosswalks/xw-forward-a", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });
    await seed("identity_crosswalks/xw-forward-b", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });

    const adapter = buildAdapter({ authUid: "uid-a" });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Duplicate UID" }),
      /IDENTITY_CROSSWALK_AUTH_UID_NOT_UNIQUE/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: missing USER_ACCOUNT fails closed after Crosswalk resolution without Actor creation", async () => {
  await clearDatabase();
  const localId = "local_missing_user_account_001";
  try {
    await seed("identity_crosswalks/xw-account-missing", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });

    const adapter = buildAdapter({ authUid: "uid-a" });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Missing Account" }),
      /USER_ACCOUNT_OWNER_NOT_UNIQUE/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    assert.equal(accountRead.status, 404);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: missing Actor Master behind USER_ACCOUNT binding blocks resolver without writes", async () => {
  await clearDatabase();
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE"),
      actor_id: fsString(actorId)
    });
    await seed("identity_crosswalks/xw-actor-missing", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });

    const adapter = buildAdapter({ authUid: "uid-a" });
    await assert.rejects(
      adapter.resolveByAuthenticatedUid({ authUid: "uid-a" }),
      /ACTOR_MASTER_NOT_FOUND/
    );

    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id.stringValue, actorId);
    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${actorPath}`
    );
    assert.equal(actorRead.status, 404);
  } finally {
    await clearDatabase();
  }
});


test("Firestore Emulator: Crosswalk forward field mismatch blocks linking without Actor or account writes", async () => {
  await clearDatabase();
  const localId = "local_crosswalk_forward_mismatch_001";
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE")
    });
    await seed("identity_crosswalks/xw-forward-mismatch", {
      auth_uid: fsString("uid-other"),
      lookup_auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });

    const adapter = buildAdapter({
      authUid: "uid-a",
      crosswalkForwardQueryField: "lookup_auth_uid"
    });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Forward Mismatch" }),
      /IDENTITY_CROSSWALK_AUTH_UID_MISMATCH/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: Crosswalk reverse field mismatch blocks linking without writes", async () => {
  await clearDatabase();
  const localId = "local_crosswalk_reverse_mismatch_001";
  try {
    await seed(accountPath, {
      owner_user_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE")
    });
    await seed("identity_crosswalks/xw-forward-valid", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });
    await seed("identity_crosswalks/xw-reverse-conflict", {
      auth_uid: fsString("uid-other"),
      owner_user_id: fsString("owner-other"),
      reverse_owner_lookup: fsString(ownerId)
    });

    const adapter = buildAdapter({
      authUid: "uid-a",
      crosswalkReverseQueryField: "reverse_owner_lookup"
    });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Reverse Mismatch" }),
      /IDENTITY_CROSSWALK_REVERSE_MISMATCH/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
  } finally {
    await clearDatabase();
  }
});

test("Firestore Emulator: USER_ACCOUNT owner field mismatch blocks linking without Actor or binding writes", async () => {
  await clearDatabase();
  const localId = "local_user_account_owner_mismatch_001";
  try {
    await seed(accountPath, {
      owner_user_id: fsString("owner-other"),
      account_lookup_owner_id: fsString(ownerId),
      account_lifecycle_status: fsString("ACTIVE")
    });
    await seed("identity_crosswalks/xw-account-owner-mismatch", {
      auth_uid: fsString("uid-a"),
      owner_user_id: fsString(ownerId)
    });

    const adapter = buildAdapter({
      authUid: "uid-a",
      accountOwnerQueryField: "account_lookup_owner_id"
    });
    await assert.rejects(
      adapter.ensureAndBindLocalActor({ localActorId: localId, displayName: "Account Owner Mismatch" }),
      /USER_ACCOUNT_OWNER_MISMATCH/
    );

    const actorRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/actors/${localId}`
    );
    assert.equal(actorRead.status, 404);
    const accountRead = await emulatorFetch(
      `${emulatorRoot}/v1/projects/${projectId}/databases/${databaseId}/documents/${accountPath}`
    );
    const account = await accountRead.json();
    assert.equal(account.fields.actor_id, undefined);
    assert.equal(account.fields.owner_user_id.stringValue, "owner-other");
  } finally {
    await clearDatabase();
  }
});
