function fail(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function validCreateResponse(response, sessionId) {
  if (!response || response.status !== "COMMITTED" ||
      response.sessionId !== sessionId ||
      !["OPEN", "START_COMMITTED", "CANCEL_COMMITTED"].includes(response.gateStatus) ||
      typeof response.replay !== "boolean") {
    throw fail("HOST_CREATE_RESPONSE_UNVERIFIED");
  }
  return response;
}

/**
 * Coordinates one user-confirmed Manual Start.
 *
 * The full request is persisted before the first HTTP call. An uncertain
 * outcome leaves the SUBMITTED record intact; retry() reuses its exact IDs
 * and payload. A new start is blocked while unresolved operations exist.
 */
export function createHostManualStartCoordinator({
  idIssuer,
  pendingStore,
  httpClient,
} = {}) {
  if (typeof idIssuer?.generate !== "function") throw new TypeError("HOST_MANUAL_START_ID_ISSUER_REQUIRED");
  for (const method of ["prepare", "get", "listRecoverable", "markSubmitted", "markCommitted"]) {
    if (typeof pendingStore?.[method] !== "function") {
      throw new TypeError("HOST_MANUAL_START_PENDING_STORE_REQUIRED:" + method);
    }
  }
  if (typeof httpClient?.createBrewSession !== "function") {
    throw new TypeError("HOST_MANUAL_START_HTTP_CLIENT_REQUIRED");
  }

  let inFlight = null;

  async function submitRecord(record) {
    await pendingStore.markSubmitted(record.sessionId);
    const response = validCreateResponse(
      await httpClient.createBrewSession(record.requestPayload),
      record.sessionId,
    );
    const committed = await pendingStore.markCommitted(record.sessionId, {
      sessionId: response.sessionId,
      gateStatus: response.gateStatus,
      replay: response.replay,
    });
    return Object.freeze({
      status: "COMMITTED",
      sessionId: response.sessionId,
      gateStatus: response.gateStatus,
      replay: response.replay,
      pendingRecord: committed,
    });
  }

  async function start(sessionDraft) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const unresolved = await pendingStore.listRecoverable();
      if (unresolved.length > 0) {
        throw fail("HOST_CREATE_RECOVERY_REQUIRED");
      }
      const identifiers = idIssuer.generate();
      if (!identifiers || typeof identifiers.sessionId !== "string" ||
          typeof identifiers.operationId !== "string" ||
          identifiers.sessionId === identifiers.operationId) {
        throw fail("HOST_MANUAL_START_IDS_INVALID");
      }
      const prepared = await pendingStore.prepare({
        sessionId: identifiers.sessionId,
        operationId: identifiers.operationId,
        sessionDraft,
      });
      if (!prepared?.record || prepared.record.sessionId !== identifiers.sessionId) {
        throw fail("HOST_CREATE_PENDING_PREPARE_UNVERIFIED");
      }
      if (prepared.record.state === "COMMITTED") {
        return Object.freeze({
          status: "COMMITTED",
          sessionId: prepared.record.sessionId,
          gateStatus: prepared.record.gateStatus ?? null,
          replay: true,
          pendingRecord: prepared.record,
        });
      }
      return submitRecord(prepared.record);
    })();
    try { return await inFlight; }
    finally { inFlight = null; }
  }

  async function retry(sessionId) {
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const record = await pendingStore.get(sessionId);
      if (!record) throw fail("HOST_CREATE_PENDING_NOT_FOUND");
      if (record.state === "COMMITTED") {
        return Object.freeze({
          status: "COMMITTED",
          sessionId: record.sessionId,
          gateStatus: record.gateStatus ?? null,
          replay: true,
          pendingRecord: record,
        });
      }
      if (!["PREPARED", "SUBMITTED"].includes(record.state)) {
        throw fail("HOST_CREATE_PENDING_STATE_INVALID");
      }
      return submitRecord(record);
    })();
    try { return await inFlight; }
    finally { inFlight = null; }
  }

  async function listRecoverable() {
    return pendingStore.listRecoverable();
  }

  return Object.freeze({ start, retry, listRecoverable });
}
