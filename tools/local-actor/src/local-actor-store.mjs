export const LOCAL_ACTOR_STORAGE_KEY = "brewmap_local_actors_v1";
export const LOCAL_ACTOR_STORE_VERSION = 1;

const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function fail(code, cause) {
  const error = new Error(code);
  error.code = code;
  if (cause !== undefined) error.cause = cause;
  throw error;
}

function defaultIssueLocalActorId() {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (typeof randomUUID !== "function") fail("LOCAL_ACTOR_ID_ISSUER_UNAVAILABLE");
  return `local_${randomUUID.call(globalThis.crypto)}`;
}

function defaultNow() {
  return new Date();
}

function normalizeActor(actor) {
  if (!isRecord(actor)) fail("LOCAL_ACTOR_RECORD_INVALID");

  const keys = Object.keys(actor).sort();
  const expected = ["created_at", "display_name", "local_actor_id"];
  if (keys.length !== expected.length || keys.some((key, index) => key !== expected[index])) {
    fail("LOCAL_ACTOR_FIELDS_INVALID");
  }

  if (typeof actor.local_actor_id !== "string" ||
      !/^local_[A-Za-z0-9_-]+$/.test(actor.local_actor_id)) {
    fail("LOCAL_ACTOR_ID_INVALID");
  }
  if (typeof actor.display_name !== "string" || !actor.display_name.trim() ||
      actor.display_name !== actor.display_name.trim()) {
    fail("LOCAL_ACTOR_DISPLAY_NAME_INVALID");
  }
  if (typeof actor.created_at !== "string" ||
      !Number.isFinite(Date.parse(actor.created_at)) ||
      new Date(actor.created_at).toISOString() !== actor.created_at) {
    fail("LOCAL_ACTOR_CREATED_AT_INVALID");
  }

  return Object.freeze({
    local_actor_id: actor.local_actor_id,
    display_name: actor.display_name,
    created_at: actor.created_at
  });
}

function normalizeDocument(value) {
  if (!isRecord(value) || value.schema_version !== LOCAL_ACTOR_STORE_VERSION ||
      !Object.hasOwn(value, "actor")) {
    fail("LOCAL_ACTOR_STORE_VERSION_OR_SHAPE_INVALID");
  }

  const keys = Object.keys(value).sort();
  if (keys.length !== 2 || keys[0] !== "actor" || keys[1] !== "schema_version") {
    fail("LOCAL_ACTOR_STORE_FIELDS_INVALID");
  }

  return Object.freeze({
    schema_version: LOCAL_ACTOR_STORE_VERSION,
    actor: value.actor === null ? null : normalizeActor(value.actor)
  });
}

function cloneDocument(document) {
  return {
    schema_version: document.schema_version,
    actor: document.actor ? { ...document.actor } : null
  };
}

/**
 * A single-profile, local-only identity store.
 *
 * The browser's localStorage object is supplied through the storage port so
 * this module can be tested without a browser and cannot touch any legacy key.
 * Local Actor IDs always use the "local_" namespace. After a verified account-link operation, this exact ID is used as the remote actors/{actor_id} key; it is never replaced by a newly minted Cloud Actor ID. It remains distinct from Firebase Auth UIDs and owner_user_id values.
 *
 * This module deliberately does not create BrewSessions, create Cloud Actors,
 * or claim that an account-linking operation has succeeded.
 */
export function createLocalActorStore({
  storage,
  issueLocalActorId = defaultIssueLocalActorId,
  now = defaultNow
} = {}) {
  if (typeof storage?.getItem !== "function" ||
      typeof storage?.setItem !== "function") {
    throw new TypeError("LOCAL_ACTOR_STORAGE_PORT_REQUIRED");
  }
  if (typeof issueLocalActorId !== "function") {
    throw new TypeError("LOCAL_ACTOR_ID_ISSUER_REQUIRED");
  }
  if (typeof now !== "function") {
    throw new TypeError("LOCAL_ACTOR_CLOCK_REQUIRED");
  }

  function readDocument() {
    let serialized;
    try {
      serialized = storage.getItem(LOCAL_ACTOR_STORAGE_KEY);
    } catch (error) {
      fail("LOCAL_ACTOR_STORE_READ_FAILED", error);
    }

    if (serialized === null) {
      return Object.freeze({ schema_version: LOCAL_ACTOR_STORE_VERSION, actor: null });
    }
    if (typeof serialized !== "string") fail("LOCAL_ACTOR_STORE_VALUE_INVALID");

    let parsed;
    try {
      parsed = JSON.parse(serialized);
    } catch (error) {
      fail("LOCAL_ACTOR_STORE_CORRUPT", error);
    }
    return normalizeDocument(parsed);
  }

  function writeDocument(document) {
    let serialized;
    try {
      serialized = JSON.stringify(cloneDocument(document));
      storage.setItem(LOCAL_ACTOR_STORAGE_KEY, serialized);
    } catch (error) {
      if (error?.code?.startsWith?.("LOCAL_ACTOR_")) throw error;
      fail("LOCAL_ACTOR_STORE_WRITE_FAILED", error);
    }
  }

  function getCurrent() {
    return readDocument().actor;
  }

  function getOrCreate({ displayName } = {}) {
    const current = readDocument();
    if (current.actor) return current.actor;

    if (typeof displayName !== "string" || !displayName.trim()) {
      fail("LOCAL_ACTOR_DISPLAY_NAME_REQUIRED");
    }

    const localActorId = issueLocalActorId();
    if (typeof localActorId !== "string" || !/^local_[A-Za-z0-9_-]+$/.test(localActorId)) {
      fail("LOCAL_ACTOR_ID_INVALID");
    }

    let createdAt;
    try {
      const instant = now();
      createdAt = new Date(instant).toISOString();
    } catch (error) {
      fail("LOCAL_ACTOR_CLOCK_INVALID", error);
    }

    const actor = normalizeActor({
      local_actor_id: localActorId,
      display_name: displayName.trim(),
      created_at: createdAt
    });
    writeDocument({ schema_version: LOCAL_ACTOR_STORE_VERSION, actor });
    return actor;
  }

  function exportSnapshot() {
    return cloneDocument(readDocument());
  }

  function restoreSnapshot(snapshot) {
    const restored = normalizeDocument(snapshot);
    const current = readDocument();

    if (current.actor && JSON.stringify(current) !== JSON.stringify(restored)) {
      fail("LOCAL_ACTOR_RESTORE_CONFLICT");
    }

    if (!current.actor && restored.actor) {
      writeDocument(restored);
    } else if (!current.actor && restored.actor === null) {
      // Keep an empty store absent; do not create unnecessary local data.
      return false;
    }

    return true;
  }

  return Object.freeze({
    getCurrent,
    getOrCreate,
    exportSnapshot,
    restoreSnapshot
  });
}
