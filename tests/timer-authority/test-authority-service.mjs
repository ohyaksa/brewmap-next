import { createHash } from "node:crypto";

function fail(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

export function createTestAuthorityService({
  getAuthenticatedOwnerId,
  persistence,
  readServerUtcMs,
  createEventId,
}) {
  return Object.freeze({
    async readLifecycle({ sessionId }) {
      const ownerId = await getAuthenticatedOwnerId();
      const snapshot = await persistence.readConsistentLifecycle({ ownerId, sessionId });
      return {
        sessionId,
        verification: "SERVER_CONFIRMED",
        serverNowUtcMs: snapshot.serverNowUtcMs,
        authoritativeLastSequence: snapshot.authoritativeLastSequence,
        events: snapshot.events,
      };
    },

    async commitTransition({ sessionId, command, operationId, expectedSequence }) {
      const ownerId = await getAuthenticatedOwnerId();
      const canonicalRequest = JSON.stringify([
        "BrewMap.TestAuthorityRequest", 1, sessionId, command, expectedSequence,
      ]);
      const requestFingerprint = createHash("sha256").update(canonicalRequest).digest("hex");

      return persistence.runLifecycleTransaction({ ownerId, sessionId }, async (tx) => {
        await tx.assertSessionOwner({ ownerId, sessionId });
        const existing = await tx.readOperation({ ownerId, sessionId, operationId });
        if (existing) {
          if (existing.canonicalRequest !== canonicalRequest ||
              existing.requestFingerprint !== requestFingerprint) {
            throw fail("OPERATION_ID_CONFLICT");
          }
          return existing.result;
        }

        const snapshot = await tx.readConsistentLifecycle();
        if (expectedSequence !== snapshot.authoritativeLastSequence) {
          throw fail("EXPECTED_SEQUENCE_CONFLICT");
        }
        const serverNowUtcMs = await readServerUtcMs(tx);
        if (!Number.isSafeInteger(serverNowUtcMs) ||
            (snapshot.events.length &&
              serverNowUtcMs < snapshot.events.at(-1).serverConfirmedAtMs)) {
          throw fail("SERVER_TIME_REGRESSION");
        }
        if (command !== "START" || snapshot.events.length > 0) {
          throw fail("TIMER_TRANSITION_REJECTED");
        }

        const event = {
          sessionId,
          eventId: await createEventId({ ownerId, sessionId, operationId }),
          sequence: expectedSequence + 1,
          type: "START",
          serverConfirmedAtMs: serverNowUtcMs,
          authority: "SERVER_CONFIRMED",
          operationId,
        };
        const gateClaimed = await tx.claimExistingHostStartGate({
          ownerId, sessionId, operationId,
        });
        if (!gateClaimed) throw fail("TIMER_TRANSITION_REJECTED");

        const head = {
          sessionId,
          status: "RUNNING",
          lastSequence: event.sequence,
          elapsedBeforeCurrentRunMs: 0,
          runningSinceServerUtcMs: serverNowUtcMs,
          lastConfirmedServerUtcMs: serverNowUtcMs,
        };
        const result = {
          sessionId,
          command: "START",
          operationId,
          expectedSequence,
          sequence: event.sequence,
          verification: "SERVER_CONFIRMED",
          serverNowUtcMs,
          event,
        };
        const operation = {
          ownerId,
          sessionId,
          operationId,
          canonicalRequest,
          requestFingerprint,
          result,
        };
        await tx.commitLifecycleTransition({ event, head, operation });
        return result;
      });
    },
  });
}
