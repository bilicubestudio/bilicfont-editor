import test from "node:test";
import assert from "node:assert/strict";
import { codepoint, gridCaption } from "../src/gridView.ts";

const A = { name: "A", unicode: 0x41 };
const alt = { name: "a.alt", unicode: null };

test("each label mode captions a glyph", () => {
  assert.deepEqual(gridCaption("character", A, "A", 3), ["A", ""]);
  assert.deepEqual(gridCaption("character", { name: "Aacute", unicode: 0xc1 }, "\u00c1", 3), ["\u00c1", "Aacute"]);
  assert.deepEqual(gridCaption("name", A, "A", 3), ["A", ""]);
  assert.deepEqual(gridCaption("unicode", A, "A", 3), ["U+0041", ""]);
  assert.deepEqual(gridCaption("index", A, "A", 3), ["3", "A"]);
});

test("a glyph without Unicode shows its name", () => {
  assert.deepEqual(gridCaption("character", alt, null, 9), ["", "a.alt"]);
  assert.deepEqual(gridCaption("unicode", alt, null, 9), ["a.alt", ""]);
  assert.equal(codepoint(0x1f600), "U+1F600");
});
