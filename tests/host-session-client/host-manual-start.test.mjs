import test from "node:test";
import assert from "node:assert/strict";
import { createHostManualStartCoordinator } from "../../tools/host-session-client/src/host-manual-start.mjs";
const validDraft = () => ({ brew_type: "single", device_id: "DEV-BLUE-BOTTLE-DRIPPER", plan_snapshot: { parameters: {}, pour_events: [] } });

function createFixture({ failFirstRequest = false, unresolved = [] } = {}) {
  const rows = new Map();
  const events = [];
  let generated = 0;
  const idIssuer = {
    generate() {
      generated += 1;
      return {
        sessionId: "bs-" + generated,
        operationId: "op-" + generated,
      };
    },
  };
  const pendingStore = {
    async listRecoverable() {
      return unresolved.length ? unresolved : [...rows.values()].filter((x) => x.state !== "COMMITTED");
    },
    async prepare(input) {
      events.push("prepare");
      const record = {
        recordVersion: 1,
        ...input,
        requestPayload: structuredClone(input),
        state: "PREPARED",
      };
      rows.set(input.sessionId, record);
      return { status: "CREATED", record };
    },
    async get(sessionId) {
      return rows.get(sessionId) ?? null;
    },
    async markSubmitted(sessionId) {
      events.push("submitted");
      const record = rows.get(sessionId);
      record.state = "SUBMITTED";
      return record;
    },
    async markCommitted(sessionId, confirmation) {
      events.push("committed");
      const record = rows.get(sessionId);
      record.state = "COMMITTED";
      record.gateStatus = confirmation.gateStatus;
      return record;
    },
  };
  let firstRequest = true;
  const httpClient = {
    async createBrewSession(payload) {
      events.push("http");
      if (failFirstRequest && firstRequest) {
        firstRequest = false;
        throw Object.assign(new Error("network outcome unknown"), { code: "NETWORK_ERROR" });
      }
      return {
        status: "COMMITTED",
        sessionId: payload.sessionId,
        gateStatus: "OPEN",
        replay: payload.operationId !== "op-1",
      };
    },
  };
  return {
    coordinator: createHostManualStartCoordinator({ idIssuer, pendingStore, httpClient }),
    rows,
    events,
    get generated() { return generated; },
  };
}

test("Manual Start persists exact IDs and request payload before the first network request", async () => {
  const fixture = createFixture();
  const result = await fixture.coordinator.start(validDraft());
  assert.equal(result.status, "COMMITTED");
  assert.equal(result.sessionId, "bs-1");
  assert.deepEqual(fixture.events, ["prepare", "submitted", "http", "committed"]);
  assert.equal(fixture.rows.get("bs-1").requestPayload.operationId, "op-1");
});

test("Unknown HTTP outcome retains SUBMITTED request and retry reuses the exact same IDs and payload", async () => {
  const fixture = createFixture({ failFirstRequest: true });
  await assert.rejects(fixture.coordinator.start(validDraft()), /network outcome unknown/);
  const before = structuredClone(fixture.rows.get("bs-1").requestPayload);
  const result = await fixture.coordinator.retry("bs-1");
  assert.equal(result.status, "COMMITTED");
  assert.deepEqual(fixture.rows.get("bs-1").requestPayload, before);
  assert.equal(fixture.generated, 1);
  assert.deepEqual(fixture.events, ["prepare", "submitted", "http", "submitted", "http", "committed"]);
});

test("New Manual Start is blocked while a prior operation is unresolved", async () => {
  const unresolved = [{ sessionId: "bs-existing" }];
  const fixture = createFixture({ unresolved });
  await assert.rejects(
    fixture.coordinator.start(validDraft()),
    (error) => error.code === "HOST_CREATE_RECOVERY_REQUIRED",
  );
  assert.equal(fixture.generated, 0);
  assert.deepEqual(fixture.events, []);
});

test("Concurrent Start calls share one in-flight operation", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let httpCalls = 0;
  const rows = new Map();
  let generated = 0;
  const pendingStore = {
    async listRecoverable() { return []; },
    async prepare(input) {
      const record = { ...input, requestPayload: structuredClone(input), state: "PREPARED" };
      rows.set(input.sessionId, record);
      return { record };
    },
    async get(id) { return rows.get(id); },
    async markSubmitted(id) { rows.get(id).state = "SUBMITTED"; },
    async markCommitted(id, confirmation) {
      rows.get(id).state = "COMMITTED";
      return rows.get(id);
    },
  };
  const coordinator = createHostManualStartCoordinator({
    idIssuer: { generate() { generated += 1; return { sessionId: "bs-1", operationId: "op-1" }; } },
    pendingStore,
    httpClient: {
      async createBrewSession(payload) {
        httpCalls += 1;
        await gate;
        return { status: "COMMITTED", sessionId: payload.sessionId, gateStatus: "OPEN", replay: false };
      },
    },
  });
  const first = coordinator.start(validDraft());
  const second = coordinator.start(validDraft());
  release();
  await Promise.all([first, second]);
  assert.equal(generated, 1);
  assert.equal(httpCalls, 1);
});
