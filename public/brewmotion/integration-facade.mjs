/**
 * BrewMotion Host Integration Facade
 *
 * Stable composition point for the application Host:
 * - exposes Renderer constructor callbacks without transferring authority;
 * - owns the read-only Timer Projection bridge;
 * - delegates Observation delivery to the existing Host callback.
 *
 * The Host remains responsible for Session eligibility, Timer Core reconcile,
 * lifecycle commands, persistence, idempotency, and confirmed execution facts.
 */
import { RendererTimerRuntimeBridge } from "./timer-runtime-bridge.mjs";

export function createBrewMotionIntegration({
  getObservationSessionId = () => null,
  onPourObservation = null,
  onProjection = () => {},
  onReject = () => {}
} = {}) {
  if (typeof getObservationSessionId !== "function") {
    throw new TypeError("getObservationSessionId must be a function");
  }
  if (onPourObservation !== null && typeof onPourObservation !== "function") {
    throw new TypeError("onPourObservation must be a function or null");
  }
  if (typeof onProjection !== "function" || typeof onReject !== "function") {
    throw new TypeError("Projection callbacks must be functions");
  }

  const bridge = new RendererTimerRuntimeBridge({ onProjection, onReject });
  let disposed = false;

  const assertActive = () => {
    if (disposed) throw new Error("BREWMOTION_INTEGRATION_DISPOSED");
  };

  const rendererBindings = Object.freeze({
    getTimerRuntimeProjection: () => bridge.projection,
    getObservationSessionId,
    onPourObservation
  });

  return Object.freeze({
    rendererBindings,

    connectTimerCore({ sessionId, timerCore, reconciliation } = {}) {
      assertActive();
      return bridge.connect({ sessionId, timerCore, reconciliation });
    },

    clearTimerSession(reason = "host-session-cleared") {
      if (disposed) return false;
      return bridge.clearSession(reason);
    },

    get timerProjection() {
      return bridge.projection;
    },

    dispose() {
      if (disposed) return false;
      disposed = true;
      bridge.dispose();
      return true;
    }
  });
}
