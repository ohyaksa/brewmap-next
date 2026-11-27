import test from "node:test";
import assert from "node:assert/strict";
import { createAuthService } from "../src/auth-service.js";

function makeHarness({
  lifecycleStatus = "ACTIVE",
  currentUser = { uid: "uid-1" },
  failLifecycleRead = false,
  failSignIn = null,
  failReauth = null,
  failUpdate = null,
  failAudit = false
} = {}) {
  const calls = [];
  const auditRecords = [];
  const auth = {
    async signInWithEmailAndPassword(input) {
      calls.push(["signIn", input]);
      if (failSignIn) throw failSignIn;
      return { uid: "uid-1" };
    },
    async getCurrentProviderUser() { calls.push(["getCurrentProviderUser"]); return currentUser; },
    async signOut() { calls.push(["signOut"]); },
    async reauthenticateCurrentUser(input) {
      calls.push(["reauthenticate", input]);
      if (failReauth) throw failReauth;
    },
    async updateCurrentUserPassword(input) {
      calls.push(["updatePassword", input]);
      if (failUpdate) throw failUpdate;
    }
  };
  const accountState = {
    async getOwnAccountLifecycleStatus(input) {
      calls.push(["getLifecycle", input]);
      if (failLifecycleRead) throw new Error("private read detail");
      return lifecycleStatus;
    }
  };
  const audit = {
    async appendPasswordChanged(input) {
      calls.push(["audit", input]);
      if (failAudit) throw new Error("private audit detail");
      auditRecords.push(input);
    }
  };
  return {
    service: createAuthService({ auth, accountState, audit, aliasDomain: "auth.brewmap.app" }),
    calls,
    auditRecords
  };
}

function getCode(promise, code) {
  return assert.rejects(promise, error => error?.code === code);
}

test("ordinary login normalizes the ID and does not apply the new-password length policy", async () => {
  const h = makeHarness();
  const user = await h.service.signInWithPassword({ userId: "User123", password: "old" });
  assert.deepEqual(user, { uid: "uid-1", userId: "user123" });
  assert.equal(h.calls[0][1].virtualEmail, "user123@auth.brewmap.app");
  assert.equal(Object.hasOwn(user, "virtualEmail"), false);
  assert.equal(h.calls.some(call => call[0] === "reauthenticate"), false);
});

test("ordinary login maps credential errors to a generic code", async () => {
  const h = makeHarness({ failSignIn: { code: "auth/user-not-found", message: "account disclosure" } });
  await getCode(h.service.signInWithPassword({ userId: "User123", password: "wrong" }), "INVALID_CREDENTIALS");
});

test("signOut delegates to the provider adapter", async () => {
  const h = makeHarness();
  await h.service.signOut();
  assert.deepEqual(h.calls, [["signOut"]]);
});

test("ACTIVE account can voluntarily change password in the required order", async () => {
  const h = makeHarness({ lifecycleStatus: "ACTIVE" });
  const result = await h.service.changeOwnPassword({
    currentPassword: "current", newPassword: "123456", confirmNewPassword: "123456"
  });
  assert.deepEqual(result, { status: "PASSWORD_CHANGED", credentialChanged: true, auditRecorded: true });
  assert.deepEqual(h.calls.map(call => call[0]), ["getCurrentProviderUser", "getLifecycle", "reauthenticate", "updatePassword", "audit"]);
  assert.deepEqual(h.auditRecords, [{ uid: "uid-1" }]);
});

test("PENDING_ACTIVATION account can change password without lifecycle mutation", async () => {
  const h = makeHarness({ lifecycleStatus: "PENDING_ACTIVATION" });
  await h.service.changeOwnPassword({ currentPassword: "current", newPassword: "abcdef", confirmNewPassword: "abcdef" });
  assert.equal(h.calls.some(call => call[0] === "transitionLifecycle"), false);
});

test("ACTIVATING, INACTIVE, UNKNOWN, missing and unexpected states fail closed", async t => {
  for (const status of ["ACTIVATING", "INACTIVE", "UNKNOWN", null, "", "OTHER"]) {
    await t.test(String(status), async () => {
      const h = makeHarness({ lifecycleStatus: status });
      await getCode(h.service.changeOwnPassword({ currentPassword: "current", newPassword: "123456", confirmNewPassword: "123456" }), "ACCOUNT_NOT_ELIGIBLE");
      assert.equal(h.calls.some(call => call[0] === "reauthenticate"), false);
    });
  }
});

test("missing session and unreadable account state fail closed", async () => {
  const noSession = makeHarness({ currentUser: null });
  await getCode(noSession.service.changeOwnPassword({}), "UNAUTHENTICATED");
  const unreadable = makeHarness({ failLifecycleRead: true });
  await getCode(unreadable.service.changeOwnPassword({ currentPassword: "x", newPassword: "123456", confirmNewPassword: "123456" }), "ACCOUNT_STATE_UNAVAILABLE");
  assert.equal(unreadable.calls.some(call => call[0] === "reauthenticate"), false);
});

test("confirmation mismatch blocks validation-dependent provider operations", async () => {
  const h = makeHarness();
  await getCode(h.service.changeOwnPassword({ currentPassword: "current", newPassword: "123456", confirmNewPassword: "654321" }), "PASSWORD_CONFIRMATION_MISMATCH");
  assert.equal(h.calls.some(call => call[0] === "reauthenticate"), false);
});

test("new password boundaries accept 6 and 12, reject 5 and 13, and permit numeric-only", async t => {
  for (const password of ["12345", "1234567890123"]) {
    await t.test(`reject ${password.length}`, async () => {
      const h = makeHarness();
      await getCode(h.service.changeOwnPassword({ currentPassword: "current", newPassword: password, confirmNewPassword: password }), "USER_PASSWORD_LENGTH_MUST_BE_6_TO_12");
      assert.equal(h.calls.some(call => call[0] === "reauthenticate"), false);
    });
  }
  for (const password of ["123456", "123456789012"]) {
    await t.test(`accept ${password.length}`, async () => {
      const h = makeHarness();
      const result = await h.service.changeOwnPassword({ currentPassword: "current", newPassword: password, confirmNewPassword: password });
      assert.equal(result.status, "PASSWORD_CHANGED");
    });
  }
});

test("reauthentication failure prevents password update and Audit", async () => {
  const h = makeHarness({ failReauth: { code: "auth/wrong-password" } });
  await getCode(h.service.changeOwnPassword({ currentPassword: "wrong", newPassword: "123456", confirmNewPassword: "123456" }), "REAUTHENTICATION_FAILED");
  assert.equal(h.calls.some(call => call[0] === "updatePassword"), false);
  assert.equal(h.calls.some(call => call[0] === "audit"), false);
});

test("ambiguous update result is surfaced without automatic replay", async () => {
  const h = makeHarness({ failUpdate: { code: "PASSWORD_CHANGE_RESULT_UNKNOWN" } });
  await getCode(h.service.changeOwnPassword({ currentPassword: "current", newPassword: "123456", confirmNewPassword: "123456" }), "PASSWORD_CHANGE_RESULT_UNKNOWN");
  assert.equal(h.calls.filter(call => call[0] === "updatePassword").length, 1);
  assert.equal(h.calls.some(call => call[0] === "audit"), false);
});

test("confirmed password update with Audit failure remains a successful credential change", async () => {
  const h = makeHarness({ failAudit: true });
  const result = await h.service.changeOwnPassword({ currentPassword: "current", newPassword: "123456", confirmNewPassword: "123456" });
  assert.deepEqual(result, { status: "PASSWORD_CHANGED_AUDIT_PENDING", credentialChanged: true, auditRecorded: false });
  assert.equal(h.calls.filter(call => call[0] === "updatePassword").length, 1);
});

test("a provider network error after password-update submission is treated as an unknown result", async () => {
  const h = makeHarness({ failUpdate: { code: "auth/network-request-failed" } });
  await getCode(h.service.changeOwnPassword({ currentPassword: "current", newPassword: "123456", confirmNewPassword: "123456" }), "PASSWORD_CHANGE_RESULT_UNKNOWN");
  assert.equal(h.calls.filter(call => call[0] === "updatePassword").length, 1);
});

test("login core can be instantiated before password-change adapters are added", async () => {
  const calls = [];
  const service = createAuthService({
    aliasDomain: "auth.brewmap.app",
    auth: {
      async signInWithEmailAndPassword(input) { calls.push(input); return { uid: "uid-login-only" }; },
      async signOut() {}
    }
  });
  const user = await service.signInWithPassword({ userId: "User456", password: "legacy" });
  assert.deepEqual(user, { uid: "uid-login-only", userId: "user456" });
  assert.deepEqual(calls[0], { virtualEmail: "user456@auth.brewmap.app", password: "legacy" });
});


// ALL-010 internal security-boundary tests. These are not official BMN-TC IDs.
test("ALL-010 T-01: provider sign-in error messages never escape with password or virtual alias", async () => {
  const password = "SecretPass-7788";
  const virtualEmail = "user123@auth.brewmap.app";
  const h = makeHarness({
    failSignIn: {
      code: "auth/internal-error",
      message: `provider rejected ${password} for ${virtualEmail}`
    }
  });
  const error = await h.service.signInWithPassword({ userId: "User123", password })
    .then(() => null, value => value);
  assert.equal(error?.code, "INVALID_CREDENTIALS");
  assert.equal(error?.message, "INVALID_CREDENTIALS");
  assert.equal(error.message.includes(password), false);
  assert.equal(error.message.includes(virtualEmail), false);
});

test("ALL-010 T-01: provider password-update error messages never escape with secrets", async () => {
  const password = "NewSecret-8899";
  const virtualEmail = "user123@auth.brewmap.app";
  const h = makeHarness({
    failUpdate: {
      code: "auth/internal-error",
      message: `failed for ${password} at ${virtualEmail}`
    }
  });
  const error = await h.service.changeOwnPassword({
    currentPassword: "CurrentSecret-1122",
    newPassword: password,
    confirmNewPassword: password
  }).then(() => null, value => value);
  assert.equal(error?.code, "PASSWORD_CHANGE_RESULT_UNKNOWN");
  assert.equal(error?.message, "PASSWORD_CHANGE_RESULT_UNKNOWN");
  assert.equal(error.message.includes(password), false);
  assert.equal(error.message.includes(virtualEmail), false);
});

test("ALL-010 T-02: missing aliasDomain is rejected at service construction", () => {
  const auth = {
    async signInWithEmailAndPassword() { return { uid: "uid-1" }; },
    async signOut() {}
  };
  assert.throws(
    () => createAuthService({ auth }),
    error => error?.code === "AUTH_ALIAS_DOMAIN_REQUIRED"
  );
});

test("ALL-010 T-02: aliasDomain validation follows the existing identity contract", () => {
  const auth = {
    async signInWithEmailAndPassword() { return { uid: "uid-1" }; },
    async signOut() {}
  };
  for (const aliasDomain of ["not a domain", "auth.example.com", "auth.example", "auth..brewmap.app", "@brewmap.app"]) {
    assert.throws(
      () => createAuthService({ auth, aliasDomain }),
      error => error?.code === "AUTH_ALIAS_DOMAIN_INVALID"
    );
  }
  assert.doesNotThrow(() => createAuthService({ auth, aliasDomain: "auth.brewmap.app" }));
});

test("ALL-010 T-03: Audit-pending result contains no password, virtual alias, or auth token", async () => {
  const password = "SecretNew-5566";
  const virtualEmail = "user123@auth.brewmap.app";
  const authToken = "eyJhbGciOiJIUzI1NiJ9.private.signature";
  const h = makeHarness({ failAudit: true });
  const result = await h.service.changeOwnPassword({
    currentPassword: "SecretCurrent-4455",
    newPassword: password,
    confirmNewPassword: password,
    virtualEmail,
    idToken: authToken,
    accessToken: authToken
  });
  assert.deepEqual(result, {
    status: "PASSWORD_CHANGED_AUDIT_PENDING",
    credentialChanged: true,
    auditRecorded: false
  });
  const serialized = JSON.stringify(result);
  for (const secret of [password, virtualEmail, authToken, "SecretCurrent-4455"]) {
    assert.equal(serialized.includes(secret), false);
  }
});
