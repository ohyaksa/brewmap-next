import test from "node:test";
import assert from "node:assert/strict";
import { createHostSessionHttpClient } from "../../tools/host-session-client/src/host-session-http-client.mjs";

test("Host HTTP client sends only the supplied stable payload with the verified ID token", async () => {
  const calls = [];
  const client = createHostSessionHttpClient({
    baseUrl: "https://worker.example.test/",
    getIdToken: async () => "firebase-id-token",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({
        status: "COMMITTED",
        sessionId: "bs-123",
        gateStatus: "OPEN",
        replay: false,
      }), { status: 201, headers: { "content-type": "application/json" } });
    },
  });
  const payload = {
    sessionId: "bs-123",
    operationId: "op-123",
    sessionDraft: { brew_type: "single", device_id: "DEV-BLUE-BOTTLE-DRIPPER", plan_snapshot: { parameters: {}, pour_events: [] } },
  };
  const result = await client.createBrewSession(payload);
  assert.equal(result.sessionId, payload.sessionId);
  assert.equal(calls[0].url, "https://worker.example.test/v1/brew-sessions");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.authorization, "Bearer firebase-id-token");
  assert.deepEqual(JSON.parse(calls[0].init.body), payload);
});

test("Host HTTP client preserves safe server conflict codes and does not retry", async () => {
  let calls = 0;
  const client = createHostSessionHttpClient({
    getIdToken: async () => "token",
    fetchImpl: async () => {
      calls += 1;
      return new Response(JSON.stringify({
        status: "UNVERIFIED",
        error: "BREW_SESSION_IDEMPOTENCY_CONFLICT",
      }), { status: 409 });
    },
  });
  await assert.rejects(
    client.createBrewSession({
      sessionId: "bs-123",
      operationId: "op-123",
      sessionDraft: { brew_type: "single", device_id: "DEV-BLUE-BOTTLE-DRIPPER", plan_snapshot: { parameters: {}, pour_events: [] } },
    }),
    (error) => error.code === "BREW_SESSION_IDEMPOTENCY_CONFLICT" && error.httpStatus === 409,
  );
  assert.equal(calls, 1);
});

test("Host Cancel HTTP client validates and sanitizes its response", async () => {
  const client = createHostSessionHttpClient({
    baseUrl: "https://worker.example.test",
    getIdToken: async () => "token",
    fetchImpl: async (url, init) => {
      assert.equal(url, "https://worker.example.test/v1/brew-sessions/bs-abc/cancel");
      assert.equal(init.method, "POST");
      return new Response(JSON.stringify({
        status: "CANCELLED",
        sessionId: "bs-abc",
        operationId: "op-2",
        reason: "USER_CANCELLED",
        committedAtMs: 123,
        replay: false,
      }), { status: 200 });
    },
  });
  const result = await client.cancelSession({
    sessionId: "bs-abc",
    operationId: "op-2",
  });
  assert.equal(result.status, "CANCELLED");
  assert.equal(result.committedAtMs, 123);
  assert.equal(Object.hasOwn(result, "ownerScopeId"), false);
});

test("Host HTTP client fails closed without an ID token", async () => {
  const client = createHostSessionHttpClient({
    getIdToken: async () => null,
    fetchImpl: async () => { throw new Error("MUST_NOT_SEND"); },
  });
  await assert.rejects(
    client.createBrewSession({ sessionId: "bs-1", operationId: "op-1", sessionDraft: { brew_type: "single", device_id: "DEV-BLUE-BOTTLE-DRIPPER", plan_snapshot: { parameters: {}, pour_events: [] } } }),
    /UNAUTHENTICATED/,
  );
});

test("Host HTTP client rejects invalid IDs and nested owner injection before network access", async () => {
  let calls = 0;
  const client = createHostSessionHttpClient({
    getIdToken: async () => "token",
    fetchImpl: async () => { calls += 1; throw new Error("MUST_NOT_FETCH"); },
  });
  await assert.rejects(
    client.createBrewSession({
      sessionId: "bs/invalid",
      operationId: "op-1",
      sessionDraft: { brew_type: "single", device_id: "DEV-BLUE-BOTTLE-DRIPPER", plan_snapshot: { parameters: {}, pour_events: [] } },
    }),
    /HOST_CREATE_INPUT_INVALID/,
  );
  await assert.rejects(
    client.createBrewSession({
      sessionId: "bs-valid",
      operationId: "op-1",
      sessionDraft: { parameters: { owner_actor_id: "attacker" } },
    }),
    /HOST_SESSION_OWNER_INJECTION_REJECTED/,
  );
  await assert.rejects(
    client.cancelSession({ sessionId: "bs/invalid", operationId: "op-1" }),
    /HOST_CANCEL_INPUT_INVALID/,
  );
  assert.equal(calls, 0);
});

test("Host HTTP client rejects an identical Session ID and Operation ID", async () => {
  let calls = 0;
  const client = createHostSessionHttpClient({
    getIdToken: async () => "token",
    fetchImpl: async () => { calls += 1; throw new Error("MUST_NOT_FETCH"); },
  });
  await assert.rejects(
    client.createBrewSession({
      sessionId: "same-id",
      operationId: "same-id",
      sessionDraft: { brew_type: "single", device_id: "DEV-BLUE-BOTTLE-DRIPPER", plan_snapshot: { parameters: {}, pour_events: [] } },
    }),
    /HOST_CREATE_INPUT_INVALID/,
  );
  assert.equal(calls, 0);
});
