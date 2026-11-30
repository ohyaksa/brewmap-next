import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseAdminAuthProvisioningAdapter } from "../src/firebase-admin-auth-adapter.js";

function makeAuth(overrides = {}) {
  const calls = [];
  const user = {
    uid: "bma1_11111111-1111-4111-8111-111111111111",
    email: "user123@synthetic.invalid",
    disabled: true,
    customClaims: { privateClaim: "must-not-escape" },
    metadata: { creationTime: "synthetic" },
    passwordHash: "must-not-escape"
  };
  return {
    calls,
    user,
    auth: {
      async getUser(uid) {
        calls.push(["getUser", uid]);
        if (overrides.getUserError) throw overrides.getUserError;
        return { ...user, uid };
      },
      async getUserByEmail(email) {
        calls.push(["getUserByEmail", email]);
        if (overrides.getUserByEmailError) throw overrides.getUserByEmailError;
        return { ...user, email };
      },
      async createUser(input) {
        calls.push(["createUser", input]);
        if (overrides.createUserError) throw overrides.createUserError;
        return { ...user, ...input };
      },
      async updateUser(uid, patch) {
        calls.push(["updateUser", uid, patch]);
        if (overrides.updateUserError) throw overrides.updateUserError;
        return { ...user, uid, ...patch };
      }
    }
  };
}

test("adapter requires a complete Firebase Admin Auth port", () => {
  assert.throws(
    () => createFirebaseAdminAuthProvisioningAdapter({ auth: {} }),
    /FIREBASE_ADMIN_AUTH_ADAPTER_REQUIRED:getUser/
  );
});

test("getUserByUid returns only UID, email and disabled state", async () => {
  const h = makeAuth();
  const adapter = createFirebaseAdminAuthProvisioningAdapter({ auth: h.auth });
  const result = await adapter.getUserByUid(h.user.uid);
  assert.deepEqual(result, {
    uid: h.user.uid,
    email: h.user.email,
    disabled: true
  });
  assert.equal(Object.hasOwn(result, "customClaims"), false);
  assert.equal(Object.hasOwn(result, "passwordHash"), false);
  assert.deepEqual(h.calls, [["getUser", h.user.uid]]);
});

test("findByEmail returns the minimum trusted UserRecord projection", async () => {
  const h = makeAuth();
  const adapter = createFirebaseAdminAuthProvisioningAdapter({ auth: h.auth });
  assert.deepEqual(await adapter.findByEmail(h.user.email), {
    uid: h.user.uid,
    email: h.user.email,
    disabled: true
  });
});

test("Auth user-not-found reads return null, while other provider failures propagate", async () => {
  const missingByUid = makeAuth({ getUserError: { code: "auth/user-not-found" } });
  const missingByEmail = makeAuth({ getUserByEmailError: { code: "auth/user-not-found" } });
  const adapterA = createFirebaseAdminAuthProvisioningAdapter({ auth: missingByUid.auth });
  const adapterB = createFirebaseAdminAuthProvisioningAdapter({ auth: missingByEmail.auth });
  assert.equal(await adapterA.getUserByUid(missingByUid.user.uid), null);
  assert.equal(await adapterB.findByEmail(missingByEmail.user.email), null);

  const failed = makeAuth({ getUserError: { code: "auth/internal-error" } });
  const adapterC = createFirebaseAdminAuthProvisioningAdapter({ auth: failed.auth });
  await assert.rejects(() => adapterC.getUserByUid(failed.user.uid), error => error.code === "auth/internal-error");
});

test("createUser sends only the documented UID/email/password/disabled fields and requires disabled=true", async () => {
  const h = makeAuth();
  const adapter = createFirebaseAdminAuthProvisioningAdapter({ auth: h.auth });
  const result = await adapter.createUser({
    uid: h.user.uid,
    email: h.user.email,
    password: "123456",
    disabled: true,
    provisioningRequestId: "must-not-be-forwarded",
    ownerUserId: "must-not-be-forwarded"
  });
  assert.deepEqual(Object.keys(h.calls[0][1]).sort(), ["disabled", "email", "password", "uid"]);
  assert.deepEqual(result, { uid: h.user.uid, email: h.user.email, disabled: true });
  assert.equal(Object.hasOwn(result, "provisioningRequestId"), false);
  await assert.rejects(() => adapter.createUser({
    uid: h.user.uid,
    email: h.user.email,
    password: "123456",
    disabled: false
  }), /PROVISIONING_AUTH_MUST_START_DISABLED/);
});

test("setDisabled updates only the disabled property", async () => {
  const h = makeAuth();
  const adapter = createFirebaseAdminAuthProvisioningAdapter({ auth: h.auth });
  const result = await adapter.setDisabled({ uid: h.user.uid, disabled: false });
  assert.deepEqual(h.calls[0], ["updateUser", h.user.uid, { disabled: false }]);
  assert.deepEqual(result, { uid: h.user.uid, email: h.user.email, disabled: false });
});

test("all external identifiers are validated before calling Firebase Admin", async () => {
  const h = makeAuth();
  const adapter = createFirebaseAdminAuthProvisioningAdapter({ auth: h.auth });
  await assert.rejects(() => adapter.getUserByUid(" "));
  await assert.rejects(() => adapter.findByEmail(""));
  await assert.rejects(() => adapter.createUser({ uid: "", email: h.user.email, password: "123456", disabled: true }));
  await assert.rejects(() => adapter.createUser({ uid: h.user.uid, email: h.user.email, password: "", disabled: true }));
  assert.equal(h.calls.length, 0);
});
