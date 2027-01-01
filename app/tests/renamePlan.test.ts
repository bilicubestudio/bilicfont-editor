import assert from "node:assert/strict";
import test from "node:test";
import { renameAll } from "../src/glyphTabs.ts";
import { massName, planRename } from "../src/renamePlan.ts";

const none = { prefix: "", suffix: "", find: "", replace: "" };

test("massName adds a prefix and a suffix and replaces every match", () => {
  assert.equal(massName("a", { ...none, suffix: ".sc" }), "a.sc");
  assert.equal(massName("aacute", { ...none, prefix: "x_", find: "a", replace: "o" }), "x_oocute");
  assert.equal(massName("a.ss01", { ...none, find: ".ss01", replace: "" }), "a");
});

test("planRename finds clashes, taken names and bad names", () => {
  const all = ["a", "b", "a.sc", "c"];
  assert.deepEqual(planRename(["b", "c"], all, { ...none, suffix: ".sc" }), { pairs: [["b", "b.sc"], ["c", "c.sc"]], problem: null });
  assert.match(planRename(["a"], all, { ...none, suffix: ".sc" }).problem ?? "", /a glyph has that name/);
  assert.match(planRename(["a", "b"], all, { ...none, find: "b", replace: "a" }).problem ?? "", /has that name/);
  assert.match(planRename(["a", "c"], ["a", "c", "x"], { ...none, prefix: "z", find: "a", replace: "c" }).problem ?? "", /both be named zc/);
  assert.match(planRename(["a"], all, { ...none, prefix: "1" }).problem ?? "", /not a valid glyph name/);
  // a name freed by a glyph that is renamed too can be taken
  assert.equal(planRename(["a", "a.sc"], all, { ...none, suffix: ".sc" }).problem, null);
  assert.deepEqual(planRename(["a"], all, none).pairs, []);
});

test("renameAll swaps names at the same time", () => {
  assert.deepEqual(renameAll(["a", "b", "c"], new Map([["a", "b"], ["b", "a"]])), ["b", "a", "c"]);
});
