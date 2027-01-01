import { test } from "node:test";
import assert from "node:assert/strict";
import { fillOriented, flattenOutline, reverseContour } from "../src/editor/geometry.ts";
import type { Contour } from "../src/engine.ts";

const box = (x0: number, y0: number, x1: number, y1: number): Contour => ({
  closed: true,
  points: [
    { x: x0, y: y0, type: "line" }, { x: x1, y: y0, type: "line" },
    { x: x1, y: y1, type: "line" }, { x: x0, y: y1, type: "line" },
  ],
});
const sign = (c: Contour) => {
  const r = flattenOutline(c, 8);
  return Math.sign(r.reduce((a, p, i) => a + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0));
};

test("overlapping shapes drawn opposite ways both fill", () => {
  const [a, b] = fillOriented([box(0, 0, 100, 100), reverseContour(box(50, 50, 150, 150))]);
  assert.equal(sign(a), sign(b));
});

test("a shape inside another keeps its way relative to it: the other way a hole, the same way filled", () => {
  // As in Illustrator: the counter of an O is drawn the other way; a shape laid over another the same way adds to it.
  const [o, hole, dot] = fillOriented([box(0, 0, 300, 300), reverseContour(box(50, 50, 250, 250)), box(100, 100, 200, 200)]);
  assert.notEqual(sign(o), sign(hole));
  assert.equal(sign(o), sign(dot));
  const [a, over] = fillOriented([box(0, 0, 300, 300), box(50, 50, 250, 250)]);
  assert.equal(sign(a), sign(over));
});

test("an object drawn counter-clockwise turns with everything inside it", () => {
  // A whole O drawn the other way round still fills with its counter open.
  const [o, hole] = fillOriented([reverseContour(box(0, 0, 300, 300)), box(50, 50, 250, 250)]);
  assert.equal(sign(o), -1); // clockwise, y up
  assert.notEqual(sign(o), sign(hole));
});
