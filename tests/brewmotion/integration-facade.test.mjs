import test from "node:test";
import assert from "node:assert/strict";
import { createBrewMotionIntegration } from "../../public/brewmotion/integration-facade.mjs";

function projection(sessionId, runtimeToken = 1) {
  return {
    sessionId, status: "RUNNING", verification: "SERVER_CONFIRMED",
    elapsedMs: 1250, serverConfirmedAtMs: 1700000000000,
    lastSequence: 2, runtimeToken
  };
}

test("facade exposes Renderer bindings without owning Host lifecycle", () => {
  const integration = createBrewMotionIntegration({
    getObservationSessionId: () => "session-a",
    onPourObservation: observation => ({ accepted: true, observationId: observation.observationId })
  });
  assert.equal(integration.rendererBindings.getObservationSessionId(), "session-a");
  assert.equal(typeof integration.rendererBindings.getTimerRuntimeProjection, "function");
  assert.equal(typeof integration.rendererBindings.onPourObservation, "function");
  assert.equal(integration.timerProjection, null);
  integration.dispose();
});

test("facade connects only with Host-supplied successful reconciliation", () => {
  const integration = createBrewMotionIntegration();
  const listeners = new Set();
  const timerCore = {
    subscribe(listener) {
      listeners.add(listener);
      listener(projection("session-a"));
      return () => listeners.delete(listener);
    }
  };
  const denied = integration.connectTimerCore({
    sessionId: "session-a", timerCore,
    reconciliation: { status: "UNVERIFIED", state: { sessionId: "session-a" } }
  });
  assert.equal(denied.connected, false);
  assert.equal(integration.timerProjection, null);

  const accepted = integration.connectTimerCore({
    sessionId: "session-a", timerCore,
    reconciliation: { status: "SERVER_CONFIRMED", state: { sessionId: "session-a", verification: "SERVER_CONFIRMED" } }
  });
  assert.equal(accepted.connected, true);
  assert.equal(integration.timerProjection.sessionId, "session-a");
  assert.equal(integration.rendererBindings.getTimerRuntimeProjection().runtimeToken, 1);
  integration.clearTimerSession();
  assert.equal(integration.timerProjection, null);
  assert.equal(listeners.size, 0);
});

test("facade disposal is idempotent and prevents reconnect", () => {
  const integration = createBrewMotionIntegration();
  assert.equal(integration.dispose(), true);
  assert.equal(integration.dispose(), false);
  assert.throws(() => integration.connectTimerCore({}), /BREWMOTION_INTEGRATION_DISPOSED/);
});
