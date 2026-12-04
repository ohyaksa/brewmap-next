/**
 * BrewMotion read-only Timer Runtime Projection bridge.
 *
 * The Host owner must reconcile the Timer Core before calling connect().
 * This bridge only subscribes to the resulting read-only projection. It never
 * calls Timer lifecycle commands or reconcile(), and never derives elapsed
 * time from a browser clock or Renderer frame.
 */
const TIMER_STATUSES = new Set(["IDLE", "RUNNING", "PAUSED", "STOPPED", "UNVERIFIED"]);

function nonEmptyString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(label + " must be a non-empty string");
  }
  return value;
}

/**
 * Timer Core projection fields:
 * sessionId, status, verification, elapsedMs, serverConfirmedAtMs,
 * lastSequence, runtimeToken.
 * serverConfirmedAtMs is the server read/reference instant used to calculate
 * elapsedMs (serverNowUtcMs); it is not the START event timestamp.
 */
function normalizeProjection(raw, sessionId) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.sessionId !== sessionId || !TIMER_STATUSES.has(raw.status)) return null;
  if (!Number.isSafeInteger(raw.runtimeToken) || raw.runtimeToken < 1) return null;
  if (!Number.isSafeInteger(raw.lastSequence) || raw.lastSequence < 0) return null;

  const unknown = raw.status === "UNVERIFIED" || raw.verification === "UNVERIFIED";
  if (unknown) {
    if (raw.status !== "UNVERIFIED" || raw.verification !== "UNVERIFIED" ||
        raw.elapsedMs !== null || raw.serverConfirmedAtMs !== null) return null;
  } else {
    if (raw.verification !== "SERVER_CONFIRMED" ||
        !Number.isSafeInteger(raw.elapsedMs) || raw.elapsedMs < 0 ||
        !Number.isSafeInteger(raw.serverConfirmedAtMs) || raw.serverConfirmedAtMs < 0) return null;
  }

  return Object.freeze({
    sessionId: raw.sessionId,
    status: raw.status,
    verification: raw.verification,
    elapsedMs: raw.elapsedMs,
    // Preserve the server read/reference instant verbatim; never reinterpret
    // it as the START event's lifecycle timestamp.
    serverConfirmedAtMs: raw.serverConfirmedAtMs,
    lastSequence: raw.lastSequence,
    runtimeToken: raw.runtimeToken
  });
}

/**
 * Host-owned subscription bridge consumed by the Renderer frame-state path.
 *
 * connect() requires the successful result returned by timerCore.reconcile()
 * for this same Session. The caller, not this bridge, owns that reconciliation.
 */
export class RendererTimerRuntimeBridge {
  #unsubscribe = null;
  #activeSessionId = null;
  #timerCore = null;
  #generation = 0;
  #lastRuntimeToken = 0;
  #projection = null;
  #disposed = false;
  #onProjection;
  #onReject;

  constructor({ onProjection = () => {}, onReject = () => {} } = {}) {
    if (typeof onProjection !== "function" || typeof onReject !== "function") {
      throw new TypeError("Projection callbacks must be functions");
    }
    this.#onProjection = onProjection;
    this.#onReject = onReject;
  }

  get activeSessionId() { return this.#activeSessionId; }
  get generation() { return this.#generation; }
  get projection() { return this.#projection; }

  /**
   * Attach to a reconciled Timer Core. Re-entry must pass a fresh successful
   * reconcile result; IDLE alone is not proof of Host Session Start eligibility.
   */
  connect({ sessionId, timerCore, reconciliation } = {}) {
    if (this.#disposed) throw new Error("RENDERER_TIMER_BRIDGE_DISPOSED");
    nonEmptyString(sessionId, "sessionId");
    if (!timerCore || typeof timerCore.subscribe !== "function") {
      throw new TypeError("A read-only Timer Core subscribe() source is required");
    }
    if (reconciliation?.status !== "SERVER_CONFIRMED" ||
        reconciliation?.state?.sessionId !== sessionId ||
        reconciliation?.state?.verification !== "SERVER_CONFIRMED") {
      this.clearSession("reconciliation-required");
      return Object.freeze({ connected: false, code: "RECONCILIATION_REQUIRED" });
    }

    // Invalidate callbacks before detaching the previous subscription.
    const previousSessionId = this.#activeSessionId;
    const generation = ++this.#generation;
    this.#detachCurrent();
    this.#activeSessionId = sessionId;
    this.#timerCore = timerCore;
    this.#lastRuntimeToken = 0;
    this.#projection = null;

    // The internal projection is now empty. Notify external observers as well,
    // otherwise a Host/UI subscriber may keep showing the previous Session
    // until the new Timer Core publishes its first projection.
    if (previousSessionId !== null) {
      try {
        this.#onProjection(null, Object.freeze({
          sessionId,
          previousSessionId,
          generation,
          reason: "session-replaced"
        }));
      } catch (error) {
        this.#reject("PROJECTION_CALLBACK_ERROR", { error });
      }
    }

    const listener = raw => {
      if (this.#disposed || generation !== this.#generation ||
          this.#activeSessionId !== sessionId) return false;
      if (!raw || raw.sessionId !== sessionId) {
        this.#reject("SESSION_MISMATCH");
        return false;
      }
      const next = normalizeProjection(raw, sessionId);
      if (!next) {
        // A malformed same-Session update cannot leave an old RUNNING value visible.
        this.#projection = null;
        try { this.#onProjection(null, Object.freeze({ sessionId, generation, reason: "invalid-projection" })); }
        catch (error) { this.#reject("PROJECTION_CALLBACK_ERROR", { error }); }
        this.#reject("INVALID_PROJECTION");
        return false;
      }
      if (next.runtimeToken <= this.#lastRuntimeToken) {
        this.#reject("STALE_OR_DUPLICATE_RUNTIME_TOKEN");
        return false;
      }
      this.#lastRuntimeToken = next.runtimeToken;
      this.#projection = next;
      try { this.#onProjection(next, Object.freeze({ sessionId, generation })); }
      catch (error) { this.#reject("PROJECTION_CALLBACK_ERROR", { error }); }
      return true;
    };

    try {
      const unsubscribe = timerCore.subscribe(listener);
      if (typeof unsubscribe !== "function") {
        throw new TypeError("Timer Core subscribe() must return an unsubscribe function");
      }
      // A synchronous replay may have happened inside subscribe().
      if (generation !== this.#generation || this.#activeSessionId !== sessionId) {
        unsubscribe();
        return Object.freeze({ connected: false, code: "SESSION_SUPERSEDED" });
      }
      this.#unsubscribe = unsubscribe;
      return Object.freeze({ connected: true, sessionId, generation });
    } catch (error) {
      if (generation === this.#generation) {
        this.#activeSessionId = null;
        this.#timerCore = null;
        this.#projection = null;
        this.#lastRuntimeToken = 0;
        // A synchronous replay may already have published a projection before
        // subscribe() failed or returned an invalid unsubscribe handle.
        try {
          this.#onProjection(null, Object.freeze({
            sessionId,
            generation,
            reason: "subscription-failed"
          }));
        } catch (callbackError) {
          this.#reject("PROJECTION_CALLBACK_ERROR", { error: callbackError });
        }
      }
      throw error;
    }
  }

  clearSession(reason = "session-cleared") {
    if (this.#disposed) return false;
    ++this.#generation;
    this.#detachCurrent();
    this.#activeSessionId = null;
    this.#timerCore = null;
    this.#lastRuntimeToken = 0;
    this.#projection = null;
    try { this.#onProjection(null, Object.freeze({ reason, generation: this.#generation })); }
    catch (error) { this.#reject("PROJECTION_CALLBACK_ERROR", { error }); }
    return true;
  }

  dispose() {
    if (this.#disposed) return false;
    this.clearSession("bridge-disposed");
    this.#disposed = true;
    return true;
  }

  #detachCurrent() {
    const unsubscribe = this.#unsubscribe;
    this.#unsubscribe = null;
    if (typeof unsubscribe === "function") {
      try { unsubscribe(); }
      catch (error) { this.#reject("UNSUBSCRIBE_ERROR", { error }); }
    }
  }

  #reject(code, details = {}) {
    try { this.#onReject(Object.freeze({ code, ...details })); }
    catch { /* diagnostics must not affect the active projection */ }
  }
}
