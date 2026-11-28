/**
 * BrewMap Next Timer Core — domain/runtime core.
 *
 * This module owns lifecycle interpretation and elapsed-time derivation.
 * It deliberately does not define Firestore paths, Schema fields, wire DTOs,
 * authentication, or a server timestamp implementation. The injected authority
 * adapter is the only source of server-confirmed lifecycle events and UTC.
 *
 * No client clock, interval tick, or Renderer RAF timestamp is authoritative.
 */

const COMMANDS = new Set(["START", "PAUSE", "RESUME", "STOP"]);
const STATUSES = new Set(["IDLE", "RUNNING", "PAUSED", "STOPPED", "UNVERIFIED"]);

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

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function stableEvent(event) {
  return JSON.stringify({
    sessionId: event.sessionId,
    eventId: event.eventId,
    sequence: event.sequence,
    type: event.type,
    serverConfirmedAtMs: event.serverConfirmedAtMs,
  });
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
    events: [],
  });
}

export function applyConfirmedTimerEvent(state, event) {
  if (!state || !STATUSES.has(state.status)) throw new TypeError("TIMER_STATE_INVALID");
  if (!event || typeof event !== "object") throw new TypeError("TIMER_EVENT_INVALID");
  if (event.authority !== "SERVER_CONFIRMED") {
    throw new Error("TIMER_EVENT_NOT_SERVER_CONFIRMED");
  }
  nonEmptyString(event.sessionId, "event.sessionId");
  nonEmptyString(event.eventId, "event.eventId");
  if (event.sessionId !== state.sessionId) throw new Error("TIMER_SESSION_MISMATCH");
  if (!Number.isSafeInteger(event.sequence) || event.sequence < 1) {
    throw new TypeError("TIMER_EVENT_SEQUENCE_INVALID");
  }
  if (!COMMANDS.has(event.type)) throw new TypeError("TIMER_EVENT_TYPE_INVALID");
  confirmedTimestamp(event.serverConfirmedAtMs);

  const existing = state.events.find((item) => item.eventId === event.eventId);
  if (existing) {
    if (stableEvent(existing) === stableEvent(event)) {
      return Object.freeze({ state, duplicate: true });
    }
    throw new Error("TIMER_EVENT_ID_CONFLICT");
  }
  if (event.sequence <= state.lastSequence) throw new Error("TIMER_EVENT_STALE_OR_OUT_OF_ORDER");
  if (state.status === "UNVERIFIED") throw new Error("TIMER_STATE_UNVERIFIED");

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
    if (at < runningSince) throw new Error("TIMER_SERVER_TIME_REGRESSION");
    elapsed += at - runningSince;
    runningSince = null;
    status = "PAUSED";
  } else if (event.type === "RESUME") {
    if (status !== "PAUSED") throw new Error("TIMER_RESUME_NOT_ALLOWED");
    status = "RUNNING";
    runningSince = at;
  } else if (event.type === "STOP") {
    if (status !== "RUNNING" && status !== "PAUSED") throw new Error("TIMER_STOP_NOT_ALLOWED");
    if (status === "RUNNING") {
      if (at < runningSince) throw new Error("TIMER_SERVER_TIME_REGRESSION");
      elapsed += at - runningSince;
    }
    runningSince = null;
    status = "STOPPED";
  }

  const nextEvent = deepFreeze({
    sessionId: event.sessionId,
    eventId: event.eventId,
    sequence: event.sequence,
    type: event.type,
    serverConfirmedAtMs: at,
    authority: "SERVER_CONFIRMED",
  });
  const nextState = deepFreeze({
    sessionId: state.sessionId,
    status,
    verification: "SERVER_CONFIRMED",
    elapsedBeforeCurrentRunMs: elapsed,
    runningSinceServerUtcMs: runningSince,
    lastConfirmedServerUtcMs: at,
    lastSequence: event.sequence,
    events: [...state.events, nextEvent],
  });
  return Object.freeze({ state: nextState, duplicate: false });
}

export function calculateAuthoritativeElapsedMs(state, serverNowUtcMs) {
  if (!state || state.verification !== "SERVER_CONFIRMED" || state.status === "UNVERIFIED") {
    return Object.freeze({ status: "UNVERIFIED", elapsedMs: null });
  }
  confirmedTimestamp(serverNowUtcMs);
  if (state.lastConfirmedServerUtcMs !== null && serverNowUtcMs < state.lastConfirmedServerUtcMs) {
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
  return Object.freeze({ status: state.status, elapsedMs });
}

/**
 * In-memory read-only projection channel. The runtime token is local to this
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
      if (latest) listener(latest);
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
      for (const listener of [...listeners]) { try { listener(latest); } catch { /* consumer failures cannot roll back authority state */ } }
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

export function createTimerCore({ sessionId, authority }) {
  nonEmptyString(sessionId, "sessionId");
  if (typeof authority?.readLifecycle !== "function" ||
      typeof authority?.commitTransition !== "function") {
    throw new TypeError("Timer Core requires readLifecycle() and commitTransition() authority methods");
  }

  let state = createTimerLifecycleState(sessionId, "UNVERIFIED");
  const channel = createTimerRuntimeChannel(sessionId);
  let commandQueue = Promise.resolve();
  let disposed = false;

  function publish(serverNowUtcMs, verification = "SERVER_CONFIRMED") {
    if (disposed) return;
    if (verification !== "SERVER_CONFIRMED") {
      state = createTimerLifecycleState(sessionId, "UNVERIFIED");
      channel.publish({
        sessionId, status: "UNVERIFIED", verification: "UNVERIFIED",
        elapsedMs: null, serverConfirmedAtMs: null,
      });
      return;
    }
    const elapsed = calculateAuthoritativeElapsedMs(state, serverNowUtcMs);
    channel.publish({
      sessionId,
      status: elapsed.status,
      verification: elapsed.status === "UNVERIFIED" ? "UNVERIFIED" : "SERVER_CONFIRMED",
      elapsedMs: elapsed.elapsedMs,
      serverConfirmedAtMs: serverNowUtcMs,
    });
  }

  async function reconcile() {
    if (disposed) throw new Error("TIMER_CORE_DISPOSED");
    const result = await authority.readLifecycle({ sessionId });
    if (!result || result.verification !== "SERVER_CONFIRMED" ||
        !Array.isArray(result.events)) {
      publish(null, "UNVERIFIED");
      return Object.freeze({ status: "UNVERIFIED", state });
    }
    let next = createTimerLifecycleState(sessionId);
    try {
      for (const event of result.events) {
        next = applyConfirmedTimerEvent(next, event).state;
      }
      confirmedTimestamp(result.serverNowUtcMs);
      state = next;
      publish(result.serverNowUtcMs);
      return Object.freeze({ status: "SERVER_CONFIRMED", state });
    } catch (error) {
      publish(null, "UNVERIFIED");
      return Object.freeze({ status: "UNVERIFIED", state, error });
    }
  }

  function command(type, operationId) {
    nonEmptyString(operationId, "operationId");
    if (!COMMANDS.has(type)) return Promise.reject(new TypeError("TIMER_COMMAND_INVALID"));
    const run = async () => {
      if (disposed) throw new Error("TIMER_CORE_DISPOSED");
      if (state.verification !== "SERVER_CONFIRMED") {
        throw new Error("TIMER_STATE_UNVERIFIED");
      }
      const allowed =
        (type === "START" && state.status === "IDLE") ||
        (type === "PAUSE" && state.status === "RUNNING") ||
        (type === "RESUME" && state.status === "PAUSED") ||
        (type === "STOP" && (state.status === "RUNNING" || state.status === "PAUSED"));
      if (!allowed) throw new Error("TIMER_TRANSITION_NOT_ALLOWED");
      const result = await authority.commitTransition({
        sessionId,
        command: type,
        operationId,
        expectedSequence: state.lastSequence,
      });
      if (!result || result.verification !== "SERVER_CONFIRMED" || !result.event) {
        publish(null, "UNVERIFIED");
        return Object.freeze({ status: "UNVERIFIED" });
      }
      confirmedTimestamp(result.serverNowUtcMs);
      if (result.event.type !== type || result.event.sessionId !== sessionId) {
        publish(null, "UNVERIFIED");
        throw new Error("TIMER_AUTHORITY_RESPONSE_MISMATCH");
      }
      const applied = applyConfirmedTimerEvent(state, result.event);
      state = applied.state;
      publish(result.serverNowUtcMs);
      return Object.freeze({ status: "CONFIRMED", duplicate: applied.duplicate, state });
    };
    const task = commandQueue.then(run, run);
    commandQueue = task.catch(() => {});
    return task;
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
