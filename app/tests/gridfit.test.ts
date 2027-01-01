import assert from "node:assert/strict";
import { test } from "node:test";
import { bitmapRows, cellSize, contourSegments } from "../src/editor/gridfit.ts";

test("straight contours become lines", () => {
  const s = contourSegments([[0, 0, 1], [0, 5, 1], [3, 5, 1]]);
  assert.deepEqual(s.map((x) => x.k), ["M", "L", "L", "L", "Z"]);
});

test("two quadratic controls in a row meet at their midpoint", () => {
  const s = contourSegments([[0, 0, 1], [0, 4, 0], [4, 4, 0], [4, 0, 1]]);
  assert.deepEqual(s[1], { k: "Q", cx: 0, cy: 4, x: 2, y: 4 });
  assert.deepEqual(s[2], { k: "Q", cx: 4, cy: 4, x: 4, y: 0 });
});

test("cubic controls come in pairs", () => {
  const s = contourSegments([[0, 0, 1], [0, 3, 2], [3, 3, 2], [3, 0, 1]]);
  assert.equal(s[1].k, "C");
});

test("a contour of only controls starts between the first two", () => {
  const s = contourSegments([[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]]);
  assert.deepEqual(s[0], { k: "M", x: 1, y: 0 });
});

test("bitmap rows and cell sizes", () => {
  assert.deepEqual(bitmapRows(["00ff80"]), [[0, 255, 128]]);
  assert.equal(cellSize(12), 18);
  assert.equal(cellSize(200), 3);
});
