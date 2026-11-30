import test from "node:test";
import assert from "node:assert/strict";
import { parseLegacyCsv } from "../src/index.js";

test("parses quoted legacy CSV values without inferring domain mapping", () => {
  const rows = parseLegacyCsv('bean_name,note\n"Coffee, washed","sweet ""citrus"""\n');
  assert.deepEqual(rows, [{ bean_name: "Coffee, washed", note: 'sweet "citrus"' }]);
});
