import test from "node:test";
import assert from "node:assert/strict";
import { closeTab, openTab, renameTab, replaceTab } from "../src/glyphTabs.ts";

test("a new tab opens right of the active one; an open one is reused", () => {
  assert.deepEqual(openTab([], null, "a"), ["a"]);
  assert.deepEqual(openTab(["a", "b", "c"], "a", "x"), ["a", "x", "b", "c"]);
  assert.deepEqual(openTab(["a", "b"], "a", "b"), ["a", "b"]);
  assert.deepEqual(openTab(["a", "b"], null, "x"), ["a", "b", "x"]);
});

test("closing the active tab activates the one to its right, else left", () => {
  assert.deepEqual(closeTab(["a", "b", "c"], "b", "b"), { tabs: ["a", "c"], active: "c" });
  assert.deepEqual(closeTab(["a", "b", "c"], "c", "c"), { tabs: ["a", "b"], active: "b" });
  assert.deepEqual(closeTab(["a"], "a", "a"), { tabs: [], active: null });
  assert.deepEqual(closeTab(["a", "b"], "a", "b"), { tabs: ["a"], active: "a" });
});

test("next glyph replaces the active tab without duplicates", () => {
  assert.deepEqual(replaceTab(["a", "b", "c"], "b", "x"), ["a", "x", "c"]);
  assert.deepEqual(replaceTab(["a", "b", "c"], "b", "c"), ["a", "c"]);
  assert.deepEqual(replaceTab([], null, "a"), ["a"]);
});

test("renames follow and deleted glyphs drop out", () => {
  assert.deepEqual(renameTab(["a", "b"], "a", "a.alt"), ["a.alt", "b"]);
  assert.deepEqual(renameTab(["a", "b"], "a", null), ["b"]);
});
