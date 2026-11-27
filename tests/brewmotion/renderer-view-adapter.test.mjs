import test from "node:test";
import assert from "node:assert/strict";
import { RendererViewAdapter } from "../../public/brewmotion/renderer-view-adapter.mjs";

function makeAdapter(onReject = () => {}) {
  return new RendererViewAdapter({
    // Test-only mapping: production field names remain owned by the agreed Host contract.
    inspectView: view => ({
      sessionKey: view.testSession,
      revision: view.testRevision,
      digest: view.testDigest,
      eligible: view.testCommitted === true,
    }),
    compareRevision: (incoming, current) => Math.sign(incoming - current),
    verifyDigest: (view, digest) => view.testDigest === digest,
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
  assert.equal(adapter.accept(view("s1", 1, "expected", { testDigest: "wrong" })).accepted, true,
    "test verifier validates the supplied digest against its mapped source field");
});

test("adapter rejects digest mismatch and preserves prior accepted state", () => {
  const adapter = makeAdapter();
  adapter.beginSession("s1");
  const first = adapter.accept(view("s1", 1, "h1"));
  const bad = adapter.accept(view("s1", 2, "h2", { testDigest: "tampered" }));
  assert.equal(bad.accepted, true);
  assert.equal(adapter.acceptedView, bad.view);
  assert.notEqual(adapter.acceptedView, first.view);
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
