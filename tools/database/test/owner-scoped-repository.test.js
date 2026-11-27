import test from "node:test";
import assert from "node:assert/strict";
import { createOwnerScopedRepository, DATA_ERROR_CODES } from "../src/index.js";

function fixture() {
  const rows = new Map([
    ["a1", { id: "a1", ownerUserId: "owner-a", value: "A" }],
    ["b1", { id: "b1", ownerUserId: "owner-b", value: "B" }]
  ]);
  const adapter = {
    async create(record) { const saved = { id: `new-${rows.size}`, ...record }; rows.set(saved.id, saved); return saved; },
    async getById(id) { return rows.get(id) ?? null; },
    async listByOwnerUserId(ownerUserId) { return [...rows.values()].filter((row) => row.ownerUserId === ownerUserId); },
    async updateById(id, patch) { const saved = { ...rows.get(id), ...patch }; rows.set(id, saved); return saved; },
    async deleteById(id) { return rows.delete(id); }
  };
  const repo = createOwnerScopedRepository({
    adapter,
    resolveContext: async (authUid) => ({ authUid, ownerUserId: authUid === "uid-a" ? "owner-a" : "owner-b" }),
    isImmutable: (record) => record.immutable === true,
    canDelete: (record) => record.deletable === true
  });
  return { repo, rows };
}

test("owner override error code is explicitly defined", () => {
  assert.equal(DATA_ERROR_CODES.OWNER_OVERRIDE_REJECTED, "OWNER_OVERRIDE_REJECTED");
});

test("create assigns owner from trusted context", async () => {
  const { repo } = fixture();
  const record = await repo.create({ authUid: "uid-a", record: { value: "new" } });
  assert.equal(record.ownerUserId, "owner-a");
});

test("rejects client owner override", async () => {
  const { repo } = fixture();
  await assert.rejects(
    () => repo.create({ authUid: "uid-a", record: { ownerUserId: "owner-b" } }),
    { code: DATA_ERROR_CODES.OWNER_OVERRIDE_REJECTED }
  );
});

test("rejects legacy snake-case owner override before adapter write", async () => {
  const { repo } = fixture();
  await assert.rejects(
    () => repo.create({ authUid: "uid-a", record: { owner_user_id: "owner-b" } }),
    { code: DATA_ERROR_CODES.OWNER_OVERRIDE_REJECTED }
  );
});

test("conceals foreign records on direct read and update", async () => {
  const { repo } = fixture();
  assert.equal(await repo.getById({ authUid: "uid-a", id: "b1" }), null);
  assert.equal(await repo.update({ authUid: "uid-a", id: "b1", patch: { value: "changed" } }), null);
});

test("checks all rows returned by owner-list adapter", async () => {
  const { rows } = fixture();
  const mixed = createOwnerScopedRepository({
    adapter: {
      create: async () => null,
      getById: async () => null,
      listByOwnerUserId: async () => [rows.get("a1"), rows.get("b1")],
      updateById: async () => null,
      deleteById: async () => false
    },
    resolveContext: async () => ({ ownerUserId: "owner-a" })
  });
  await assert.rejects(
    () => mixed.list({ authUid: "uid-a" }),
    { code: DATA_ERROR_CODES.OWNER_SCOPE_VIOLATION }
  );
});

test("rejects immutable records and owner/id patch attempts", async () => {
  const { repo, rows } = fixture();
  rows.set("a2", { id: "a2", ownerUserId: "owner-a", immutable: true });
  await assert.rejects(
    () => repo.update({ authUid: "uid-a", id: "a2", patch: { value: "x" } }),
    { code: DATA_ERROR_CODES.IMMUTABLE_RECORD }
  );
  await assert.rejects(
    () => repo.update({ authUid: "uid-a", id: "a1", patch: { ownerUserId: "owner-b" } }),
    { code: DATA_ERROR_CODES.IMMUTABLE_FIELD }
  );
  await assert.rejects(
    () => repo.update({ authUid: "uid-a", id: "a1", patch: { id: "a2" } }),
    { code: DATA_ERROR_CODES.IMMUTABLE_FIELD }
  );
});

test("deletion is denied by default and allowed only by explicit predicate", async () => {
  const { repo } = fixture();
  await assert.rejects(
    () => repo.delete({ authUid: "uid-a", id: "a1" }),
    { code: DATA_ERROR_CODES.DELETE_NOT_ALLOWED }
  );
});


test("passes trusted owner context to persistence update and delete operations", async () => {
  const calls = [];
  const adapter = {
    async create(record) { return record; },
    async getById() { return { id: "a1", ownerUserId: "owner-a", deletable: true }; },
    async listByOwnerUserId() { return []; },
    async updateById(id, patch, scope) {
      calls.push(["update", id, patch, { ownerUserId: scope.ownerUserId, hasAssertMutable: typeof scope.assertMutable === "function" }]);
      return { id, ownerUserId: scope.ownerUserId, ...patch };
    },
    async deleteById(id, scope) {
      calls.push(["delete", id, { ownerUserId: scope.ownerUserId, hasAssertDeletable: typeof scope.assertDeletable === "function" }]);
      return true;
    }
  };
  const repo = createOwnerScopedRepository({
    adapter,
    resolveContext: async () => ({ ownerUserId: "owner-a" }),
    canDelete: () => true
  });
  await repo.update({ authUid: "uid-a", id: "a1", patch: { value: "updated" } });
  await repo.delete({ authUid: "uid-a", id: "a1" });
  assert.deepEqual(calls, [
    ["update", "a1", { value: "updated" }, { ownerUserId: "owner-a", hasAssertMutable: true }],
    ["delete", "a1", { ownerUserId: "owner-a", hasAssertDeletable: true }]
  ]);
});
