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

function plainRecord(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw fail("HOST_SESSION_INPUT_INVALID", label + " must be a plain object");
  }
  const copy = JSON.parse(JSON.stringify(value));
  return Object.freeze(copy);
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
 * - createBrewSession({ sessionId, ownerActorId, sessionDraft })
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
    for (const key of ["owner_actor_id", "ownerActorId", "owner_user_id", "ownerUserId", "authUid"]) {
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
          typeof created.sessionDocumentId !== "string" || !created.sessionDocumentId) {
        throw fail("HOST_SESSION_CREATE_RESULT_UNVERIFIED");
      }

      // On an exact operation retry, the adapter must return the existing
      // parent and its verified Gate; do not attempt a second create-only Gate.
      if (created.replay === true) {
        const gate = created.existingGate;
        if (!gate || !["OPEN", "START_COMMITTED", "CANCEL_COMMITTED"].includes(gate.status) ||
            gate.sessionId !== sessionId || gate.ownerScopeId !== actor.ownerScopeId) {
          throw fail("HOST_SESSION_REPLAY_UNVERIFIED");
        }
        return Object.freeze({
          authority: AUTHORITY, replay: true, sessionId,
          sessionDocumentId: created.sessionDocumentId,
          ownerActorId: actor.ownerActorId, gateStatus: gate.status
        });
      }

      // This is deliberately the same tx context as the parent create above.
      const gate = await tx.stageOpenGate({
        sessionId,
        sessionDocumentId: created.sessionDocumentId,
        ownerScopeId: actor.ownerScopeId
      });
      if (!gate || gate.status !== "OPEN" || gate.sessionId !== sessionId ||
          gate.ownerScopeId !== actor.ownerScopeId) {
        throw fail("HOST_SESSION_GATE_INITIALIZATION_UNVERIFIED");
      }
      return Object.freeze({
        authority: AUTHORITY,
        sessionId,
        sessionDocumentId: created.sessionDocumentId,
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
      if (!decision || decision.allowed !== true) {
        throw fail("HOST_CANCEL_NOT_AUTHORIZED");
      }
      if (decision.replay === true) {
        return Object.freeze({
          authority: AUTHORITY,
          replay: true,
          sessionId,
          result: decision.result
        });
      }
      if (!decision.nextGate || decision.nextGate.status !== "CANCEL_COMMITTED") {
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
    return timerAuthority.commitTransition({
      sessionId,
      command: "START",
      operationId,
      expectedSequence
    });
  }

  return Object.freeze({
    createBrewSession,
    cancelSession,
    authorizeTimerStart
  });
}
