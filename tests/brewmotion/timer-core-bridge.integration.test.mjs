import test from "node:test";
import assert from "node:assert/strict";
import { createTimerCore } from "../../public/brewmotion/timer-core.mjs";
import { createBrewMotionIntegration } from "../../public/brewmotion/integration-facade.mjs";
import { composeRendererFrameState } from "../../public/brewmotion/static-scene-renderer.mjs";

function makeAuthority(sessionId = "session-1") {
  const events = [];
  const operations = new Map();
  let now = 1000;
  let failNextRead = false;

  const authority = {
    async readLifecycle(request) {
      assert.equal(request.sessionId, sessionId);
      if (failNextRead) {
        failNextRead = false;
        throw new Error("test authority unavailable");
      }
      return {
        sessionId,
        verification: "SERVER_CONFIRMED",
        serverNowUtcMs: now,
        events: events.map(event => ({ ...event })),
        authoritativeLastSequence: events.length
      };
    },

    async commitTransition(request) {
      assert.equal(request.sessionId, sessionId);
      const fingerprint = JSON.stringify([
        request.sessionId,
        request.command,
        request.expectedSequence
      ]);
      const previous = operations.get(request.operationId);
      if (previous) {
        if (previous.fingerprint !== fingerprint) {
          const error = new Error("OPERATION_ID_CONFLICT");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return previous.result;
      }
      if (request.expectedSequence !== events.length) {
        const error = new Error("EXPECTED_SEQUENCE_CONFLICT");
        error.code = "EXPECTED_SEQUENCE_CONFLICT";
        throw error;
      }

      const sequence = events.length + 1;
      const event = {
        sessionId,
        eventId: `timer-event-${sequence}`,
        sequence,
        type: request.command,
        serverConfirmedAtMs: now,
        authority: "SERVER_CONFIRMED",
        operationId: request.operationId
      };
      events.push(event);
      const result = {
        sessionId,
        command: request.command,
        operationId: request.operationId,
        expectedSequence: request.expectedSequence,
        sequence,
        verification: "SERVER_CONFIRMED",
        serverNowUtcMs: now,
        event: { ...event }
      };
      operations.set(request.operationId, { fingerprint, result });
      return result;
    }
  };

  return {
    authority,
    events,
    setNow(value) { now = value; },
    failNextRead() { failNextRead = true; }
  };
}

test("Timer Core server-confirmed Projection flows through the existing Host facade into Renderer frame state", async () => {
  const sessionId = "session-1";
  const memory = makeAuthority(sessionId);
  const timerCore = createTimerCore({ sessionId, authority: memory.authority });
  const projections = [];
  const rejects = [];
  const integration = createBrewMotionIntegration({
    getObservationSessionId: () => sessionId,
    onProjection: projection => projections.push(projection),
    onReject: rejection => rejects.push(rejection)
  });

  const reconciliation = await timerCore.reconcile();
  assert.equal(reconciliation.status, "SERVER_CONFIRMED");
  const connected = integration.connectTimerCore({
    sessionId,
    timerCore,
    reconciliation
  });
  assert.equal(connected.connected, true);
  assert.equal(integration.timerProjection.status, "IDLE");

  memory.setNow(1500);
  const started = await timerCore.start("start-operation-1");
  assert.equal(started.status, "CONFIRMED");
  assert.equal(integration.timerProjection.status, "RUNNING");
  assert.equal(integration.timerProjection.elapsedMs, 0);
  assert.equal(integration.timerProjection.lastSequence, 1);
  assert.equal(integration.timerProjection.serverConfirmedAtMs, 1500);

  memory.setNow(61500);
  const paused = await timerCore.pause("pause-operation-1");
  assert.equal(paused.status, "CONFIRMED");
  assert.equal(integration.timerProjection.status, "PAUSED");
  assert.equal(integration.timerProjection.elapsedMs, 60000);
  assert.equal(integration.timerProjection.lastSequence, 2);

  const hostView = {
    session_id: sessionId,
    view_revision: 73,
    scene: { visualTimeSec: 60 }
  };
  const frameState = composeRendererFrameState(hostView, integration.timerProjection);
  assert.equal(frameState.view_revision, 73);
  assert.equal(frameState.timerRuntimeProjection.runtimeToken, integration.timerProjection.runtimeToken);
  assert.notEqual(frameState.view_revision, frameState.timerRuntimeProjection.runtimeToken);
  assert.equal(hostView.timerRuntimeProjection, undefined);
  assert.equal(projections.at(-1).elapsedMs, 60000);
  assert.deepEqual(rejects, []);

  integration.dispose();
  timerCore.dispose();
});

test("Timer Core authority failure clears prior Renderer elapsed time and publishes UNVERIFIED", async () => {
  const sessionId = "session-fail-closed";
  const memory = makeAuthority(sessionId);
  const timerCore = createTimerCore({ sessionId, authority: memory.authority });
  const integration = createBrewMotionIntegration();

  const reconciliation = await timerCore.reconcile();
  assert.equal(reconciliation.status, "SERVER_CONFIRMED");
  integration.connectTimerCore({ sessionId, timerCore, reconciliation });

  memory.setNow(2000);
  await timerCore.start("start-operation");
  assert.equal(integration.timerProjection.status, "RUNNING");

  memory.failNextRead();
  const failed = await timerCore.reconcile();
  assert.equal(failed.status, "UNVERIFIED");
  assert.equal(integration.timerProjection.status, "UNVERIFIED");
  assert.equal(integration.timerProjection.verification, "UNVERIFIED");
  assert.equal(integration.timerProjection.elapsedMs, null);
  assert.equal(integration.timerProjection.serverConfirmedAtMs, null);

  await assert.rejects(
    () => timerCore.pause("pause-blocked-while-unverified"),
    /UNVERIFIED/
  );

  const frameState = composeRendererFrameState(
    { session_id: sessionId, view_revision: 9 },
    integration.timerProjection
  );
  assert.equal(frameState.view_revision, 9);
  assert.equal(frameState.timerRuntimeProjection.status, "UNVERIFIED");
  assert.equal(frameState.timerRuntimeProjection.elapsedMs, null);

  integration.dispose();
  timerCore.dispose();
});

test("Renderer integration facade does not acquire Timer lifecycle command or reconciliation authority", () => {
  const integration = createBrewMotionIntegration();
  assert.equal(typeof integration.connectTimerCore, "function");
  assert.equal(typeof integration.clearTimerSession, "function");
  assert.equal(typeof integration.dispose, "function");
  assert.equal("reconcile" in integration, false);
  assert.equal("start" in integration, false);
  assert.equal("pause" in integration, false);
  assert.equal("resume" in integration, false);
  assert.equal("stop" in integration, false);
  integration.dispose();
});
