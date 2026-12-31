import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_SELECTION, selectionAfterAdding } from "../src/gridSelection.ts";

test("glyphs added to a font that had none are not selected", () => {
  assert.deepEqual(selectionAfterAdding(0, ["space", "exclam", "A"]), NO_SELECTION);
});

test("glyphs added to a font that had some are selected, the first as primary", () => {
  assert.deepEqual(selectionAfterAdding(95, ["Agrave", "Aacute"]), { selection: ["Agrave", "Aacute"], primary: "Agrave", anchor: "Agrave" });
});

test("nothing added leaves the selection alone", () => {
  assert.equal(selectionAfterAdding(95, []), null);
  assert.equal(selectionAfterAdding(0, []), null);
});
