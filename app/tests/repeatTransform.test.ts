import assert from "node:assert/strict";
import test from "node:test";
import { contourKeys, IDENTITY, moveOffset, moveSelection, rectangleContour, repeatTransform, rotation } from "../src/editor/geometry.ts";

const square = () => [rectangleContour(0, 0, 100, 100)];
const all = () => contourKeys(square(), [0]);
const xs = (c: { points: { x: number }[] }) => c.points.map((p) => p.x).sort((a, b) => a - b);

test("a repeated move moves the selection by the same offset", () => {
  const moved = moveSelection(square(), all(), 30, -10);
  const off = moveOffset(square(), moved, all());
  assert.deepEqual(off, { dx: 30, dy: -10 });
  const r = repeatTransform(moved, all(), { m: IDENTITY, ox: 0, oy: 0, ...off, copy: false })!;
  assert.deepEqual(xs(r.contours[0]), [60, 60, 160, 160]);
});

test("a copying move steps and repeats: a new copy, selected, one more offset along", () => {
  const two = [rectangleContour(0, 0, 100, 100), rectangleContour(120, 0, 220, 100)];
  const r = repeatTransform(two, contourKeys(two, [1]), { m: IDENTITY, ox: 0, oy: 0, dx: 120, dy: 0, copy: true })!;
  assert.equal(r.contours.length, 3);
  assert.deepEqual(xs(r.contours[2]), [240, 240, 340, 340]);
  assert.deepEqual([...r.sel].every((k) => k.startsWith("2:")), true);
});

test("a rotation repeats around the same origin; nothing picked gives null", () => {
  const r = repeatTransform(square(), all(), { m: rotation(90), ox: 0, oy: 0, dx: 0, dy: 0, copy: false })!;
  assert.deepEqual(xs(r.contours[0]), [-100, -100, 0, 0]);
  assert.equal(repeatTransform(square(), new Set(), { m: IDENTITY, ox: 0, oy: 0, dx: 5, dy: 0, copy: false }), null);
});
