import test from "node:test";
import assert from "node:assert/strict";
import { RendererViewAdapter } from "../../public/brewmotion/renderer-view-adapter.mjs";

function makeAdapter(
  onReject = () => {},
  verifyDigest = (source, digest) => source.testDigest === digest,
  compareRevision = (incoming, current) => Math.sign(incoming - current)
) {
  return new RendererViewAdapter({
    // Test-only mapping: production field names remain owned by the agreed Host contract.
    inspectView: source => ({
      sessionKey: source.testSession,
      revision: source.testRevision,
      digest: source.testDigest,
      // Synthetic fixture gate only; authoritative Host eligibility remains
      // supplied by the approved Host contract, not by this test adapter.
      eligible: source.testCommitted === true &&
        source.testPreview !== true &&
        source.testStructureValid !== false,
    }),
    compareRevision,
    verifyDigest,
    onReject,
  });
}

function view(session, revision, digest, overrides = {}) {
  return {
    testSession: session,
    testRevision: revision,
    testDigest: digest,
    testCommitted: true,
    payload: { nested: [revision] },
    ...overrides,
  };
}

test("adapter requires an explicit active Host session", () => {
  const adapter = makeAdapter();
  assert.equal(adapter.accept(view("s1", 1, "h1")).code, "NO_ACTIVE_SESSION");
  adapter.beginSession("s1");
  assert.equal(adapter.accept(view("s1", 1, "h1")).accepted, true);
});

test("adapter accepts a verified immutable view and does not expose source references", () => {
  const adapter = makeAdapter();
  const source = view("s1", 1, "h1");
  adapter.beginSession("s1");
  const result = adapter.accept(source);
  assert.equal(result.accepted, true);
  assert.equal(result.duplicate, false);
  assert.notEqual(result.view, source);
  assert.notEqual(result.view.payload, source.payload);
  assert.ok(Object.isFrozen(result.view));
  assert.ok(Object.isFrozen(result.view.payload));
  assert.ok(Object.isFrozen(result.view.payload.nested));
  assert.throws(() => { result.view.payload.nested[0] = 99; }, TypeError);
  source.payload.nested[0] = 99;
  assert.equal(adapter.acceptedView.payload.nested[0], 1);
});

test("adapter treats same revision and same verified digest as idempotent duplicate", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  const first = adapter.accept(view("s1", 4, "same"));
  const duplicate = adapter.accept(view("s1", 4, "same"));
  assert.equal(first.accepted, true);
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.view, first.view);
}); 

test("same-session begin is idempotent and preserves accepted View and revision", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  const first = adapter.accept(view("s1", 50, "h50"));
  assert.equal(first.accepted, true);

  adapter.beginSession("s1");

  assert.equal(adapter.activeSession, "s1");
  assert.equal(adapter.acceptedView, first.view);
  assert.equal(adapter.lastAcceptedRevision, 50);
  const duplicate = adapter.accept(view("s1", 50, "h50"));
  assert.equal(duplicate.accepted, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.view, first.view);
});

test("adapter rejects comparator results outside the exact -1/0/1 contract", () => {
  for (const invalidOrder of [-2, 2, NaN, undefined, "-1"]) {
    const adapter = makeAdapter(undefined, undefined, () => invalidOrder);
    adapter.beginSession("s1");
    const first = adapter.accept(view("s1", 1, "h1"));
    assert.equal(first.accepted, true);

    const rejected = adapter.accept(view("s1", 2, "h2"));
    assert.equal(rejected.code, "INVALID_REVISION_COMPARISON");
    assert.equal(adapter.acceptedView, first.view);
    assert.equal(adapter.lastAcceptedRevision, 1);
  }
});

test("adapter rejects same revision with a different digest without changing accepted view", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  const first = adapter.accept(view("s1", 4, "digest-a"));
  const conflict = adapter.accept(view("s1", 4, "digest-b"));
  assert.equal(conflict.code, "REVISION_CONFLICT");
  assert.equal(adapter.acceptedView, first.view);
  assert.equal(adapter.lastAcceptedRevision, 4);
});

test("adapter rejects stale and out-of-order revisions without partial application", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  const newest = adapter.accept(view("s1", 8, "h8"));
  const stale = adapter.accept(view("s1", 7, "h7"));
  assert.equal(stale.code, "STALE_VIEW");
  assert.equal(adapter.acceptedView, newest.view);
  assert.equal(adapter.lastAcceptedRevision, 8);
});

test("adapter rejects another session even when its revision is higher", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  const first = adapter.accept(view("s1", 2, "h2"));
  const other = adapter.accept(view("s2", 999, "h999"));
  assert.equal(other.code, "SESSION_MISMATCH");
  assert.equal(adapter.acceptedView, first.view);
});

test("adapter requires committed eligibility and a verifiable view digest", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  assert.equal(adapter.accept(view("s1", 1, "h1", { testCommitted: false })).code, "VIEW_NOT_COMMITTED");
  assert.equal(adapter.accept(view("s1", 1, "")).code, "VIEW_DIGEST_MISSING");
});

test("adapter rejects digest mismatch and preserves prior accepted state", () => {
  const adapter = makeAdapter(undefined, () => false);
  adapter.beginSession("s1");
  const first = adapter.accept(view("s1", 1, "h1"));
  assert.equal(first.code, "VIEW_DIGEST_MISMATCH");
  assert.equal(adapter.acceptedView, null);
  assert.equal(adapter.lastAcceptedRevision, null);
});

test("session transition is explicit and resets the prior revision sequence", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  adapter.accept(view("s1", 50, "h50"));
  adapter.beginSession("s2");
  assert.equal(adapter.acceptedView, null);
  assert.equal(adapter.lastAcceptedRevision, null);
  assert.equal(adapter.accept(view("s2", 1, "h1")).accepted, true);
});

test("adapter rejects malformed views and reports rejection without throwing", () => {
  const rejected = [];
  const adapter = makeAdapter(result => rejected.push(result.code));
  adapter.beginSession("s1");
  assert.equal(adapter.accept(null).code, "INVALID_VIEW_OBJECT");
  assert.equal(adapter.accept(view("s1", null, "h")).code, "REVISION_MISSING");
  assert.deepEqual(rejected, ["INVALID_VIEW_OBJECT", "REVISION_MISSING"]);
});

test("synthetic DB fixture preserves structurally valid Unknown pour mass without coercion", () => {
  const adapter = makeAdapter();
  adapter.beginSession("session-test-A-001");
  const unknownMass = Object.freeze({
    value: null,
    status: "unknown",
    provenance: "fixture-unknown-source",
  });
  const source = view("session-test-A-001", 1, "digest-A1", {
    pourEvents: [
      { eventId: "event-A", sequence: 1, water: { addedG: { value: 60, status: "known" } } },
      { eventId: "event-B", sequence: 2, water: { addedG: unknownMass } },
      { eventId: "event-C", sequence: 3, water: { addedG: { value: 180, status: "known" } } },
    ],
  });

  const result = adapter.accept(source);
  assert.equal(result.accepted, true);
  const retained = result.view.pourEvents[1].water.addedG;
  assert.equal(retained.value, null);
  assert.equal(retained.status, "unknown");
  assert.equal(retained.provenance, "fixture-unknown-source");
  assert.notEqual(retained.value, 0);
  assert.notEqual(retained.value, 60);
  assert.notEqual(retained.value, 180);
  assert.ok(Object.isFrozen(retained));
});

test("synthetic DB fixture blocks Preview and structurally invalid event candidates", () => {
  const adapter = makeAdapter();
  adapter.beginSession("session-test-A-001");
  const first = adapter.accept(view("session-test-A-001", 1, "digest-A1"));
  assert.equal(first.accepted, true);

  const preview = adapter.accept(view("session-test-A-001", 2, "digest-A2", {
    testPreview: true,
  }));
  assert.equal(preview.code, "VIEW_NOT_COMMITTED");
  assert.equal(adapter.acceptedView, first.view);
  assert.equal(adapter.lastAcceptedRevision, 1);

  const invalidStructure = adapter.accept(view("session-test-A-001", 2, "digest-A3", {
    testStructureValid: false,
  }));
  assert.equal(invalidStructure.code, "VIEW_NOT_COMMITTED");
  assert.equal(adapter.acceptedView, first.view);
  assert.equal(adapter.lastAcceptedRevision, 1);
});

test("session teardown clears the accepted view and rejects late deliveries", () => {
  const adapter = makeAdapter();
  adapter.beginSession("session-test-A-001");

  const accepted = adapter.accept(view("session-test-A-001", 1, "digest-A1"));
  assert.equal(accepted.accepted, true);
  assert.equal(adapter.acceptedView, accepted.view);
  assert.equal(adapter.lastAcceptedRevision, 1);

  adapter.clearSession();

  assert.equal(adapter.activeSession, null);
  assert.equal(adapter.acceptedView, null);
  assert.equal(adapter.lastAcceptedRevision, null);
  assert.equal(
    adapter.accept(view("session-test-A-001", 2, "digest-A2")).code,
    "NO_ACTIVE_SESSION",
    "late callbacks from a torn-down session must not repopulate the adapter"
  );

  // Teardown is idempotent and a new session starts with an empty revision sequence.
  adapter.clearSession();
  adapter.beginSession("session-test-B-001");
  const nextSession = adapter.accept(view("session-test-B-001", 1, "digest-B1"));
  assert.equal(nextSession.accepted, true);

  const stalePreviousSession = adapter.accept(view("session-test-A-001", 999, "digest-A999"));
  assert.equal(stalePreviousSession.code, "SESSION_MISMATCH");
  assert.equal(adapter.acceptedView, nextSession.view);
  assert.equal(adapter.lastAcceptedRevision, 1);
});
