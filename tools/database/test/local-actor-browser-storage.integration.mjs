import test from "node:test";
import assert from "node:assert/strict";

import {
  createLocalActorStore,
  LOCAL_ACTOR_STORAGE_KEY
} from "../../../.deps/local-actor/tools/local-actor/src/local-actor-store.mjs";

const fixedNow = () => new Date("2026-11-29T10:00:00.000Z");

test("browser localStorage SecurityError on read fails closed before ID issuance or writes", () => {
  let issueCount = 0;
  let writeCount = 0;
  const storage = {
    getItem(key) {
      assert.equal(key, LOCAL_ACTOR_STORAGE_KEY);
      throw new DOMException("Storage access is blocked", "SecurityError");
    },
    setItem() {
      writeCount += 1;
    }
  };
  const store = createLocalActorStore({
    storage,
    issueLocalActorId: () => {
      issueCount += 1;
      return "local_should_not_be_issued";
    },
    now: fixedNow
  });

  assert.throws(
    () => store.getOrCreate({ displayName: "Galaxy Browser Profile" }),
    error => error.code === "LOCAL_ACTOR_STORE_READ_FAILED" &&
      error.cause?.name === "SecurityError"
  );
  assert.equal(issueCount, 0);
  assert.equal(writeCount, 0);
});

test("browser localStorage QuotaExceededError is not reported as a successful Local Actor save", () => {
  let storedValue = null;
  let writeCount = 0;
  const storage = {
    getItem(key) {
      assert.equal(key, LOCAL_ACTOR_STORAGE_KEY);
      return storedValue;
    },
    setItem(key, value) {
      assert.equal(key, LOCAL_ACTOR_STORAGE_KEY);
      writeCount += 1;
      throw new DOMException("Storage quota is exhausted", "QuotaExceededError");
    }
  };
  const store = createLocalActorStore({
    storage,
    issueLocalActorId: () => "local_quota_failure_001",
    now: fixedNow
  });

  assert.throws(
    () => store.getOrCreate({ displayName: "Quota Test Profile" }),
    error => error.code === "LOCAL_ACTOR_STORE_WRITE_FAILED" &&
      error.cause?.name === "QuotaExceededError"
  );
  assert.equal(writeCount, 1);
  assert.equal(storedValue, null);
});
