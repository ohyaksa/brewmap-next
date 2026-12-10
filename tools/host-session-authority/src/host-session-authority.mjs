import { createHash } from "node:crypto";

const AUTHORITY = "HostSessionAuthority";
const ACTIVE = "ACTIVE";

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredText(value, label) {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw fail("HOST_SESSION_INPUT_INVALID", label + " must be a non-empty unpadded string");
  }
  return value;
}

function verifiedActor(value) {
  if (!value || typeof value !== "object" ||
      typeof value.ownerScopeId !== "string" || !value.ownerScopeId ||
      typeof value.ownerActorId !== "string" || !value.ownerActorId ||
      value.lifecycleStatus !== ACTIVE || value.oneToOneVerified !== true) {
    throw fail("HOST_OWNER_ACTOR_UNVERIFIED");
  }
  return Object.freeze({
    ownerScopeId: requiredText(value.ownerScopeId, "ownerScopeId"),
    ownerActorId: requiredText(value.ownerActorId, "ownerActorId")
  });
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function cloneStrictJsonValue(value, label, path = "$", seen = new Set()) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw fail("HOST_SESSION_INPUT_INVALID", label + " contains a non-finite number at " + path);
    return value;
  }
  if (typeof value !== "object") {
    throw fail("HOST_SESSION_INPUT_INVALID", label + " contains a non-JSON value at " + path);
  }
  if (seen.has(value)) {
    throw fail("HOST_SESSION_INPUT_INVALID", label + " contains a circular reference at " + path);
  }
  seen.add(value);

  let copy;
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) {
      throw fail("HOST_SESSION_INPUT_INVALID", label + " contains a non-standard array at " + path);
    }
    const ownKeys = Reflect.ownKeys(value);
    for (const key of ownKeys) {
      if (key === "length") continue;
      if (typeof key !== "string" || !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length) {
        throw fail("HOST_SESSION_INPUT_INVALID", label + " contains an array property outside JSON indices at " + path);
      }
    }
    copy = [];
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.hasOwn(value, index)) {
        throw fail("HOST_SESSION_INPUT_INVALID", label + " contains a sparse array at " + path);
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw fail("HOST_SESSION_INPUT_INVALID", label + " contains an array accessor or hidden value at " + path);
      }
      copy.push(cloneStrictJsonValue(descriptor.value, label, path + "[" + index + "]", seen));
    }
  } else {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw fail("HOST_SESSION_INPUT_INVALID", label + " contains a non-plain object at " + path);
    }
    copy = {};
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") {
        throw fail("HOST_SESSION_INPUT_INVALID", label + " contains a symbol key at " + path);
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw fail("HOST_SESSION_INPUT_INVALID", label + " contains an accessor or hidden property at " + path + "." + key);
      }
      Object.defineProperty(copy, key, {
        value: cloneStrictJsonValue(descriptor.value, label, path + "." + key, seen),
        enumerable: true,
        configurable: true,
        writable: true
      });
    }
  }

  seen.delete(value);
  return copy;
}

function plainRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw fail("HOST_SESSION_INPUT_INVALID", label + " must be a plain object");
  }
  return deepFreeze(cloneStrictJsonValue(value, label));
}

export function cancelFingerprint({ sessionId, operationId, reason }) {
  const canonical = JSON.stringify([
    "BrewMap.HostSessionCancelRequest",
    1,
    sessionId,
    operationId,
    reason
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function verifiedCancelResult(value, { sessionId, operationId, reason }) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      value.sessionId !== sessionId ||
      value.operationId !== operationId ||
      value.status !== "CANCELLED" ||
      value.reason !== reason ||
      !Number.isSafeInteger(value.committedAtMs) ||
      value.committedAtMs < 0) {
    throw fail("HOST_CANCEL_RESULT_UNVERIFIED");
  }
  return Object.freeze({ ...value });
}

/**
 * HostSessionAuthority is the single logical writer for BrewSession creation
 * and Host Cancel. The injected persistence adapter owns physical mapping and
 * must run every callback below inside one real Firestore REST transaction.
 *
 * Required persistence capabilities:
 * - runCreateBrewSessionTransaction(work)
 * - runHostCancelTransaction(work)
 *
 * Create transaction context:
 * - resolveOwnerActor()
 * - createBrewSession({ sessionId, operationId, ownerActorId, sessionDraft })
 * - stageOpenGate({ sessionId, sessionDocumentId, ownerScopeId })
 *
 * Cancel transaction context:
 * - assertSessionOwner({ sessionId })
 * - stageHostCancel({ sessionId, sessionDocumentId, ownerScopeId,
 *     operationId, requestFingerprint, committedAtMs, result })
 * - persistHostCancelResult({ sessionId, sessionDocumentId, operationId,
 *     result })
 *
 * The adapter must bind all methods to the same caller-owned transaction.
 */
export function createHostSessionAuthority({
  persistence,
  timerAuthority,
  readServerUtcMs
} = {}) {
  if (typeof persistence?.runCreateBrewSessionTransaction !== "function" ||
      typeof persistence?.runHostCancelTransaction !== "function") {
    throw new TypeError("HostSessionPersistenceAdapter transaction methods are required");
  }
  if (typeof readServerUtcMs !== "function") {
    throw new TypeError("Trusted ID and server UTC providers are required");
  }
  if (typeof timerAuthority?.commitTransition !== "function") {
    throw new TypeError("Timer Authority service is required");
  }

  async function createBrewSession(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw fail("HOST_SESSION_INPUT_INVALID", "createBrewSession input must be an object");
    }
    // Owner identity is exclusively supplied by the trusted persistence adapter.
    // Reject even a caller-provided Local Actor ID instead of silently accepting it.
    for (const key of [
      "owner_actor_id", "ownerActorId", "owner_user_id", "ownerUserId",
      "owner_scope_id", "ownerScopeId", "actor_id", "actorId", "auth_uid", "authUid"
    ]) {
      if (Object.hasOwn(input, key)) {
        throw fail("HOST_SESSION_OWNER_INJECTION_REJECTED", "Owner identity is resolved only by the trusted persistence adapter");
      }
    }
    const { sessionId, operationId, sessionDraft } = input;
    requiredText(sessionId, "sessionId");
    requiredText(operationId, "operationId");
    const safeDraft = plainRecord(sessionDraft, "sessionDraft");
    for (const key of [
      "owner_actor_id", "ownerActorId", "owner_user_id", "ownerUserId",
      "owner_scope_id", "ownerScopeId", "actor_id", "actorId", "auth_uid", "authUid"
    ]) {
      if (Object.hasOwn(safeDraft, key)) {
        throw fail("HOST_SESSION_OWNER_INJECTION_REJECTED", "Owner identity is resolved only by the trusted persistence adapter");
      }
    }
    return persistence.runCreateBrewSessionTransaction(async (tx) => {
      if ((typeof tx?.resolveOwnerActor !== "function"&&typeof tx?.resolveAccountOwner!=="function") ||
          typeof tx?.createBrewSession !== "function" ||
          typeof tx?.stageOpenGate !== "function") {
        throw fail("HOST_SESSION_PERSISTENCE_PORT_INCOMPLETE");
      }
      const accountMode=typeof tx.resolveAccountOwner==="function";
      const account=accountMode?await tx.resolveAccountOwner({sessionId}):null;
      if(accountMode&&(!account||!(typeof account.ownerUserId==="string"&&/^usr[12]_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(account.ownerUserId))||account.lifecycleStatus!==ACTIVE||account.identityMappingVerified!==true||!(account.ownerScopeId===account.ownerUserId||account.legacyRecordReferenceVerified===true&&account.ownerScopeId===account.legacyRecordOwnerId)))throw fail("HOST_ACCOUNT_OWNER_UNVERIFIED");
      const actor=accountMode?{ownerScopeId:account.ownerScopeId,ownerUserId:account.ownerUserId}:verifiedActor(await tx.resolveOwnerActor());
      const ownerFields=accountMode?{ownerUserId:actor.ownerUserId}:{ownerActorId:actor.ownerActorId};
      const created = await tx.createBrewSession({
        sessionId,
        operationId,
        ...ownerFields,
        sessionDraft: safeDraft
      });
      if (!created || created.sessionId !== sessionId ||
          typeof created.replay !== "boolean") {
        throw fail("HOST_SESSION_CREATE_RESULT_UNVERIFIED");
      }
      const sessionDocumentId = requiredText(created.sessionDocumentId, "sessionDocumentId");

      // On an exact operation retry, the adapter must return the existing
      // parent and its verified Gate; do not attempt a second create-only Gate.
      if (created.replay === true) {
        const gate = created.existingGate;
        if (!gate || !["OPEN", "START_COMMITTED", "CANCEL_COMMITTED"].includes(gate.status) ||
            gate.sessionId !== sessionId || gate.ownerScopeId !== actor.ownerScopeId ||
            (gate.status === "START_COMMITTED" && gate.winnerKind !== undefined && gate.winnerKind !== "TIMER_START") ||
            (gate.status === "CANCEL_COMMITTED" && gate.winnerKind !== undefined && gate.winnerKind !== "HOST_CANCEL")) {
          throw fail("HOST_SESSION_REPLAY_UNVERIFIED");
        }
        return Object.freeze({
          authority: AUTHORITY, replay: true, sessionId,
          sessionDocumentId,
          ...ownerFields, gateStatus: gate.status
        });
      }

      // This is deliberately the same tx context as the parent create above.
      const gate = await tx.stageOpenGate({
        sessionId,
        sessionDocumentId,
        ownerScopeId: actor.ownerScopeId
      });
      if (!gate || gate.status !== "OPEN" || gate.sessionId !== sessionId ||
          gate.ownerScopeId !== actor.ownerScopeId) {
        throw fail("HOST_SESSION_GATE_INITIALIZATION_UNVERIFIED");
      }
      return Object.freeze({
        authority: AUTHORITY,
        sessionId,
        sessionDocumentId,
        ...ownerFields,
        gateStatus: "OPEN"
      });
    });
  }

  async function cancelSession({ sessionId, operationId, reason = "USER_CANCELLED" } = {}) {
    requiredText(sessionId, "sessionId");
    requiredText(operationId, "operationId");
    requiredText(reason, "reason");

    return persistence.runHostCancelTransaction(async (tx) => {
      if (typeof tx?.assertSessionOwner !== "function" ||
          typeof tx?.stageHostCancel !== "function" ||
          typeof tx?.persistHostCancelResult !== "function") {
        throw fail("HOST_SESSION_PERSISTENCE_PORT_INCOMPLETE");
      }
      const scope = await tx.assertSessionOwner({ sessionId });
      if (!scope || scope.authorized !== true) throw fail("SESSION_ACCESS_DENIED");
      const ownerScopeId = requiredText(scope.ownerScopeId, "ownerScopeId");
      const sessionDocumentId = requiredText(scope.sessionDocumentId, "sessionDocumentId");
      const serverNowUtcMs = await readServerUtcMs(tx);
      if (!Number.isSafeInteger(serverNowUtcMs) || serverNowUtcMs < 0) {
        throw fail("HOST_SERVER_TIME_UNVERIFIED");
      }
      const requestFingerprint = cancelFingerprint({ sessionId, operationId, reason });
      const result = Object.freeze({
        sessionId,
        operationId,
        status: "CANCELLED",
        reason,
        committedAtMs: serverNowUtcMs
      });

      // The adapter delegates to 03's pure Gate evaluator and stages the
      // shared Gate write in this same transaction.
      const decision = await tx.stageHostCancel({
        sessionId,
        sessionDocumentId,
        ownerScopeId,
        operationId,
        requestFingerprint,
        committedAtMs: serverNowUtcMs,
        result
      });
      if (!decision || decision.allowed !== true || typeof decision.replay !== "boolean") {
        throw fail("HOST_CANCEL_NOT_AUTHORIZED");
      }
      if (decision.replay === true) {
        const replayResult = verifiedCancelResult(decision.result, { sessionId, operationId, reason });
        return Object.freeze({
          authority: AUTHORITY,
          replay: true,
          sessionId,
          result: replayResult
        });
      }
      const nextGate = decision.nextGate;
      if (!nextGate ||
          nextGate.status !== "CANCEL_COMMITTED" ||
          nextGate.ownerScopeId !== ownerScopeId ||
          nextGate.sessionId !== sessionId ||
          nextGate.winnerKind !== "HOST_CANCEL" ||
          nextGate.winningOperationId !== operationId ||
          nextGate.requestFingerprint !== requestFingerprint ||
          nextGate.committedAtMs !== serverNowUtcMs) {
        throw fail("HOST_CANCEL_GATE_TRANSITION_UNVERIFIED");
      }
      const committedResult = verifiedCancelResult(nextGate.result, { sessionId, operationId, reason });
      if (committedResult.committedAtMs !== serverNowUtcMs) {
        throw fail("HOST_CANCEL_GATE_TRANSITION_UNVERIFIED");
      }

      await tx.persistHostCancelResult({
        sessionId,
        sessionDocumentId,
        operationId,
        result
      });
      return Object.freeze({
        authority: AUTHORITY,
        replay: false,
        sessionId,
        result
      });
    });
  }

  async function authorizeTimerStart({ sessionId, operationId, expectedSequence } = {}) {
    requiredText(sessionId, "sessionId");
    requiredText(operationId, "operationId");
    if (!Number.isSafeInteger(expectedSequence) || expectedSequence < 0) {
      throw fail("HOST_TIMER_SEQUENCE_INVALID");
    }
    const result = await timerAuthority.commitTransition({
      sessionId,
      command: "START",
      operationId,
      expectedSequence
    });
    if (!result || result.sessionId !== sessionId ||
        result.command !== "START" || result.operationId !== operationId) {
      throw fail("HOST_TIMER_START_RESULT_UNVERIFIED");
    }
    return result;
  }

  return Object.freeze({
    createBrewSession,
    cancelSession,
    authorizeTimerStart
  });
}
