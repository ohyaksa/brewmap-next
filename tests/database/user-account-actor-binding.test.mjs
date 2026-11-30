import test from "node:test";
import assert from "node:assert/strict";
import {
  createUserAccountActorBindingAdapter,
  assertFirestoreDocumentIdSegment,
  assertFirebaseAuthUidDocumentId,
  assertCanonicalOwnerUserId,
  assertProvisioningRequestId,
  assertSafeErrorCode,
  assertProvisioningRequestIdentity
} from "../../tools/database/src/user-account-actor-binding.mjs";

const OWNER = "usr1_" + "A".repeat(43);
const OTHER_OWNER = "usr1_" + "B".repeat(42) + "A";
const ACTOR = "actor-1";
const PROVISIONING_REQUEST_ID = "prv_00000000-0000-4000-8000-000000000001";
function crosswalkFields(authUid, ownerUserId = OWNER, overrides = {}) {
  return {
    auth_uid: { stringValue: authUid },
    owner_user_id: { stringValue: ownerUserId },
    provisioning_request_id: { stringValue: PROVISIONING_REQUEST_ID },
    created_at: { timestampValue: "2026-11-29T10:00:00.000Z" },
    ...overrides
  };
}
const ACCOUNT_PATH = "user_accounts/" + OWNER;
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
  writeMode = "disabled", attestation = async () => true, duplicateActorOwner = null,
  authenticatedUid = "uid-1" } = {}) {
  const account = { name: "projects/demo-brewmap-next/databases/(default)/documents/" + ACCOUNT_PATH,
    fields: {
      owner_user_id: { stringValue: OWNER },
      canonical_user_id: { stringValue: "user123" },
      auth_uid: { stringValue: "uid-1" },
      account_lifecycle_status: { stringValue: "ACTIVE" },
      ...(actorId ? { actor_id: { stringValue: actorId } } : {})
    } };
  const actor = { name: "projects/demo-brewmap-next/databases/(default)/documents/" + ACTOR_PATH,
    fields: { actor_id: { stringValue: ACTOR }, actor_type: { stringValue: "person" }, status: { stringValue: actorStatus } } };
  const crosswalkPath = "identity_crosswalks/uid-1";
  const crosswalk = {
    name: "projects/demo-brewmap-next/databases/(default)/documents/" + crosswalkPath,
    fields: crosswalkFields("uid-1")
  };
  const docs = new Map([[ACCOUNT_PATH, account], [ACTOR_PATH, actor], [crosswalkPath, crosswalk]]);
  const writes = [];
  const calls = [];
  const counters = { transactionEntryCount: 0, writeCount: 0, uidProviderCallCount: 0 };
  const txClient = {
    async runTransaction(work) {
      counters.transactionEntryCount += 1;
      const pending = [];
      const tx = {
        async getDocument({ documentPath }) { calls.push(["get", documentPath]); return docs.get(documentPath) || null; },
        async runQuery({ collectionId, structuredQuery }) {
          calls.push(["query", collectionId, structuredQuery.where.fieldFilter.field.fieldPath]);
          const filter = structuredQuery.where.fieldFilter;
          const all = collectionId === "user_accounts" ? [account]
            : collectionId === "identity_crosswalks" ? [{
                name: "projects/demo-brewmap-next/databases/(default)/documents/identity_crosswalks/xw-1",
                fields: {
                  auth_uid: { stringValue: "uid-1" },
                  owner_user_id: { stringValue: OWNER }
                }
              }] : [];
          const extra = duplicateActorOwner && filter.field.fieldPath === "actor_id"
            ? [{ name: "projects/demo-brewmap-next/databases/(default)/documents/user_accounts/" + duplicateActorOwner,
                fields: { owner_user_id: { stringValue: duplicateActorOwner }, account_lifecycle_status: { stringValue: "ACTIVE" }, actor_id: { stringValue: ACTOR } } }]
            : [];
          return all.concat(extra).filter(d => d.fields[filter.field.fieldPath]?.stringValue === filter.value.stringValue);
        },
        stageWrite(write) { pending.push(write); }
      };
      const result = await work(tx);
      writes.push(...pending);
      counters.writeCount += pending.length;
      return { result, commit: pending.length ? { ok: true } : null };
    }
  };
  const adapter = createUserAccountActorBindingAdapter({
    transactionClient: txClient,
    locators: {
      userAccountsByOwnerUserIdQuery: ({ ownerUserId }) => querySpec("user_accounts", "owner_user_id", ownerUserId),
      userAccountsByActorIdQuery: ({ actorId: id }) => querySpec("user_accounts", "actor_id", id),
      actorMasterDocument: ({ actorId: id }) => "actors/" + id,
      identityCrosswalkByAuthUidQuery: ({ authUid }) => querySpec("identity_crosswalks", "auth_uid", authUid),
      identityCrosswalkByOwnerUserIdQuery: ({ ownerUserId }) => querySpec("identity_crosswalks", "owner_user_id", ownerUserId)
    },
    mappers: {
      userAccountFromDocument: d => ({
        ownerUserId: d.fields.owner_user_id?.stringValue,
        canonicalUserId: d.fields.canonical_user_id?.stringValue,
        authUid: d.fields.auth_uid?.stringValue,
        actorId: d.fields.actor_id?.stringValue || null,
        lifecycleStatus: d.fields.account_lifecycle_status?.stringValue
      }),
      actorMasterFromDocument: d => ({
        actorId: d.fields.actor_id?.stringValue,
        actorType: d.fields.actor_type?.stringValue,
        status: d.fields.status?.stringValue
      }),
      mapActorBindingUpdate: ({ accountDocumentName, actorId: id }) => ({
        update: { name: accountDocumentName, fields: { actor_id: { stringValue: id } } },
        updateMask: { fieldPaths: ["actor_id"] }
      }),
      identityCrosswalkFromDocument: d => ({
        authUid: d.fields.auth_uid?.stringValue,
        ownerUserId: d.fields.owner_user_id?.stringValue
      })
    },
    verifyActorStatus: verifier,
    assertEmulatorTarget: attestation,
    getAuthenticatedUid: async () => {
      counters.uidProviderCallCount += 1;
      return authenticatedUid;
    },
    writeMode
  });
  return { adapter, docs, writes, calls, counters };
}


test("Auth UID Runtime preflight rejects invalid values before transaction entry", async () => {
  const invalidUids = [
    "",
    "/",
    "contains/slash",
    ".",
    "..",
    "__reserved__",
    "x".repeat(129),
    "\uD800",
    "\uDC00"
  ];
  for (const authUid of invalidUids) {
    const { adapter, writes, counters } = fixture({ actorId: ACTOR, authenticatedUid: authUid });
    await assert.rejects(
      adapter.resolveByAuthenticatedUid({ authUid }),
      /AUTHENTICATED_UID_INVALID/,
      "must reject " + JSON.stringify(authUid)
    );
    assert.equal(counters.transactionEntryCount, 0);
    assert.equal(counters.writeCount, 0);
    assert.equal(writes.length, 0);
  }
});

test("Valid Auth UID enters one transaction and preserves the composite Actor proof", async () => {
  const { adapter, counters, writes } = fixture({ actorId: ACTOR });
  const resolved = await adapter.resolveByAuthenticatedUid({ authUid: "uid-1" });
  assert.equal(resolved.result.authUid, "uid-1");
  assert.equal(resolved.result.oneToOneVerified, true);
  assert.equal(resolved.result.identityMappingVerified, true);
  assert.equal(resolved.result.actorOwnershipVerified, true);
  assert.equal(counters.transactionEntryCount, 1);
  assert.equal(counters.writeCount, 0);
  assert.equal(writes.length, 0);
});

test("Auth UID Runtime preflight accepts 128 Unicode code points and preserves exact input", () => {
  const uid = "😀".repeat(128);
  assert.equal(assertFirebaseAuthUidDocumentId(uid), uid);
  assert.equal(assertFirebaseAuthUidDocumentId(" uid "), " uid ");
  assert.equal(Array.from(assertFirebaseAuthUidDocumentId(uid)).length, 128);
  assert.throws(() => assertFirebaseAuthUidDocumentId("😀".repeat(129)), /AUTHENTICATED_UID_INVALID/);
});

test("Firestore document ID segment enforces UTF-8 byte length and well-formed UTF-16", () => {
  const exactly1500Bytes = "a".repeat(1500);
  const oneByteOver = "a".repeat(1499) + "é";
  assert.equal(assertFirestoreDocumentIdSegment(exactly1500Bytes), exactly1500Bytes);
  assert.throws(() => assertFirestoreDocumentIdSegment(oneByteOver), /FIRESTORE_DOCUMENT_ID_SEGMENT_INVALID/);
  assert.equal(assertFirestoreDocumentIdSegment("😀"), "😀");
  assert.throws(() => assertFirestoreDocumentIdSegment("\uD800"), /FIRESTORE_DOCUMENT_ID_SEGMENT_INVALID/);
  assert.throws(() => assertFirestoreDocumentIdSegment("\uDC00"), /FIRESTORE_DOCUMENT_ID_SEGMENT_INVALID/);
});

test("owner_user_id enforces canonical HMAC Base64URL final pad bits", async () => {
  const prefix = "usr1_" + "A".repeat(42);
  const validFinalCharacters = "AEIMQUYcgkosw048";
  const base64UrlAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  for (const finalCharacter of validFinalCharacters) {
    assert.equal(assertCanonicalOwnerUserId(prefix + finalCharacter), prefix + finalCharacter);
  }
  for (const finalCharacter of base64UrlAlphabet) {
    if (!validFinalCharacters.includes(finalCharacter)) {
      assert.throws(() => assertCanonicalOwnerUserId(prefix + finalCharacter), /OWNER_USER_ID_FORMAT_INVALID/);
    }
  }
  assert.throws(() => assertCanonicalOwnerUserId("usr1_short"), /OWNER_USER_ID_FORMAT_INVALID/);

  const { adapter, counters, writes } = fixture();
  await assert.rejects(adapter.resolveByOwnerUserId({ ownerUserId: "owner-b" }), /OWNER_USER_ID_FORMAT_INVALID/);
  assert.equal(counters.transactionEntryCount, 0);
  assert.equal(counters.writeCount, 0);
  assert.equal(writes.length, 0);
});

test("Crosswalk owner_user_id is validated before constructing the USER_ACCOUNT document path", async () => {
  const invalidOwner = "usr1_" + "A".repeat(42) + "B";
  const crosswalkPath = "identity_crosswalks/uid-1";
  const reads = [];
  const { adapter } = fixture();
  await assert.rejects(
    adapter.resolveIdentityMappingInTransaction({
      tx: {
        async getDocument({ documentPath }) {
          reads.push(documentPath);
          if (documentPath !== crosswalkPath) return null;
          return {
            name: "projects/demo-brewmap-next/databases/(default)/documents/" + crosswalkPath,
            fields: crosswalkFields("uid-1", invalidOwner)
          };
        }
      },
      authUid: "uid-1"
    }),
    /IDENTITY_CROSSWALK_OWNER_USER_ID_FORMAT_INVALID/
  );
  assert.deepEqual(reads, [crosswalkPath]);
});

test("Provisioning Request ID and owner_user_id are validated together", () => {
  const valid = assertProvisioningRequestIdentity({
    requestId: "prv_12345678-1234-4abc-8def-1234567890ab",
    ownerUserId: OWNER,
    lastErrorCode: "SAFE_REASON_1"
  });
  assert.deepEqual(valid, {
    requestId: "prv_12345678-1234-4abc-8def-1234567890ab",
    ownerUserId: OWNER,
    lastErrorCode: "SAFE_REASON_1"
  });
  assert.throws(() => assertProvisioningRequestIdentity({
    requestId: "prv_12345678-1234-1abc-8def-1234567890ab",
    ownerUserId: OWNER
  }), /PROVISIONING_REQUEST_ID_INVALID/);
  assert.throws(() => assertProvisioningRequestIdentity({
    requestId: "prv_12345678-1234-4abc-8def-1234567890ab",
    ownerUserId: "bad-owner"
  }), /OWNER_USER_ID_FORMAT_INVALID/);
  assert.throws(() => assertProvisioningRequestIdentity({
    requestId: "prv_12345678-1234-4abc-8def-1234567890ab",
    ownerUserId: OWNER,
    lastErrorCode: "bad reason"
  }), /SAFE_ERROR_CODE_INVALID/);
});

test("Provisioning Request ID validator requires canonical lowercase UUIDv4", () => {
  const base = "prv_12345678-1234-4abc-8def-1234567890ab";
  assert.equal(assertProvisioningRequestId(base), base);
  for (const variant of "89ab") {
    const value = "prv_12345678-1234-4abc-" + variant + "def-1234567890ab";
    assert.equal(assertProvisioningRequestId(value), value);
  }
  for (const invalid of [
    "prv_12345678-1234-1abc-8def-1234567890ab",
    "prv_12345678-1234-4abc-cdef-1234567890ab",
    "PRV_12345678-1234-4abc-8def-1234567890ab",
    "12345678-1234-4abc-8def-1234567890ab",
    base.toUpperCase(),
    base + "x"
  ]) {
    assert.throws(() => assertProvisioningRequestId(invalid), /PROVISIONING_REQUEST_ID_INVALID/);
  }
});

test("SafeErrorCode validator matches the Sidecar 1.0.1 contract", () => {
  const valid = "A_".repeat(32);
  assert.equal(assertSafeErrorCode(valid), valid);
  assert.equal(assertSafeErrorCode("A"), "A");
  for (const invalid of ["", "lowercase", "HAS SPACE", "A".repeat(65), "A-B"]) {
    assert.throws(() => assertSafeErrorCode(invalid), /SAFE_ERROR_CODE_INVALID/);
  }
});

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
  const { adapter, writes } = fixture({ actorId: ACTOR, duplicateActorOwner: OTHER_OWNER });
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
  const { adapter, writes } = fixture({ writeMode: "emulator-only", duplicateActorOwner: OTHER_OWNER });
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
    fields: { owner_user_id: { stringValue: OWNER }, account_lifecycle_status: { stringValue: "ACTIVE" } }
  };
  const pendingWrites = [];
  const transactionQueries = [];
  const counters = { transactionEntryCount: 0, transactionCallbackInvocationCount: 0, uidProviderCallCount: 0 };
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
      counters.transactionEntryCount += 1;
      counters.transactionCallbackInvocationCount += 1;
      let result = await work(tx);
      pendingWrites.length = 0; // discard first attempt to simulate an aborted/retried callback
      counters.transactionCallbackInvocationCount += 1;
      result = await work(tx);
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
        actorId: document.fields.actor_id?.stringValue || null,
        lifecycleStatus: document.fields.account_lifecycle_status?.stringValue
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
    getAuthenticatedUid: async () => {
      assert.equal(counters.transactionEntryCount, 0, "Auth UID must be acquired before transaction entry");
      counters.uidProviderCallCount += 1;
      return "uid-trusted";
    },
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
  assert.equal(counters.transactionEntryCount, 1);
  assert.equal(counters.transactionCallbackInvocationCount, 2, "test simulates retryable callback re-entry");
  assert.equal(counters.uidProviderCallCount, 1, "Auth UID must not be reacquired on callback retry");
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
      userAccountFromDocument: () => ({ ownerUserId: OWNER, actorId: null, lifecycleStatus: "ACTIVE" }),
      actorMasterFromDocument: () => ({ actorId: localActorId, actorType: "person", status: "ACTIVE" }),
      mapActorBindingUpdate: () => ({})
    },
    verifyActorStatus: async () => true,
    assertEmulatorTarget: async () => true,
    getAuthenticatedUid: async () => {
      assert.equal(counters.transactionEntryCount, 0, "Auth UID must be acquired before transaction entry");
      counters.uidProviderCallCount += 1;
      return "uid-trusted";
    },
    writeMode: "emulator-only"
  });

  await assert.rejects(
    adapter.ensureAndBindLocalActor({ localActorId, displayName: "Home", ownerUserId: "attacker-selected-owner" }),
    /IDENTITY_CROSSWALK_PHYSICAL_ADAPTER_REQUIRED/
  );
});


test("HostSession resolver uses deterministic Sidecar document IDs inside the caller-owned transaction", async () => {
  const crosswalkPath = "identity_crosswalks/uid-1";
  const accountPath = ACCOUNT_PATH;
  const crosswalk = {
    name: "projects/demo-brewmap-next/databases/(default)/documents/" + crosswalkPath,
    fields: crosswalkFields("uid-1")
  };
  const actor = {
    name: "projects/demo-brewmap-next/databases/(default)/documents/" + ACTOR_PATH,
    fields: { actor_id: { stringValue: ACTOR }, actor_type: { stringValue: "person" }, status: { stringValue: "ACTIVE" } }
  };
  const account = {
    name: "projects/demo-brewmap-next/databases/(default)/documents/" + accountPath,
    fields: {
      owner_user_id: { stringValue: OWNER },
      canonical_user_id: { stringValue: "user123" },
      auth_uid: { stringValue: "uid-1" },
      account_lifecycle_status: { stringValue: "ACTIVE" },
      actor_id: { stringValue: ACTOR }
    }
  };
  const docs = new Map([[crosswalkPath, crosswalk], [accountPath, account], [ACTOR_PATH, actor]]);
  const pointReads = [];
  const queryCalls = [];
  const tx = {
    async getDocument({ documentPath }) {
      pointReads.push(documentPath);
      return docs.get(documentPath) || null;
    },
    async runQuery(spec) {
      const field = spec.structuredQuery.where.fieldFilter.field.fieldPath;
      const value = spec.structuredQuery.where.fieldFilter.value.stringValue;
      queryCalls.push({ collectionId: spec.collectionId, field, value });
      if (spec.collectionId === "user_accounts" && field === "actor_id" && value === ACTOR) return [account];
      return [];
    },
    stageWrite() { throw new Error("RESOLVER_MUST_NOT_WRITE"); }
  };
  const { adapter } = fixture({ actorId: ACTOR });
  const resolved = await adapter.resolveOwnerActorInTransaction({ tx, authUid: "uid-1" });
  assert.deepEqual(resolved, {
    authUid: "uid-1",
    ownerUserId: OWNER,
    ownerActorId: ACTOR,
    lifecycleStatus: "ACTIVE",
    identityMappingVerified: true,
    actorOwnershipVerified: true,
    oneToOneVerified: true
  });
  assert.deepEqual(pointReads.slice(0, 2), [crosswalkPath, accountPath]);
  assert.ok(!queryCalls.some(call => call.collectionId === "identity_crosswalks"));
  assert.ok(queryCalls.some(call => call.collectionId === "user_accounts" && call.field === "actor_id"));
});

test("Sidecar identity mapping returns identityMappingVerified without claiming Actor proof", async () => {
  const crosswalkPath = "identity_crosswalks/uid-1";
  const docs = new Map([
    [crosswalkPath, {
      name: "projects/demo-brewmap-next/databases/(default)/documents/" + crosswalkPath,
      fields: crosswalkFields("uid-1")
    }],
    [ACCOUNT_PATH, {
      name: "projects/demo-brewmap-next/databases/(default)/documents/" + ACCOUNT_PATH,
      fields: {
        owner_user_id: { stringValue: OWNER },
        canonical_user_id: { stringValue: "user123" },
        auth_uid: { stringValue: "uid-1" },
        account_lifecycle_status: { stringValue: "PENDING_ACTIVATION" }
      }
    }]
  ]);
  const { adapter, writes } = fixture();
  const mapping = await adapter.resolveIdentityMappingInTransaction({
    tx: {
      async getDocument({ documentPath }) { return docs.get(documentPath) || null; }
    },
    authUid: "uid-1"
  });
  assert.deepEqual(mapping, {
    authUid: "uid-1",
    ownerUserId: OWNER,
    canonicalUserId: "user123",
    accountLifecycleStatus: "PENDING_ACTIVATION",
    actorIdCandidate: null,
    accountDocumentName: "projects/demo-brewmap-next/databases/(default)/documents/" + ACCOUNT_PATH,
    identityMappingVerified: true
  });
  assert.equal(Object.hasOwn(mapping, "oneToOneVerified"), false);
  assert.equal(writes.length, 0);
});

test("Sidecar resolver rejects missing or malformed Crosswalk provenance before reading USER_ACCOUNT", async () => {
  const prefix = "projects/demo-brewmap-next/databases/(default)/documents/";
  const crosswalkPath = "identity_crosswalks/uid-1";
  const cases = [
    {
      label: "missing provisioning request ID",
      fields: crosswalkFields("uid-1", OWNER, { provisioning_request_id: undefined }),
      expected: /IDENTITY_CROSSWALK_PROVISIONING_REQUEST_ID_INVALID/
    },
    {
      label: "malformed provisioning request ID",
      fields: crosswalkFields("uid-1", OWNER, { provisioning_request_id: { stringValue: "request-1" } }),
      expected: /IDENTITY_CROSSWALK_PROVISIONING_REQUEST_ID_INVALID/
    },
    {
      label: "created_at stored as string instead of Firestore Timestamp",
      fields: crosswalkFields("uid-1", OWNER, {
        created_at: { stringValue: "2026-11-29T10:00:00.000Z" }
      }),
      expected: /IDENTITY_CROSSWALK_CREATED_AT_INVALID/
    },
    {
      label: "malformed Firestore Timestamp",
      fields: crosswalkFields("uid-1", OWNER, {
        created_at: { timestampValue: "not-a-timestamp" }
      }),
      expected: /IDENTITY_CROSSWALK_CREATED_AT_INVALID/
    }
  ];
  for (const item of cases) {
    const reads = [];
    const { adapter } = fixture();
    await assert.rejects(
      adapter.resolveIdentityMappingInTransaction({
        tx: {
          async getDocument({ documentPath }) {
            reads.push(documentPath);
            if (documentPath !== crosswalkPath) return null;
            return { name: prefix + crosswalkPath, fields: item.fields };
          }
        },
        authUid: "uid-1"
      }),
      item.expected,
      item.label
    );
    assert.deepEqual(reads, [crosswalkPath], "invalid Crosswalk provenance must stop before USER_ACCOUNT read");
  }
});

test("Sidecar resolver rejects missing Crosswalk, wrong document ID, and reverse pointer mismatch", async () => {
  const { adapter, writes } = fixture();
  const prefix = "projects/demo-brewmap-next/databases/(default)/documents/";
  const account = {
    name: prefix + ACCOUNT_PATH,
    fields: {
      owner_user_id: { stringValue: OWNER },
      canonical_user_id: { stringValue: "user123" },
      auth_uid: { stringValue: "uid-other" },
      account_lifecycle_status: { stringValue: "ACTIVE" }
    }
  };
  const crosswalkPath = "identity_crosswalks/uid-1";
  const cases = [
    { label: "missing Crosswalk", docs: new Map() , expected: /IDENTITY_CROSSWALK_NOT_FOUND/ },
    { label: "wrong document ID", docs: new Map([[crosswalkPath, {
      name: prefix + "identity_crosswalks/uid-other",
      fields: crosswalkFields("uid-1")
    }]]), expected: /IDENTITY_CROSSWALK_DOCUMENT_ID_MISMATCH/ },
    { label: "reverse UID mismatch", docs: new Map([
      [crosswalkPath, {
        name: prefix + crosswalkPath,
        fields: crosswalkFields("uid-1")
      }],
      [ACCOUNT_PATH, account]
    ]), expected: /USER_ACCOUNT_AUTH_UID_MISMATCH/ }
  ];
  for (const item of cases) {
    await assert.rejects(
      adapter.resolveIdentityMappingInTransaction({
        tx: { async getDocument({ documentPath }) { return item.docs.get(documentPath) || null; } },
        authUid: "uid-1"
      }),
      item.expected,
      item.label
    );
  }
  assert.equal(writes.length, 0);
});

test("HostSession resolver rejects inactive USER_ACCOUNT before Actor reads and performs no writes", async () => {
  const crosswalkPath = "identity_crosswalks/uid-1";
  const docs = new Map([
    [crosswalkPath, {
      name: "projects/demo-brewmap-next/databases/(default)/documents/" + crosswalkPath,
      fields: crosswalkFields("uid-1")
    }],
    [ACCOUNT_PATH, {
      name: "projects/demo-brewmap-next/databases/(default)/documents/" + ACCOUNT_PATH,
      fields: {
        owner_user_id: { stringValue: OWNER },
        canonical_user_id: { stringValue: "user123" },
        auth_uid: { stringValue: "uid-1" },
        account_lifecycle_status: { stringValue: "PENDING_ACTIVATION" },
        actor_id: { stringValue: ACTOR }
      }
    }]
  ]);
  const { adapter, writes } = fixture();
  const pointReads = [];
  const tx = {
    async getDocument({ documentPath }) {
      pointReads.push(documentPath);
      if (pointReads.length <= 2) return docs.get(documentPath) || null;
      throw new Error("ACTOR_READ_MUST_NOT_OCCUR");
    },
    async runQuery() { throw new Error("ACTOR_BINDING_QUERY_MUST_NOT_OCCUR"); },
    stageWrite() { throw new Error("RESOLVER_MUST_NOT_WRITE"); }
  };
  await assert.rejects(adapter.resolveOwnerActorInTransaction({ tx, authUid: "uid-1" }), /USER_ACCOUNT_NOT_ACTIVE/);
  assert.deepEqual(pointReads, [crosswalkPath, ACCOUNT_PATH]);
  assert.equal(writes.length, 0);
});
