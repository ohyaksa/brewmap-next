import test from "node:test";
import assert from "node:assert/strict";
import { createImmutableRecordPolicy, DATA_ERROR_CODES } from "../src/index.js";

test("classifies RecipeVersion and committed BrewInputSnapshot through supplied canonical predicates", () => {
  const isImmutable = createImmutableRecordPolicy({
    isRecipeVersion: (record) => record.kind === "recipe-version",
    isCommittedBrewInputSnapshot: (record) => record.kind === "input-snapshot" && record.committed === true
  });
  assert.equal(isImmutable({ kind: "recipe-version" }), true);
  assert.equal(isImmutable({ kind: "input-snapshot", committed: true }), true);
  assert.equal(isImmutable({ kind: "input-snapshot", committed: false }), false);
  assert.equal(isImmutable({ kind: "draft" }), false);
});

test("requires explicit approved predicates", () => {
  assert.throws(() => createImmutableRecordPolicy({}), { code: DATA_ERROR_CODES.ADAPTER_CONTRACT_INVALID });
});
