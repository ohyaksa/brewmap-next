import { createHash } from "node:crypto";
import {
  applyConfirmedTimerEvent,
  createTimerLifecycleState,
} from "../../../public/brewmotion/timer-core.mjs";
import { evaluateHostSessionGate } from "./host-session-gate.mjs";

const COMMANDS = new Set(["START", "PAUSE", "RESUME", "STOP"]);
const AUTHORITY = "SERVER_CONFIRMED";
const DOMAIN = "BrewMap.TimerAuthorityRequest";

function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function requiredString(value, label) {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value) {
    throw fail("TIMER_REQUEST_INVALID", label + " must be a non-empty, unpadded string");
  }
  return value;
}

function requiredUtc(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw fail("TIMER_SERVER_TIME_INVALID", "Trusted server UTC must be a non-negative safe integer");
  }
  return value;
}

function freezeDeep(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freezeDeep(child);
  return Object.freeze(value);
}

function cloneEvent(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Lifecycle event must be an object");
  }
  return { ...value };
}

export function canonicalTimerAuthorityRequest(request) {
  const sessionId = requiredString(request && request.sessionId, "sessionId");
  const command = requiredString(request && request.command, "command");
  if (!COMMANDS.has(command)) throw fail("TIMER_REQUEST_INVALID", "Unsupported Timer command");
  if (!Number.isSafeInteger(request.expectedSequence) || request.expectedSequence < 0) {
    throw fail("TIMER_REQUEST_INVALID", "expectedSequence must be a non-negative safe integer");
  }
  return JSON.stringify([DOMAIN, 1, sessionId, command, request.expectedSequence]);
}

export function fingerprintTimerAuthorityRequest(canonicalRequest) {
  if (typeof canonicalRequest !== "string") throw fail("TIMER_REQUEST_INVALID");
  return createHash("sha256").update(canonicalRequest, "utf8").digest("hex");
}

function replaySnapshot(snapshot, sessionId) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) ||
      snapshot.sessionId !== sessionId || !Array.isArray(snapshot.events)) {
    throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Lifecycle snapshot or Session is invalid");
  }
  const watermark = snapshot.authoritativeLastSequence;
  const serverNowUtcMs = requiredUtc(snapshot.serverNowUtcMs);
  if (!Number.isSafeInteger(watermark) || watermark < 0) {
    throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Authoritative sequence watermark is invalid");
  }

  let state = createTimerLifecycleState(sessionId, AUTHORITY);
  const ids = new Set();
  const events = [];
  try {
    for (const raw of snapshot.events) {
      const event = cloneEvent(raw);
      if (typeof event.eventId !== "string" || ids.has(event.eventId)) {
        throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Duplicate or invalid lifecycle event identity");
      }
      ids.add(event.eventId);
      state = applyConfirmedTimerEvent(state, event).state;
      events.push(event);
    }
  } catch (error) {
    if (error && error.code === "TIMER_AUTHORITY_READ_UNVERIFIED") throw error;
    throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Lifecycle history failed replay: " + error.message);
  }

  if (state.lastSequence !== watermark ||
      (state.lastConfirmedServerUtcMs !== null && serverNowUtcMs < state.lastConfirmedServerUtcMs)) {
    throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "History, watermark, or server time is inconsistent");
  }

  const head = snapshot.head ?? null;
  if (head === null) {
    if (watermark !== 0) throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Lifecycle Head is missing");
  } else if (
    head.sessionId !== sessionId ||
    head.status !== state.status ||
    head.lastSequence !== state.lastSequence ||
    head.elapsedBeforeCurrentRunMs !== state.elapsedBeforeCurrentRunMs ||
    head.runningSinceServerUtcMs !== state.runningSinceServerUtcMs ||
    head.lastConfirmedServerUtcMs !== state.lastConfirmedServerUtcMs
  ) {
    throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Lifecycle Head does not match replayed history");
  }

  return { state, events, serverNowUtcMs, watermark };
}

// Verify the same replay contract for the terminal-result writer.
export function verifyStoppedTimerSnapshot(snapshot,sessionId){
 const verified=replaySnapshot(snapshot,sessionId);
 if(verified.state.status!=="STOPPED"||verified.events.at(-1)?.type!=="STOP"||verified.watermark<2)throw fail("RESULT_TIMER_NOT_STOPPED");
 return Object.freeze({sequence:verified.watermark,elapsedMs:verified.state.elapsedBeforeCurrentRunMs,stoppedAtMs:verified.events.at(-1).serverConfirmedAtMs});
}
function makeHead(state) {
  return freezeDeep({
    sessionId: state.sessionId,
    status: state.status,
    lastSequence: state.lastSequence,
    elapsedBeforeCurrentRunMs: state.elapsedBeforeCurrentRunMs,
    runningSinceServerUtcMs: state.runningSinceServerUtcMs,
    lastConfirmedServerUtcMs: state.lastConfirmedServerUtcMs,
  });
}

function checkStoredOperation(operation, request, canonical, fingerprint) {
  if (operation.canonicalRequest !== canonical || operation.requestFingerprint !== fingerprint) {
    throw fail("OPERATION_ID_CONFLICT", "operationId is bound to a different canonical request");
  }
  const result = operation.result;
  if (!result ||
      result.sessionId !== request.sessionId ||
      result.command !== request.command ||
      result.operationId !== request.operationId ||
      result.expectedSequence !== request.expectedSequence ||
      result.sequence !== request.expectedSequence + 1 ||
      result.verification !== AUTHORITY ||
      result.event?.operationId !== request.operationId ||
      result.event?.authority !== AUTHORITY ||
      result.event?.sequence !== result.sequence) {
    throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "Stored operation result is malformed");
  }
  return freezeDeep({ ...result, event: { ...result.event } });
}

/**
 * Schema-neutral server authority orchestration.
 *
 * The persistence adapter must provide a real atomic transaction. Its
 * claimExistingHostStartGate method must stage a claim against the existing
 * shared Host/Session gate; this module never creates a Timer-only gate.
 */
export function createTimerAuthorityService({
  getAuthenticatedOwnerId,
  persistence,
  readServerUtcMs,
  createEventId,
}) {
  if (typeof getAuthenticatedOwnerId !== "function") throw new TypeError("Trusted owner resolver required");
  if (typeof persistence?.readConsistentLifecycle !== "function" ||
      typeof persistence?.runLifecycleTransaction !== "function") {
    throw new TypeError("Lifecycle persistence port required");
  }
  if (typeof readServerUtcMs !== "function") throw new TypeError("Trusted server UTC provider required");
  if (typeof createEventId !== "function") throw new TypeError("Server event identity provider required");

  async function ownerId() {
    return requiredString(await getAuthenticatedOwnerId(), "authenticatedOwnerId");
  }

  async function readLifecycle({ sessionId } = {}) {
    requiredString(sessionId, "sessionId");
    const scope = { ownerId: await ownerId(), sessionId };
    const snapshot = replaySnapshot(await persistence.readConsistentLifecycle(scope), sessionId);
    return freezeDeep({
      sessionId,
      verification: AUTHORITY,
      serverNowUtcMs: snapshot.serverNowUtcMs,
      authoritativeLastSequence: snapshot.watermark,
      events: snapshot.events.map((event) => ({ ...event })),
    });
  }

  async function commitTransition(input = {}) {
    const sessionId = requiredString(input.sessionId, "sessionId");
    const command = requiredString(input.command, "command");
    const operationId = requiredString(input.operationId, "operationId");
    if (!COMMANDS.has(command) ||
        !Number.isSafeInteger(input.expectedSequence) ||
        input.expectedSequence < 0) {
      throw fail("TIMER_REQUEST_INVALID", "Timer command or expectedSequence is invalid");
    }

    const request = {
      sessionId,
      command,
      operationId,
      expectedSequence: input.expectedSequence,
    };
    const canonicalRequest = canonicalTimerAuthorityRequest(request);
    const requestFingerprint = fingerprintTimerAuthorityRequest(canonicalRequest);
    const trustedOwnerId = await ownerId();

    return persistence.runLifecycleTransaction(
      { ownerId: trustedOwnerId, sessionId },
      async (tx) => {
        if (typeof tx?.assertSessionOwner !== "function" ||
            typeof tx?.readOperation !== "function" ||
            typeof tx?.readConsistentLifecycle !== "function" ||
            typeof tx?.readHostSessionGate !== "function" ||
            typeof tx?.commitLifecycleTransition !== "function") {
          throw fail("TIMER_AUTHORITY_PORT_INCOMPLETE");
        }
        const sessionAccess = await tx.assertSessionOwner({ ownerId: trustedOwnerId, sessionId });
        if (!sessionAccess || sessionAccess.authorized !== true) {
          throw fail("SESSION_ACCESS_DENIED", "Authenticated owner does not own this BrewSession");
        }
        // 02 resolves the approved UID → owner_user_id → Actor → BrewSession
        // chain. Gate scope is the resulting canonical Session owner scope,
        // never a raw caller-supplied owner ID or an assumed Auth UID.
        const ownerScopeId = requiredString(sessionAccess.ownerScopeId, "ownerScopeId");

        // Resolve an existing durable operation before comparing sequence.
        const existing = await tx.readOperation({ ownerId: trustedOwnerId, sessionId, operationId });
        if (existing) return checkStoredOperation(existing, request, canonicalRequest, requestFingerprint);

        const snapshot = replaySnapshot(await tx.readConsistentLifecycle(), sessionId);
        if (request.expectedSequence !== snapshot.state.lastSequence) {
          throw fail("EXPECTED_SEQUENCE_CONFLICT", "expectedSequence is stale");
        }

        let serverNowUtcMs;
        try {
          serverNowUtcMs = requiredUtc(await readServerUtcMs(tx));
        } catch (error) {
          if (error?.code) throw error;
          throw fail("TIMER_SERVER_TIME_UNAVAILABLE", "Trusted server UTC is unavailable");
        }
        if (snapshot.state.lastConfirmedServerUtcMs !== null &&
            serverNowUtcMs < snapshot.state.lastConfirmedServerUtcMs) {
          throw fail("SERVER_TIME_REGRESSION", "Trusted server UTC regressed; no writes are permitted");
        }

        const eventId = requiredString(
          await createEventId({ ownerId: trustedOwnerId, sessionId, operationId }),
          "serverEventId",
        );
        if (snapshot.events.some((event) => event.eventId === eventId)) {
          throw fail("TIMER_TRANSITION_REJECTED", "Server generated a duplicate event identity");
        }

        const event = freezeDeep({
          sessionId,
          eventId,
          sequence: request.expectedSequence + 1,
          type: command,
          serverConfirmedAtMs: serverNowUtcMs,
          authority: AUTHORITY,
          operationId,
        });

        let nextState;
        try {
          nextState = applyConfirmedTimerEvent(snapshot.state, event).state;
        } catch (error) {
          throw fail("TIMER_TRANSITION_REJECTED", "Lifecycle transition rejected: " + error.message);
        }

        const gate = await tx.readHostSessionGate();
        const result = freezeDeep({
          sessionId,
          command,
          operationId,
          expectedSequence: request.expectedSequence,
          sequence: event.sequence,
          verification: AUTHORITY,
          serverNowUtcMs,
          event: { ...event },
        });
        let gateTransition;
        try {
          gateTransition = evaluateHostSessionGate({
            gate,
            ownerScopeId,
            sessionId,
            action: command === "START" ? "TIMER_START" : "TIMER_TRANSITION",
            operationId,
            requestFingerprint,
            committedAtMs: serverNowUtcMs,
            result: command === "START" ? result : { command }
          });
        } catch (error) {
          throw fail(error?.code || "HOST_SESSION_GATE_REJECTED", error?.message || "HostSessionGate rejected Timer command");
        }
        if (command === "START" && gateTransition.replay) {
          // The operation lookup above found no TimerOperation. An already
          // committed matching Gate with no operation record violates the
          // required atomic-write invariant; do not synthesize a repair.
          throw fail("TIMER_AUTHORITY_READ_UNVERIFIED", "HostSessionGate winner has no matching TimerOperation record");
        }

        const operation = freezeDeep({
          ownerId: trustedOwnerId,
          ownerScopeId,
          sessionId,
          operationId,
          canonicalRequest,
          requestFingerprint,
          result,
        });

        // Adapter contract: the Gate was read in this transaction. The single
        // commit must apply gateTransition.nextGate (when non-null), Event,
        // Head/watermark and Operation result atomically. For PAUSE/RESUME/STOP,
        // gateTransition.nextGate is null and the existing winner is unchanged.
        await tx.commitLifecycleTransition({
          event,
          head: makeHead(nextState),
          operation,
          gateTransition,
        });
        return result;
      },
    );
  }

  return Object.freeze({ readLifecycle, commitTransition });
}
