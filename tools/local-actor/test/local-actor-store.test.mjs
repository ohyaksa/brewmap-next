import test from "node:test";
import assert from "node:assert/strict";

import {
  createLocalActorStore,
  LOCAL_ACTOR_STORAGE_KEY,
  LOCAL_ACTOR_STORE_VERSION
} from "../src/local-actor-store.mjs";

class MemoryStorage {
  #data = new Map();

  getItem(key) {
    return this.#data.has(key) ? this.#data.get(key) : null;
  }

  setItem(key, value) {
    this.#data.set(key, String(value));
  }

  put(key, value) {
    this.#data.set(key, value);
  }
}

const fixedNow = () => new Date("2026-11-29T10:00:00.000Z");

test("creates a namespaced Local Actor without touching legacy BrewMap keys", () => {
  const storage = new MemoryStorage();
  storage.put("ohBaristaCumulativeRecipesDB_v3", "legacy-recipes");
  storage.put("brewmap_tasting_logs_v1652", "legacy-notes");
  storage.put("brewmap_master_session_v1651", "legacy-session");

  const store = createLocalActorStore({
    storage,
    issueLocalActorId: () => "local_test-actor-001",
    now: fixedNow
  });

  const actor = store.getOrCreate({ displayName: "Home Profile" });

  assert.deepEqual(actor, {
    local_actor_id: "local_test-actor-001",
    display_name: "Home Profile",
    created_at: "2026-11-29T10:00:00.000Z"
  });
  assert.equal(store.getCurrent().local_actor_id, "local_test-actor-001");
  assert.equal(JSON.parse(storage.getItem(LOCAL_ACTOR_STORAGE_KEY)).schema_version, LOCAL_ACTOR_STORE_VERSION);
  assert.equal(storage.getItem("ohBaristaCumulativeRecipesDB_v3"), "legacy-recipes");
  assert.equal(storage.getItem("brewmap_tasting_logs_v1652"), "legacy-notes");
  assert.equal(storage.getItem("brewmap_master_session_v1651"), "legacy-session");
});

test("reuses the exact Local Actor ID after store reconstruction and ignores later display names", () => {
  const storage = new MemoryStorage();
  const first = createLocalActorStore({
    storage,
    issueLocalActorId: () => "local_stable-001",
    now: fixedNow
  });
  const initial = first.getOrCreate({ displayName: "Initial Profile" });

  const second = createLocalActorStore({
    storage,
    issueLocalActorId: () => "local_should-not-be-issued",
    now: () => new Date("2027-01-01T00:00:00.000Z")
  });
  const reopened = second.getOrCreate({ displayName: "Changed Name" });

  assert.equal(reopened.local_actor_id, initial.local_actor_id);
  assert.deepEqual(reopened, initial);
});

test("fails closed on corrupt JSON and does not overwrite the stored bytes", () => {
  const storage = new MemoryStorage();
  storage.put(LOCAL_ACTOR_STORAGE_KEY, "{not-json");
  const store = createLocalActorStore({ storage, issueLocalActorId: () => "local_new-001", now: fixedNow });

  assert.throws(
    () => store.getOrCreate({ displayName: "Profile" }),
    error => error.code === "LOCAL_ACTOR_STORE_CORRUPT"
  );
  assert.equal(storage.getItem(LOCAL_ACTOR_STORAGE_KEY), "{not-json");
});

test("rejects unsupported versions and unexpected fields without rewriting", () => {
  const storage = new MemoryStorage();
  const raw = JSON.stringify({
    schema_version: 2,
    actor: {
      local_actor_id: "local_old-001",
      display_name: "Old",
      created_at: "2026-11-29T10:00:00.000Z"
    }
  });
  storage.put(LOCAL_ACTOR_STORAGE_KEY, raw);
  const store = createLocalActorStore({ storage });

  assert.throws(
    () => store.getCurrent(),
    error => error.code === "LOCAL_ACTOR_STORE_VERSION_OR_SHAPE_INVALID"
  );
  assert.equal(storage.getItem(LOCAL_ACTOR_STORAGE_KEY), raw);
});

test("rejects an issued ID that does not satisfy the persisted Local Actor ID contract", () => {
  const storage = new MemoryStorage();
  const store = createLocalActorStore({
    storage,
    issueLocalActorId: () => "actor_cloud-001",
    now: fixedNow
  });

  assert.throws(
    () => store.getOrCreate({ displayName: "Profile" }),
    error => error.code === "LOCAL_ACTOR_ID_INVALID"
  );
  assert.equal(storage.getItem(LOCAL_ACTOR_STORAGE_KEY), null);
});

test("storage write failure is returned as a safe error and is not reported as success", () => {
  const storage = {
    getItem: () => null,
    setItem: () => {
      const error = new Error("quota");
      error.name = "QuotaExceededError";
      throw error;
    }
  };
  const store = createLocalActorStore({
    storage,
    issueLocalActorId: () => "local_test-001",
    now: fixedNow
  });

  assert.throws(
    () => store.getOrCreate({ displayName: "Profile" }),
    error => error.code === "LOCAL_ACTOR_STORE_WRITE_FAILED"
  );
});

test("exports and restores a snapshot only into an empty store, with conflict protection", () => {
  const sourceStorage = new MemoryStorage();
  const source = createLocalActorStore({
    storage: sourceStorage,
    issueLocalActorId: () => "local_backup-001",
    now: fixedNow
  });
  source.getOrCreate({ displayName: "Backup Profile" });
  const snapshot = source.exportSnapshot();

  const targetStorage = new MemoryStorage();
  const target = createLocalActorStore({ storage: targetStorage });
  assert.equal(target.restoreSnapshot(snapshot), true);
  assert.deepEqual(target.getCurrent(), source.getCurrent());

  assert.throws(
    () => target.restoreSnapshot({
      schema_version: 1,
      actor: {
        local_actor_id: "local_different-001",
        display_name: "Different",
        created_at: "2026-11-29T10:00:00.000Z"
      }
    }),
    error => error.code === "LOCAL_ACTOR_RESTORE_CONFLICT"
  );
  assert.equal(target.getCurrent().local_actor_id, "local_backup-001");
});
