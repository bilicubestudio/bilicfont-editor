import assert from "node:assert/strict";
import test from "node:test";
import { clickSelect, dragSelect, NO_SELECTION, prune, range } from "../src/gridSelection.ts";

const order = ["A", "B", "C", "D", "E"];

test("range follows grid order either way", () => {
  assert.deepEqual(range(order, "B", "D"), ["B", "C", "D"]);
  assert.deepEqual(range(order, "D", "B"), ["B", "C", "D"]);
  assert.deepEqual(range(order, "Z", "B"), ["B"]); // anchor filtered out of view
});

test("plain, Ctrl and Shift clicks", () => {
  let s = clickSelect(order, NO_SELECTION, "B", {});
  assert.deepEqual(s, { selection: ["B"], primary: "B", anchor: "B" });
  s = clickSelect(order, s, "D", { shift: true });
  assert.deepEqual(s.selection, ["B", "C", "D"]);
  assert.equal(s.primary, "D");
  s = clickSelect(order, s, "A", { shift: true }); // the range re-pivots on the same anchor
  assert.deepEqual(s.selection, ["A", "B"]);
  s = clickSelect(order, s, "E", { ctrl: true });
  assert.deepEqual(s.selection, ["A", "B", "E"]);
  assert.equal(s.primary, "E");
  s = clickSelect(order, s, "E", { ctrl: true }); // toggles off; primary falls back
  assert.deepEqual(s.selection, ["A", "B"]);
  assert.equal(s.primary, "B");
  s = clickSelect(order, s, "D", { ctrl: true, shift: true }); // adds the run from the anchor (E)
  assert.deepEqual(s.selection, ["A", "B", "D", "E"]);
});

test("drag selects a run, Ctrl keeps what was there", () => {
  const before = clickSelect(order, NO_SELECTION, "A", {});
  assert.deepEqual(dragSelect(order, before, "C", "E", false).selection, ["C", "D", "E"]);
  assert.deepEqual(dragSelect(order, before, "C", "D", true).selection, ["A", "C", "D"]);
});

test("prune drops glyphs that are gone", () => {
  const s = { selection: ["A", "C", "D"], primary: "D", anchor: "A" };
  assert.deepEqual(prune(s, (n) => n !== "D" && n !== "A"), { selection: ["C"], primary: "C", anchor: "C" });
});
