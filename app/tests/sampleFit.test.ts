import test from "node:test";
import assert from "node:assert/strict";
import { isLowercase, sampleSize } from "../src/components/glyphEditor/sampleFit.ts";

const ratios = { cap: 0.7, x: 0.5 };

test("capitals and digits reach the cap height, lowercase the x-height", () => {
  const m = { ascent: 800, xHeight: 500, capHeight: 700 };
  assert.equal(sampleSize("A", m, ratios) * ratios.cap, 700);
  assert.equal(sampleSize("7", m, ratios) * ratios.cap, 700);
  assert.equal(sampleSize("a", m, ratios) * ratios.x, 500);
});

test("a font without cap height or x-height falls back to its ascender", () => {
  const m = { ascent: 1000, xHeight: null, capHeight: 0 };
  assert.equal(Math.round(sampleSize("H", m, ratios) * ratios.cap), 700);
  assert.equal(Math.round(sampleSize("n", m, ratios) * ratios.x), 490);
});

test("only letters with a capital form count as lowercase", () => {
  assert.ok(isLowercase("g"));
  assert.ok(!isLowercase("G"));
  assert.ok(!isLowercase("4"));
  assert.ok(!isLowercase("\u3042"));
});
