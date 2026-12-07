/**
 * Pure HostSessionGate state-transition contract for Timer / Host coordination.
 *
 * This module decides logical winner semantics only. It does not read/write
 * storage, choose a physical locator, authenticate an owner, or run a transaction.
 * The caller must evaluate it against the common Gate read in the same trusted
 * transaction that atomically commits the winning operation.
 */

const GATE_STATES = new Set(["OPEN", "START_COMMITTED", "CANCEL_COMMITTED"]);
const TIMER_COMMANDS = new Set(["PAUSE", "RESUME", "STOP"]);
const FINGERPRINT = /^[a-f0-9]{64}$/;

function reject(code, message = code) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function requiredString(value, label) {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    reject("HOST_SESSION_GATE_INPUT_INVALID", label + " must be a non-empty unpadded string");
  }
  return value;
}

function validFingerprint(value) {
  if (typeof value !== "string" || !FINGERPRINT.test(value)) {
    reject("HOST_SESSION_GATE_INPUT_INVALID", "requestFingerprint must be a lowercase SHA-256 hex digest");
  }
  return value;
}

function safeTimestamp(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    reject("HOST_SESSION_GATE_TIME_INVALID", "committedAtMs must be a non-negative safe integer");
  }
  return value;
}

function immutable(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) immutable(child);
  return Object.freeze(value);
}

function verifyIdentity(gate, ownerScopeId, sessionId) {
  if (!gate || typeof gate !== "object" || Array.isArray(gate)) {
    reject("HOST_SESSION_GATE_UNAVAILABLE", "A verified common HostSessionGate is required");
  }
  if (gate.ownerScopeId !== ownerScopeId || gate.sessionId !== sessionId) {
    reject("HOST_SESSION_GATE_SCOPE_MISMATCH", "Gate owner or Session does not match the authenticated command");
  }
  if (!GATE_STATES.has(gate.status)) {
    reject("HOST_SESSION_GATE_STATE_INVALID", "Unknown HostSessionGate state");
  }
}

function verifyWinner(gate) {
  if (gate.status === "OPEN") {
    if (gate.winnerKind != null || gate.winningOperationId != null ||
        gate.requestFingerprint != null || gate.committedAtMs != null ||
        gate.result != null) {
      reject("HOST_SESSION_GATE_STATE_INVALID", "OPEN gate must not contain a winner");
    }
    return;
  }
  if (!["TIMER_START", "HOST_CANCEL"].includes(gate.winnerKind)) {
    reject("HOST_SESSION_GATE_STATE_INVALID", "Committed gate must identify its winner kind");
  }
  requiredString(gate.winningOperationId, "winningOperationId");
  validFingerprint(gate.requestFingerprint);
  safeTimestamp(gate.committedAtMs);
  if (!gate.result || typeof gate.result !== "object" || Array.isArray(gate.result)) {
    reject("HOST_SESSION_GATE_STATE_INVALID", "Committed gate must preserve the winning result");
  }
  if ((gate.status === "START_COMMITTED" && gate.winnerKind !== "TIMER_START") ||
      (gate.status === "CANCEL_COMMITTED" && gate.winnerKind !== "HOST_CANCEL")) {
    reject("HOST_SESSION_GATE_STATE_INVALID", "Gate status and winner kind disagree");
  }
}

export function verifyHostSessionGate({gate,ownerScopeId,sessionId}={}){
  verifyIdentity(gate,ownerScopeId,sessionId);verifyWinner(gate);
  return gate;
}
function sameOperation(gate, winnerKind, operationId, requestFingerprint) {
  return gate.winnerKind === winnerKind &&
    gate.winningOperationId === operationId &&
    gate.requestFingerprint === requestFingerprint;
}

/**
 * Create the logical initial gate value for a Host-created BrewSession.
 * Physical creation and owner/session mapping belong to 02 / Host.
 */
export function createOpenHostSessionGate({ ownerScopeId, sessionId } = {}) {
  requiredString(ownerScopeId, "ownerScopeId");
  requiredString(sessionId, "sessionId");
  return immutable({
    ownerScopeId,
    sessionId,
    status: "OPEN",
    winnerKind: null,
    winningOperationId: null,
    requestFingerprint: null,
    committedAtMs: null,
    result: null
  });
}

/**
 * Evaluate one action against a transaction-read HostSessionGate.
 *
 * TIMER_START and HOST_CANCEL compete for the single OPEN -> terminal transition.
 * TIMER_TRANSITION (PAUSE / RESUME / STOP) is permitted only after START_COMMITTED.
 *
 * A returned nextGate is a candidate write. It is not committed by this function.
 */
export function evaluateHostSessionGate({
  gate,
  ownerScopeId,
  sessionId,
  action,
  operationId,
  requestFingerprint,
  committedAtMs,
  result
} = {}) {
  requiredString(ownerScopeId, "ownerScopeId");
  requiredString(sessionId, "sessionId");
  requiredString(operationId, "operationId");
  validFingerprint(requestFingerprint);
  verifyIdentity(gate, ownerScopeId, sessionId);
  verifyWinner(gate);

  if (action === "TIMER_START") {
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      reject("HOST_SESSION_GATE_INPUT_INVALID", "Timer START requires its durable operation result");
    }
    if (gate.status === "CANCEL_COMMITTED") {
      reject("HOST_CANCEL_WON", "Host Cancel committed before Timer START");
    }
    if (gate.status === "START_COMMITTED") {
      if (sameOperation(gate, "TIMER_START", operationId, requestFingerprint)) {
        return immutable({
          allowed: true,
          replay: true,
          winnerKind: gate.winnerKind,
          result: gate.result,
          nextGate: null
        });
      }
      if (gate.winningOperationId === operationId) {
        reject("OPERATION_ID_CONFLICT", "Gate winner operationId was reused with a different request");
      }
      reject("HOST_START_ALREADY_COMMITTED", "A different Timer START already won this Session gate");
    }
    const nextGate = immutable({
      ownerScopeId,
      sessionId,
      status: "START_COMMITTED",
      winnerKind: "TIMER_START",
      winningOperationId: operationId,
      requestFingerprint,
      committedAtMs: safeTimestamp(committedAtMs),
      result
    });
    return immutable({
      allowed: true,
      replay: false,
      winnerKind: "TIMER_START",
      result,
      nextGate
    });
  }

  if (action === "HOST_CANCEL") {
    if (!result || typeof result !== "object" || Array.isArray(result)) {
      reject("HOST_SESSION_GATE_INPUT_INVALID", "Host Cancel requires its durable operation result");
    }
    if (gate.status === "START_COMMITTED") {
      if (sameOperation(gate, "HOST_CANCEL", operationId, requestFingerprint)) {
        return immutable({
          allowed: false,
          replay: false,
          winnerKind: gate.winnerKind,
          result: null,
          nextGate: null
        });
      }
      reject("TIMER_START_WON", "Timer START committed first; pre-start cancellation cannot override it");
    }
    if (gate.status === "CANCEL_COMMITTED") {
      if (sameOperation(gate, "HOST_CANCEL", operationId, requestFingerprint)) {
        return immutable({
          allowed: true,
          replay: true,
          winnerKind: gate.winnerKind,
          result: gate.result,
          nextGate: null
        });
      }
      if (gate.winningOperationId === operationId) {
        reject("OPERATION_ID_CONFLICT", "Gate winner operationId was reused with a different request");
      }
      reject("HOST_CANCEL_ALREADY_COMMITTED", "A different Host Cancel already won this Session gate");
    }
    const nextGate = immutable({
      ownerScopeId,
      sessionId,
      status: "CANCEL_COMMITTED",
      winnerKind: "HOST_CANCEL",
      winningOperationId: operationId,
      requestFingerprint,
      committedAtMs: safeTimestamp(committedAtMs),
      result
    });
    return immutable({
      allowed: true,
      replay: false,
      winnerKind: "HOST_CANCEL",
      result,
      nextGate
    });
  }

  if (action === "TIMER_TRANSITION") {
    const command = result?.command;
    if (!TIMER_COMMANDS.has(command)) {
      reject("HOST_SESSION_GATE_INPUT_INVALID", "Only PAUSE / RESUME / STOP are Timer post-Start transitions");
    }
    if (gate.status !== "START_COMMITTED") {
      reject(
        gate.status === "CANCEL_COMMITTED" ? "HOST_CANCEL_WON" : "HOST_START_NOT_COMMITTED",
        "Timer lifecycle transition requires a committed HostSessionGate START"
      );
    }
    return immutable({
      allowed: true,
      replay: false,
      winnerKind: gate.winnerKind,
      result: null,
      nextGate: null
    });
  }

  reject("HOST_SESSION_GATE_ACTION_INVALID", String(action));
}
