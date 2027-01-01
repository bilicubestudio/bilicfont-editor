import test from "node:test";
import assert from "node:assert/strict";
import { isLowercase, sampleSize, sampleSqueeze } from "../src/components/glyphEditor/sampleFit.ts";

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

test("a letter wider than the glyph is narrowed to fit between the guides, centred on its ink", () => {
  const { sx, dx } = sampleSqueeze(500, 800, 420, 380);
  assert.equal(sx, 500 / 800);
  const left = 250 + (dx - 420) * sx;
  const right = 250 + (dx + 380) * sx;
  assert.ok(left >= 0 && right <= 500);
  assert.equal(Math.round(left), 500 - Math.round(right));
});

test("a letter that fits, or a glyph without width, is left as it was", () => {
  assert.deepEqual(sampleSqueeze(500, 300, 140, 140), { sx: 1, dx: 0 });
  assert.deepEqual(sampleSqueeze(0, 300, 140, 140), { sx: 1, dx: 0 });
});

test("lopsided ink that pokes past a guide is centred without narrowing", () => {
  assert.deepEqual(sampleSqueeze(500, 480, 200, 270), { sx: 1, dx: -35 });
});
