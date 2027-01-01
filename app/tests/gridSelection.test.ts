import assert from "node:assert/strict";
import test from "node:test";
import { clickSelect, dragSelect, invertIn, NO_SELECTION, pickNames, prune, range, stepTo, trackFormer } from "../src/gridSelection.ts";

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

test("pickNames keeps grid order and makes the first one primary", () => {
  assert.deepEqual(pickNames(order, ["D", "B", "gone"]), { selection: ["B", "D"], primary: "B", anchor: "B" });
  assert.deepEqual(pickNames(order, []), NO_SELECTION);
});

test("invertIn selects what was not selected", () => {
  assert.deepEqual(invertIn(order, { selection: ["A", "C"], primary: "C", anchor: "A" }).selection, ["B", "D", "E"]);
  assert.deepEqual(invertIn(order, NO_SELECTION).selection, order);
  assert.deepEqual(invertIn(order, pickNames(order, order)), NO_SELECTION);
});

test("stepTo skips glyphs that do not qualify and wraps round", () => {
  const defined = (n: string) => n !== "B" && n !== "C";
  assert.equal(stepTo(order, "A", 1, defined), "D");
  assert.equal(stepTo(order, "D", -1, defined), "A");
  assert.equal(stepTo(order, "E", 1, defined), "A");
  assert.equal(stepTo(order, null, 1, defined), "A");
  assert.equal(stepTo(order, null, -1, defined), "E");
  assert.equal(stepTo(order, "A", 1, (n) => n === "A"), "A");
  assert.equal(stepTo(order, "A", 1, () => false), null);
});

test("trackFormer remembers the glyph shown before", () => {
  let t = { current: null as string | null, former: null as string | null };
  t = trackFormer(t, "A");
  assert.deepEqual(t, { current: "A", former: null });
  t = trackFormer(t, "A");
  t = trackFormer(t, null); // back in the grid with nothing (or several) selected: still A
  assert.deepEqual(t, { current: "A", former: null });
  t = trackFormer(t, "B");
  assert.deepEqual(t, { current: "B", former: "A" });
  t = trackFormer(t, "A");
  assert.deepEqual(t, { current: "A", former: "B" });
});
