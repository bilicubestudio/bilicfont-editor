// Glyph preview's key: it must not clash with redo (Ctrl+Y) or with any other binding. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ILLUSTRATOR } from "../src/editor/keymap.ts";

test("Preview has a key of its own, and Ctrl+Y stays free for redo", () => {
  assert.deepEqual(ILLUSTRATOR["view.preview"], ["`"]);
  const all = Object.values(ILLUSTRATOR).flat();
  assert.equal(all.filter((k) => k === "`").length, 1);
  assert.ok(!all.includes("Ctrl+y"));
});
