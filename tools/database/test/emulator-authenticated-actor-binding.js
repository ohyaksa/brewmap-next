import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser
} from "firebase/auth";
import { createFirestoreRestTransactionClient } from "../src/firestore-rest-transaction-client.mjs";
import { createUserAccountActorBindingAdapter } from "../src/user-account-actor-binding.mjs";

const PROJECT_ID = "demo-brewmap-next";
const DATABASE_ID = "(default)";
// Firebase Emulator-only admin token; never use against a Production project.
const TEST_ACCESS_TOKEN = "owner";

function fsString(value) {
  return { stringValue: value };
}

function linkedIdentityQuery(collectionId, fieldPath, value) {
  return {
    collectionId,
    structuredQuery: {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: "EQUAL",
          value: fsString(value)
        }
      }
    }
  };
}

function createBindingAdapter({
  client,
  accountPath,
  actorId,
  authUidProvider
}) {
  return createUserAccountActorBindingAdapter({
    transactionClient: client,
    locators: {
      userAccountsByOwnerUserIdQuery: ({ ownerUserId }) =>
        linkedIdentityQuery("user_accounts", "owner_user_id", ownerUserId),
      userAccountsByActorIdQuery: ({ actorId: requestedActorId }) =>
        linkedIdentityQuery("user_accounts", "actor_id", requestedActorId),
      actorMasterDocument: ({ actorId: requestedActorId }) => "actors/" + requestedActorId,
      actorMasterDocumentName: ({ actorId: requestedActorId }) =>
        "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID +
        "/documents/actors/" + requestedActorId,
      identityCrosswalkByAuthUidQuery: ({ authUid }) =>
        linkedIdentityQuery("identity_crosswalks", "auth_uid", authUid),
      identityCrosswalkByOwnerUserIdQuery: ({ ownerUserId }) =>
        linkedIdentityQuery("identity_crosswalks", "owner_user_id", ownerUserId)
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
      identityCrosswalkFromDocument: document => ({
        authUid: document.fields.auth_uid?.stringValue,
        ownerUserId: document.fields.owner_user_id?.stringValue
      }),
      mapActorBindingUpdate: ({ accountDocumentName, actorId: boundActorId }) => ({
        update: {
          name: accountDocumentName,
          fields: { actor_id: fsString(boundActorId) }
        },
        updateMask: { fieldPaths: ["actor_id"] }
      })
    },
    verifyActorStatus: ({ actorId: checkedActorId, status }) =>
      checkedActorId === actorId && status === "ACTIVE",
    getAuthenticatedUid: authUidProvider,
    getInitialActorStatus: async () => "ACTIVE",
    assertEmulatorTarget: async () =>
      PROJECT_ID.startsWith("demo-") &&
      Boolean(process.env.FIRESTORE_EMULATOR_HOST) &&
      Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST),
    writeMode: "emulator-only"
  });
}

test("Auth Emulator verified ID token supplies the UID for the same-transaction Local Actor binding", async () => {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  assert.ok(authHost, "FIREBASE_AUTH_EMULATOR_HOST must be set by firebase emulators:exec");
  assert.ok(firestoreHost, "FIRESTORE_EMULATOR_HOST must be set by firebase emulators:exec");

  const suffix = randomUUID().replaceAll("-", "");
  const email = "binding-" + suffix + "@brewmap.local";
  const password = "Brewmap-Emulator-123";
  const ownerUserId = "owner_" + suffix;
  const localActorId = "local_" + suffix;
  const accountPath = "user_accounts/account_" + suffix;
  const crosswalkPath = "identity_crosswalks/crosswalk_" + suffix;
  const actorPath = "actors/" + localActorId;

  const app = initializeApp({
    apiKey: "demo-api-key",
    authDomain: "localhost",
    projectId: PROJECT_ID
  }, "brewmap-actor-binding-" + suffix);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://" + authHost, { disableWarnings: true });

  const client = createFirestoreRestTransactionClient({
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    apiRoot: "http://" + firestoreHost + "/v1",
    getAccessToken: async () => TEST_ACCESS_TOKEN
  });

  const documentName = relativePath =>
    "projects/" + PROJECT_ID + "/databases/" + DATABASE_ID +
    "/documents/" + relativePath;

  async function seed(path, fields) {
    await client.runTransaction(async tx => {
      tx.stageWrite({
        update: { name: documentName(path), fields },
        currentDocument: { exists: false }
      });
    });
  }

  async function readDocuments() {
    return client.runTransaction(async tx => ({
      account: await tx.getDocument({ documentPath: accountPath }),
      actor: await tx.getDocument({ documentPath: actorPath })
    }));
  }

  async function cleanupDocuments() {
    await client.runTransaction(async tx => {
      for (const path of [crosswalkPath, accountPath, actorPath]) {
        tx.stageWrite({ delete: documentName(path) });
      }
    });
  }

  try {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    const idToken = await credential.user.getIdToken(true);

    // Firebase Auth Emulator validates the signed ID token and returns its
    // authoritative localId. The account-binding adapter receives only that
    // server-verified UID, never a client-supplied ownerUserId.
    const getVerifiedUid = async token => {
      const response = await fetch(
        "http://" + authHost +
        "/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-api-key",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ idToken: token })
        }
      );
      if (!response.ok) throw new Error("AUTH_ID_TOKEN_NOT_VERIFIED");
      const payload = await response.json();
      if (!Array.isArray(payload.users) || payload.users.length !== 1 ||
          typeof payload.users[0]?.localId !== "string" || !payload.users[0].localId) {
        throw new Error("AUTH_ID_TOKEN_UID_RESPONSE_INVALID");
      }
      return payload.users[0].localId;
    };

    await seed(accountPath, {
      owner_user_id: fsString(ownerUserId),
      account_lifecycle_status: fsString("ACTIVE")
    });
    await seed(crosswalkPath, {
      auth_uid: fsString(credential.user.uid),
      owner_user_id: fsString(ownerUserId)
    });

    const invalidAdapter = createBindingAdapter({
      client,
      accountPath,
      actorId: localActorId,
      authUidProvider: async () => getVerifiedUid("not-a-valid-firebase-id-token")
    });
    await assert.rejects(
      invalidAdapter.ensureAndBindLocalActor({
        localActorId,
        displayName: "Auth Emulator Test Profile"
      }),
      /AUTH_ID_TOKEN_NOT_VERIFIED/
    );

    const afterInvalidToken = await readDocuments();
    assert.equal(afterInvalidToken.result.actor, null);
    assert.equal(afterInvalidToken.result.account.fields.actor_id, undefined,
      "an invalid ID token must not create an Actor or bind USER_ACCOUNT");

    const adapter = createBindingAdapter({
      client,
      accountPath,
      actorId: localActorId,
      authUidProvider: async () => getVerifiedUid(idToken)
    });
    const linked = await adapter.ensureAndBindLocalActor({
      localActorId,
      displayName: "Auth Emulator Test Profile"
    });

    assert.equal(linked.result.authUid, credential.user.uid);
    assert.equal(linked.result.ownerUserId, ownerUserId);
    assert.equal(linked.result.actorId, localActorId);
    assert.equal(linked.result.actorCreated, true);
    assert.equal(linked.result.bindingCreated, true);

    const afterValidToken = await readDocuments();
    assert.equal(afterValidToken.result.account.fields.actor_id.stringValue, localActorId);
    assert.equal(afterValidToken.result.actor.fields.actor_id.stringValue, localActorId);
    assert.equal(afterValidToken.result.actor.fields.actor_type.stringValue, "person");
  } finally {
    await cleanupDocuments().catch(() => {});
    if (auth.currentUser) await deleteUser(auth.currentUser).catch(() => {});
    await deleteApp(app);
  }
});
