import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { bendSegment } from "../src/editor/geometry.ts";

const square = (): Contour[] => [{ closed: true, points: [
  { x: 0, y: 0, type: "line" }, { x: 0, y: 300, type: "line" }, { x: 300, y: 300, type: "line" }, { x: 300, y: 0, type: "line" },
] }];

const at = (p0: { x: number; y: number }, p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }, t: number) => {
  const u = 1 - t;
  return { x: u ** 3 * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t ** 3 * p3.x, y: u ** 3 * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t ** 3 * p3.y };
};

test("dragging the middle of a square's side bends it into a curve through the pointer", () => {
  // The top side ends at node 2, (300,300); drag its middle up by 60.
  const out = bendSegment(square(), 0, 2, 0.5, 0, 60)[0].points;
  assert.equal(out.length, 6);
  const [a, h1, h2, b] = out.slice(1, 5);
  assert.deepEqual([a.x, a.y, b.x, b.y], [0, 300, 300, 300], "the corners stay put");
  assert.equal(b.type, "curve");
  const mid = at(a, h1, h2, b, 0.5);
  assert.ok(Math.abs(mid.x - 150) <= 1 && Math.abs(mid.y - 360) <= 1, `middle at ${mid.x},${mid.y}`);
  assert.ok(h1.y === h2.y, "a grab in the middle bends both handles alike");
});

test("a grab near one end moves mostly that end's handle", () => {
  const out = bendSegment(square(), 0, 2, 0.2, 0, 40)[0].points;
  const [a, h1, h2] = out.slice(1, 4);
  assert.ok(h1.y - a.y > h2.y - a.y, "the first handle takes more of the move");
});

test("bending leaves the other contours and segments alone", () => {
  const base = square();
  const out = bendSegment(base, 0, 2, 0.5, 0, 60);
  assert.deepEqual(base, square(), "the input is not changed");
  assert.deepEqual(out[0].points[0], base[0].points[0]);
  assert.deepEqual(out[0].points.at(-1), base[0].points.at(-1));
});

test("a segment's points are its two ends and the handles between them", async () => {
  const { segmentPoints } = await import("../src/editor/geometry.ts");
  const bent = bendSegment(square(), 0, 2, 0.5, 0, 60)[0];
  assert.deepEqual(segmentPoints(bent, 2), [1, 2, 3, 4], "the bent top side: corner, two handles, corner");
  assert.deepEqual(segmentPoints(square()[0], 0), [3, 0], "the closing side runs from the last point back to the first");
});
