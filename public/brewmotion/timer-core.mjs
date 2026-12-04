/**
 * BrewMap Next Timer Core — domain/runtime core.
 *
 * This module owns lifecycle interpretation and elapsed-time derivation.
 * It deliberately does not define Firestore paths, Schema fields, wire DTOs,
 * authentication, or a server timestamp implementation.
 *
 * The injected authority adapter is the only source of confirmed lifecycle
 * facts and UTC. No client clock, interval tick, or Renderer RAF is authoritative.
 *
 * Recovery policy in this version: readLifecycle must return the complete
 * lifecycle event history from sequence 1. Checkpoint + tail recovery is not
 * accepted until its integrity contract has been agreed with DB design (02).
 */
const COMMANDS = new Set(["START", "PAUSE", "RESUME", "STOP"]);
const STATUSES = new Set(["IDLE", "RUNNING", "PAUSED", "STOPPED", "UNVERIFIED"]);
const DEFINITIVE_NO_COMMIT_CODES = new Set([
  "EXPECTED_SEQUENCE_CONFLICT",
  "OPERATION_ID_CONFLICT",
  "TIMER_TRANSITION_REJECTED",
  "SESSION_ACCESS_DENIED",
  "SERVER_TIME_REGRESSION",
]);

function nonEmptyString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(`${label} must be a non-empty string`);
  }
  return value;
}

function confirmedTimestamp(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError("SERVER_CONFIRMED_UTC_INVALID");
  }
  return value;
}

function isDefinitiveNoCommitError(error) {
  // Only trusted adapter error codes that guarantee transaction abort may
  // clear an unresolved operation. Untyped failures remain ambiguous.
  return Boolean(error && DEFINITIVE_NO_COMMIT_CODES.has(error.code));
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function normalizeEvent(event) {
  if (!event || typeof event !== "object") throw new TypeError("TIMER_EVENT_INVALID");
  if (event.authority !== "SERVER_CONFIRMED") {
    throw new Error("TIMER_EVENT_NOT_SERVER_CONFIRMED");
  }
  nonEmptyString(event.sessionId, "event.sessionId");
  nonEmptyString(event.eventId, "event.eventId");
  if (!Number.isSafeInteger(event.sequence) || event.sequence < 1) {
    throw new TypeError("TIMER_EVENT_SEQUENCE_INVALID");
  }
  if (!COMMANDS.has(event.type)) throw new TypeError("TIMER_EVENT_TYPE_INVALID");
  confirmedTimestamp(event.serverConfirmedAtMs);
  if (event.operationId !== undefined) {
    nonEmptyString(event.operationId, "event.operationId");
  }
  return deepFreeze({
    sessionId: event.sessionId,
    eventId: event.eventId,
    sequence: event.sequence,
    type: event.type,
    serverConfirmedAtMs: event.serverConfirmedAtMs,
    authority: "SERVER_CONFIRMED",
    ...(event.operationId === undefined ? {} : { operationId: event.operationId }),
  });
}

function stableEvent(event) {
  return JSON.stringify([
    event.sessionId,
    event.eventId,
    event.sequence,
    event.type,
    event.serverConfirmedAtMs,
    event.authority,
    event.operationId ?? null,
  ]);
}

export function createTimerLifecycleState(sessionId, verification = "SERVER_CONFIRMED") {
  nonEmptyString(sessionId, "sessionId");
  if (verification !== "SERVER_CONFIRMED" && verification !== "UNVERIFIED") {
    throw new TypeError("TIMER_VERIFICATION_INVALID");
  }
  return deepFreeze({
    sessionId,
    status: verification === "SERVER_CONFIRMED" ? "IDLE" : "UNVERIFIED",
    verification,
    elapsedBeforeCurrentRunMs: 0,
    runningSinceServerUtcMs: null,
    lastConfirmedServerUtcMs: null,
    lastSequence: 0,
    lastEvent: null,
  });
}

function markUnverified(state) {
  return deepFreeze({
    ...state,
    status: "UNVERIFIED",
    verification: "UNVERIFIED",
  });
}

export function applyConfirmedTimerEvent(state, rawEvent) {
  if (!state || !STATUSES.has(state.status)) throw new TypeError("TIMER_STATE_INVALID");
  if (state.verification !== "SERVER_CONFIRMED" || state.status === "UNVERIFIED") {
    throw new Error("TIMER_STATE_UNVERIFIED");
  }

  const event = normalizeEvent(rawEvent);
  if (event.sessionId !== state.sessionId) throw new Error("TIMER_SESSION_MISMATCH");

  if (state.lastEvent && event.eventId === state.lastEvent.eventId) {
    if (stableEvent(state.lastEvent) === stableEvent(event)) {
      return Object.freeze({ state, duplicate: true });
    }
    throw new Error("TIMER_EVENT_ID_CONFLICT");
  }

  if (event.sequence <= state.lastSequence) {
    throw new Error("TIMER_EVENT_STALE_OR_OUT_OF_ORDER");
  }
  if (event.sequence !== state.lastSequence + 1) {
    throw new Error("TIMER_EVENT_SEQUENCE_GAP");
  }
  // Lifecycle timestamps are non-decreasing across every transition; equal
  // server timestamps are allowed when the clock has millisecond resolution.
  if (state.lastConfirmedServerUtcMs !== null &&
      event.serverConfirmedAtMs < state.lastConfirmedServerUtcMs) {
    throw new Error("TIMER_SERVER_TIME_REGRESSION");
  }

  let status = state.status;
  let elapsed = state.elapsedBeforeCurrentRunMs;
  let runningSince = state.runningSinceServerUtcMs;
  const at = event.serverConfirmedAtMs;

  if (event.type === "START") {
    if (status !== "IDLE") throw new Error("TIMER_START_NOT_ALLOWED");
    status = "RUNNING";
    runningSince = at;
  } else if (event.type === "PAUSE") {
    if (status !== "RUNNING") throw new Error("TIMER_PAUSE_NOT_ALLOWED");
    elapsed += at - runningSince;
    runningSince = null;
    status = "PAUSED";
  } else if (event.type === "RESUME") {
    if (status !== "PAUSED") throw new Error("TIMER_RESUME_NOT_ALLOWED");
    status = "RUNNING";
    runningSince = at;
  } else if (event.type === "STOP") {
    if (status !== "RUNNING" && status !== "PAUSED") {
      throw new Error("TIMER_STOP_NOT_ALLOWED");
    }
    if (status === "RUNNING") elapsed += at - runningSince;
    runningSince = null;
    status = "STOPPED";
  }

  if (!Number.isSafeInteger(elapsed) || elapsed < 0) {
    throw new Error("TIMER_ELAPSED_OVERFLOW");
  }

  const nextState = deepFreeze({
    sessionId: state.sessionId,
    status,
    verification: "SERVER_CONFIRMED",
    elapsedBeforeCurrentRunMs: elapsed,
    runningSinceServerUtcMs: runningSince,
    lastConfirmedServerUtcMs: at,
    lastSequence: event.sequence,
    lastEvent: event,
  });
  return Object.freeze({ state: nextState, duplicate: false });
}

export function calculateAuthoritativeElapsedMs(state, serverNowUtcMs) {
  if (!state || state.verification !== "SERVER_CONFIRMED" || state.status === "UNVERIFIED") {
    return Object.freeze({ status: "UNVERIFIED", elapsedMs: null });
  }
  confirmedTimestamp(serverNowUtcMs);
  if (state.lastConfirmedServerUtcMs !== null &&
      serverNowUtcMs < state.lastConfirmedServerUtcMs) {
    return Object.freeze({ status: "UNVERIFIED", elapsedMs: null });
  }

  let elapsedMs = state.elapsedBeforeCurrentRunMs;
  if (state.status === "RUNNING") {
    if (!Number.isSafeInteger(state.runningSinceServerUtcMs) ||
        serverNowUtcMs < state.runningSinceServerUtcMs) {
      return Object.freeze({ status: "UNVERIFIED", elapsedMs: null });
    }
    elapsedMs += serverNowUtcMs - state.runningSinceServerUtcMs;
  }
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0) {
    return Object.freeze({ status: "UNVERIFIED", elapsedMs: null });
  }
  return Object.freeze({ status: state.status, elapsedMs });
}

/**
 * In-memory read-only projection channel. runtimeToken is local to this
 * channel and is not Host view_revision or a persisted revision.
 */
export function createTimerRuntimeChannel(sessionId) {
  nonEmptyString(sessionId, "sessionId");
  let runtimeToken = 0;
  let closed = false;
  const listeners = new Set();
  let latest = null;

  return Object.freeze({
    subscribe(listener) {
      if (closed) throw new Error("TIMER_RUNTIME_CHANNEL_CLOSED");
      if (typeof listener !== "function") throw new TypeError("listener must be a function");
      listeners.add(listener);
      if (latest) {
        try { listener(latest); } catch { /* subscriber errors do not affect Timer state */ }
      }
      let active = true;
      return () => {
        if (!active) return false;
        active = false;
        listeners.delete(listener);
        return true;
      };
    },
    publish(projection) {
      if (closed) return false;
      if (!projection || projection.sessionId !== sessionId) {
        throw new Error("TIMER_RUNTIME_SESSION_MISMATCH");
      }
      runtimeToken += 1;
      latest = deepFreeze({ ...projection, runtimeToken });
      for (const listener of [...listeners]) {
        try { listener(latest); } catch { /* consumer failures cannot roll back authority state */ }
      }
      return true;
    },
    close() {
      if (closed) return false;
      closed = true;
      listeners.clear();
      latest = null;
      return true;
    },
    get sessionId() { return sessionId; },
    get subscriberCount() { return listeners.size; },
    get closed() { return closed; },
  });
}

/**
 * Logical authority contract — not a Firestore path, DTO, or production API.
 *
 * readLifecycle({ sessionId }) resolves to:
 *   { sessionId, verification:"SERVER_CONFIRMED", serverNowUtcMs,
 *     authoritativeLastSequence, events }
 * where events is the complete authoritative history, sequence 1..N, and
 * authoritativeLastSequence is the server-maintained committed watermark
 * read from the same consistent authority snapshot. Core replay lastSequence
 * must equal that watermark; empty history is valid only with watermark 0.
 *
 * commitTransition({ sessionId, command, operationId, expectedSequence })
 * resolves to:
 *   { sessionId, command, operationId, expectedSequence, sequence,
 *     verification:"SERVER_CONFIRMED", serverNowUtcMs, event }
 * and the response must be the durable result associated with operationId.
 * serverNowUtcMs must be >= event.serverConfirmedAtMs; equality is allowed.
 * Reusing operationId with the same request returns that same result; reusing
 * it with a different request is a conflict. Unknown outcomes are retried only
 * with the same operationId after a successful reconcile.
 */
export function createTimerCore({ sessionId, authority }) {
  nonEmptyString(sessionId, "sessionId");
  if (typeof authority?.readLifecycle !== "function" ||
      typeof authority?.commitTransition !== "function") {
    throw new TypeError("Timer Core requires readLifecycle() and commitTransition() authority methods");
  }

  let state = createTimerLifecycleState(sessionId, "UNVERIFIED");
  const channel = createTimerRuntimeChannel(sessionId);
  let queue = Promise.resolve();
  let disposed = false;
  let pendingOperation = null;

  function enqueue(work) {
    const task = queue.then(work, work);
    queue = task.catch(() => {});
    return task;
  }

  function publishUnknown() {
    if (disposed) return;
    state = markUnverified(state);
    channel.publish({
      sessionId,
      status: "UNVERIFIED",
      verification: "UNVERIFIED",
      elapsedMs: null,
      serverConfirmedAtMs: null,
      lastSequence: state.lastSequence,
    });
  }

  function publishConfirmed(serverNowUtcMs) {
    if (disposed) return;
    confirmedTimestamp(serverNowUtcMs);
    const elapsed = calculateAuthoritativeElapsedMs(state, serverNowUtcMs);
    if (elapsed.status === "UNVERIFIED") {
      throw new Error("TIMER_SERVER_TIME_UNVERIFIED");
    }
    channel.publish({
      sessionId,
      status: elapsed.status,
      verification: "SERVER_CONFIRMED",
      elapsedMs: elapsed.elapsedMs,
      serverConfirmedAtMs: serverNowUtcMs,
      lastSequence: state.lastSequence,
    });
  }

  async function reconcile() {
    return enqueue(async () => {
      if (disposed) throw new Error("TIMER_CORE_DISPOSED");
      try {
        const result = await authority.readLifecycle({ sessionId });
        if (disposed) throw new Error("TIMER_CORE_DISPOSED");
        if (!result || result.sessionId !== sessionId ||
            result.verification !== "SERVER_CONFIRMED" ||
            !Array.isArray(result.events)) {
          throw new Error("TIMER_AUTHORITY_READ_UNVERIFIED");
        }
        confirmedTimestamp(result.serverNowUtcMs);

        // The event array alone cannot prove completeness: the server must
        // provide its authoritative committed watermark from the same read.
        const authoritativeLastSequence = result.authoritativeLastSequence;
        if (!Number.isSafeInteger(authoritativeLastSequence) ||
            authoritativeLastSequence < 0) {
          throw new Error("TIMER_AUTHORITATIVE_WATERMARK_INVALID");
        }

        let rebuilt = createTimerLifecycleState(sessionId);
        const seenEventIds = new Set();
        for (const rawEvent of result.events) {
          const event = normalizeEvent(rawEvent);
          if (seenEventIds.has(event.eventId)) {
            throw new Error("TIMER_EVENT_ID_CONFLICT");
          }
          seenEventIds.add(event.eventId);
          rebuilt = applyConfirmedTimerEvent(rebuilt, event).state;
        }
        if (rebuilt.lastSequence !== authoritativeLastSequence) {
          throw new Error("TIMER_AUTHORITATIVE_WATERMARK_MISMATCH");
        }
        if (rebuilt.lastConfirmedServerUtcMs !== null &&
            result.serverNowUtcMs < rebuilt.lastConfirmedServerUtcMs) {
          throw new Error("TIMER_SERVER_TIME_REGRESSION");
        }

        state = rebuilt;
        publishConfirmed(result.serverNowUtcMs);
        return Object.freeze({ status: "SERVER_CONFIRMED", state });
      } catch (error) {
        if (disposed) throw new Error("TIMER_CORE_DISPOSED");
        publishUnknown();
        return Object.freeze({ status: "UNVERIFIED", state, error });
      }
    });
  }

  function validateCommitResponse(result, request) {
    if (!result || result.verification !== "SERVER_CONFIRMED" ||
        result.sessionId !== sessionId ||
        result.command !== request.command ||
        result.operationId !== request.operationId ||
        result.expectedSequence !== request.expectedSequence) {
      throw new Error("TIMER_AUTHORITY_RESPONSE_MISMATCH");
    }

    // The durable transition event must bind to the exact Operation whose
    // result is being acknowledged; omission is not treated as a valid replay.
    if (result.event?.operationId !== request.operationId) {
      throw new Error("TIMER_AUTHORITY_RESPONSE_MISMATCH");
    }
    const event = normalizeEvent(result.event);
    confirmedTimestamp(result.serverNowUtcMs);
    if (event.sessionId !== sessionId ||
        event.type !== request.command ||
        event.sequence !== result.sequence ||
        event.sequence !== request.expectedSequence + 1 ||
        event.serverConfirmedAtMs > result.serverNowUtcMs) {
      throw new Error("TIMER_AUTHORITY_RESPONSE_MISMATCH");
    }
    return event;
  }

  function command(type, operationId) {
    nonEmptyString(operationId, "operationId");
    if (!COMMANDS.has(type)) return Promise.reject(new TypeError("TIMER_COMMAND_INVALID"));

    return enqueue(async () => {
      if (disposed) throw new Error("TIMER_CORE_DISPOSED");
      if (state.verification !== "SERVER_CONFIRMED" || state.status === "UNVERIFIED") {
        throw new Error("TIMER_STATE_UNVERIFIED");
      }

      let request;
      if (pendingOperation) {
        if (pendingOperation.operationId === operationId &&
            pendingOperation.command !== type) {
          throw new Error("TIMER_OPERATION_ID_CONFLICT");
        }
        if (pendingOperation.operationId !== operationId) {
          throw new Error("TIMER_OPERATION_RESOLUTION_REQUIRED");
        }
        request = pendingOperation;
      } else {
        const allowed =
          (type === "START" && state.status === "IDLE") ||
          (type === "PAUSE" && state.status === "RUNNING") ||
          (type === "RESUME" && state.status === "PAUSED") ||
          (type === "STOP" && (state.status === "RUNNING" || state.status === "PAUSED"));
        if (!allowed) throw new Error("TIMER_TRANSITION_NOT_ALLOWED");
        request = Object.freeze({
          sessionId,
          command: type,
          operationId,
          expectedSequence: state.lastSequence,
        });
        // Record the operation before the network call. A timeout can be an
        // ambiguous commit; the same operationId/request must resolve it.
        pendingOperation = request;
      }

      let rawResult;
      try {
        rawResult = await authority.commitTransition(request);
      } catch (error) {
        if (disposed) throw new Error("TIMER_CORE_DISPOSED");
        if (isDefinitiveNoCommitError(error)) pendingOperation = null;
        publishUnknown();
        // Untyped failures remain ambiguous and retain the exact request.
        // A definitive no-commit error clears it, but still requires reconcile.
        throw error;
      }
      if (disposed) throw new Error("TIMER_CORE_DISPOSED");

      let event;
      try {
        event = validateCommitResponse(rawResult, request);
        if (rawResult.sequence > state.lastSequence) {
          if (rawResult.sequence !== state.lastSequence + 1 ||
              request.expectedSequence !== state.lastSequence) {
            throw new Error("TIMER_AUTHORITY_SEQUENCE_MISMATCH");
          }
          const applied = applyConfirmedTimerEvent(state, event);
          state = applied.state;
          publishConfirmed(rawResult.serverNowUtcMs);
          pendingOperation = null;
          return Object.freeze({
            status: "CONFIRMED",
            duplicate: applied.duplicate,
            state,
          });
        }

        // A retry after a lost response may return an operation already
        // present in the reconciled history. Never replay it over newer state.
        if (rawResult.sequence === state.lastSequence) {
          if (!state.lastEvent || stableEvent(state.lastEvent) !== stableEvent(event)) {
            throw new Error("TIMER_AUTHORITY_SEQUENCE_MISMATCH");
          }
        }
        pendingOperation = null;
        return Object.freeze({ status: "CONFIRMED", duplicate: true, state });
      } catch (error) {
        publishUnknown();
        // Keep the operation unresolved on any response mismatch.
        throw error;
      }
    });
  }

  return Object.freeze({
    reconcile,
    start: (operationId) => command("START", operationId),
    pause: (operationId) => command("PAUSE", operationId),
    resume: (operationId) => command("RESUME", operationId),
    stop: (operationId) => command("STOP", operationId),
    subscribe: (listener) => channel.subscribe(listener),
    getState: () => state,
    dispose() {
      if (disposed) return false;
      disposed = true;
      channel.close();
      return true;
    },
  });
}
