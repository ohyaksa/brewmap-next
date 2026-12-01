const ALLOWED_DRAFT_FIELDS = new Set([
  "brew_type", "device_id", "plan_snapshot", "recipe_version_id",
  "blend_profile_version_id", "bean_id", "coffee_lot_id",
  "purchase_record_id", "grinder_id"
]);
const OPTIONAL_REFERENCE_FIELDS = [
  "recipe_version_id", "blend_profile_version_id", "bean_id",
  "coffee_lot_id", "purchase_record_id", "grinder_id"
];

function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function requiredText(value) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim()) {
    throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
  }
  return value;
}

function cloneJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
    return value;
  }
  if (Array.isArray(value)) return value.map(cloneJson);
  if (value && typeof value === "object" &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    const copy = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
      Object.defineProperty(copy, key, {
        value: cloneJson(item), enumerable: true, configurable: true, writable: true
      });
    }
    return copy;
  }
  throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
}

/**
 * Maps only the user-confirmed, already-formed plan_snapshot payload.
 * It deliberately does not translate RecipeInput fields into parameters,
 * synthesize pour stages, or accept client-owned lifecycle/identity fields.
 */
export function createBrewSessionDraftMapper({ now = () => Date.now() } = {}) {
  if (typeof now !== "function") throw new TypeError("BREW_SESSION_SERVER_CLOCK_REQUIRED");
  return function mapBrewSessionDraft({ sessionId, ownerActorId, sessionDraft } = {}) {
    requiredText(sessionId);
    requiredText(ownerActorId);
    if (!sessionDraft || typeof sessionDraft !== "object" || Array.isArray(sessionDraft) ||
        (Object.getPrototypeOf(sessionDraft) !== Object.prototype &&
         Object.getPrototypeOf(sessionDraft) !== null)) {
      throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
    }
    if (Object.keys(sessionDraft).some((key) => !ALLOWED_DRAFT_FIELDS.has(key))) {
      throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
    }
    if (sessionDraft.brew_type !== "single" && sessionDraft.brew_type !== "blend") {
      throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
    }
    const deviceId = requiredText(sessionDraft.device_id);
    const planSnapshot = sessionDraft.plan_snapshot;
    if (!planSnapshot || typeof planSnapshot !== "object" || Array.isArray(planSnapshot) ||
        (Object.getPrototypeOf(planSnapshot) !== Object.prototype &&
         Object.getPrototypeOf(planSnapshot) !== null) ||
        !planSnapshot.parameters || typeof planSnapshot.parameters !== "object" ||
        Array.isArray(planSnapshot.parameters) || !Array.isArray(planSnapshot.pour_events)) {
      throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
    }

    const serverDate = new Date(now());
    if (!Number.isFinite(serverDate.getTime())) throw fail("HOST_SESSION_SERVER_TIME_INVALID");
    const record = {
      brew_session_id: sessionId,
      owner_actor_id: ownerActorId,
      brew_type: sessionDraft.brew_type,
      device_id: deviceId,
      plan_snapshot: cloneJson(planSnapshot),
      execution_events: [],
      session_status: "committed",
      created_at: serverDate.toISOString()
    };
    for (const field of OPTIONAL_REFERENCE_FIELDS) {
      if (!Object.hasOwn(sessionDraft, field)) continue;
      const value = sessionDraft[field];
      if (value !== null && (typeof value !== "string" || value !== value.trim() || !value)) {
        throw fail("HOST_CREATE_SESSION_DRAFT_INVALID");
      }
      record[field] = value;
    }
    return record;
  };
}
