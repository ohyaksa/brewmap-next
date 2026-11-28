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

function plainRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw fail("HOST_SESSION_INPUT_INVALID", label + " must be a plain object");
  }
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== "string") throw new TypeError("not JSON serializable");
    return deepFreeze(JSON.parse(serialized));
  } catch {
    throw fail("HOST_SESSION_INPUT_INVALID", label + " must contain serializable JSON values");
  }
}

function cancelFingerprint({ sessionId, operationId, reason }) {
  const canonical = JSON.stringify([
    "BrewMap.HostSessionCancelRequest",
    1,
    sessionId,
    operationId,
    reason
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

function verifiedCancelResult(value, { sessionId, operationId, reason }) {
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

  async function createBrewSession({ sessionId, operationId, sessionDraft } = {}) {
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
      if (typeof tx?.resolveOwnerActor !== "function" ||
          typeof tx?.createBrewSession !== "function" ||
          typeof tx?.stageOpenGate !== "function") {
        throw fail("HOST_SESSION_PERSISTENCE_PORT_INCOMPLETE");
      }
      const actor = verifiedActor(await tx.resolveOwnerActor());
      const created = await tx.createBrewSession({
        sessionId,
        operationId,
        ownerActorId: actor.ownerActorId,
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
          ownerActorId: actor.ownerActorId, gateStatus: gate.status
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
        ownerActorId: actor.ownerActorId,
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
