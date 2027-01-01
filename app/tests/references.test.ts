import { test } from "node:test";
import assert from "node:assert/strict";
import { duplicateReport, some } from "../src/referenceText.ts";

test("menu labels name one glyph or count them", () => {
  assert.equal(some(["A"]), "A");
  assert.equal(some(["A", "B"]), "2 glyphs");
});

test("the Build duplicate report names what was built and skipped", () => {
  assert.equal(
    duplicateReport({ built: [{ glyph: "uni2126", unicode: 0x2126, component: "Omega" }], skipped: [{ glyph: "A", why: "not a duplicate character" }] }),
    "Built 1 glyph as a component of the original: uni2126 (U+2126) from Omega. Skipped A (not a duplicate character).",
  );
  assert.match(duplicateReport({ built: [], skipped: [] }), /^Nothing to build/);
});
