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

test("a shape wholly inside another is a counter, one inside that fills again", () => {
  const [o, hole, dot] = fillOriented([box(0, 0, 300, 300), box(50, 50, 250, 250), box(100, 100, 200, 200)]);
  assert.notEqual(sign(o), sign(hole));
  assert.equal(sign(o), sign(dot));
});
