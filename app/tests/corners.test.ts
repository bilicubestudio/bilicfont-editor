// Round corners and Ink trap. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inkTraps, roundCorners } from "../src/editor/corners.ts";
import { contourKeys, isOn, key, outlineBounds, rectangleContour } from "../src/editor/geometry.ts";
import type { Contour } from "../src/engine.ts";

const ons = (c: Contour) => c.points.filter(isOn).map((p) => [p.x, p.y]);

// An L, clockwise in y-up, with one inner corner at (40, 40) (point 3).
const ell = (): Contour => ({
  closed: true,
  points: [[0, 0], [0, 200], [40, 200], [40, 40], [150, 40], [150, 0]].map(([x, y]) => ({ x, y, type: "line" as const })),
});

test("rounding all four corners of a square", () => {
  const sq = [rectangleContour(0, 0, 200, 100)];
  const { contours, changed } = roundCorners(sq, contourKeys(sq, [0]), 20);
  assert.equal(changed, 4);
  const c = contours[0];
  assert.equal(c.points.filter(isOn).length, 8);
  assert.deepEqual(outlineBounds(contours), [0, 0, 200, 100]);
  // The corner at (0, 0), coming from (200, 0): the arc runs from (20, 0) to (0, 20), handles 20 - 0.5523 x 20 = 9.
  assert.deepEqual(c.points.slice(0, 4).map((p) => [p.x, p.y]), [[20, 0], [9, 0], [0, 9], [0, 20]]);
  assert.ok(c.points.filter(isOn).every((p) => p.smooth));
});

test("rounding only the selected corner, at any angle", () => {
  const tri: Contour = { closed: true, points: [[0, 0], [100, 173], [200, 0]].map(([x, y]) => ({ x, y, type: "line" as const })) };
  const { contours, changed } = roundCorners([tri], new Set([key(0, 1)]), 30);
  assert.equal(changed, 1);
  const pts = contours[0].points;
  assert.equal(pts.filter(isOn).length, 4);
  // A 60-degree corner turns 120 degrees: handles (4/3)tan(30)·r with r = 30/tan(60), about 13.3.
  const hs = pts.filter((p) => !isOn(p));
  const top = pts.filter(isOn).filter((p) => p.y > 100);
  assert.equal(top.length, 2);
  const h = Math.hypot(hs[0].x - top[0].x, hs[0].y - top[0].y);
  assert.ok(Math.abs(h - 13.3) < 1.5, `${h}`);
});

test("a corner next to a curve: the curve is split", () => {
  const d: Contour = { closed: true, points: [
    { x: 0, y: 0, type: "line" }, { x: 0, y: 200, type: "line" }, { x: 110, y: 200 }, { x: 200, y: 110 }, { x: 200, y: 0, type: "curve" },
  ] };
  const { contours, changed } = roundCorners([d], new Set([key(0, 1)]), 30);
  assert.equal(changed, 1);
  const [x0, y0, x1, y1] = outlineBounds(contours)!;
  assert.deepEqual([x0, y0, x1], [0, 0, 200]);
  assert.ok(y1 > 197 && y1 <= 200); // the cut on the curve sits just below where it starts
  assert.equal(contours[0].points.filter(isOn).length, 4); // three points, the corner now two
  assert.equal(contours[0].points.filter((p) => !isOn(p)).length, 4); // the arc's two handles and the shortened curve's
});

test("smooth points and nothing selected are left alone", () => {
  const sq = [rectangleContour(0, 0, 200, 100)];
  sq[0].points[0].smooth = true;
  assert.equal(roundCorners(sq, new Set([key(0, 0)]), 20).changed, 0);
  assert.equal(roundCorners(sq, new Set(), 20).changed, 0);
});

test("ink trap: inner corners only, cut into the shape", () => {
  const { contours, changed } = inkTraps([ell()], contourKeys([ell()], [0]), 10, 15);
  assert.equal(changed, 1); // the five outer corners are skipped
  assert.deepEqual(ons(contours[0]), [[0, 0], [0, 200], [40, 200], [40, 50], [29, 29], [50, 40], [150, 40], [150, 0]]);
  // The notch tip lies inside the L's corner block (0..40, 0..40), toward the filled side.
  assert.equal(outlineBounds(contours)!.join(), "0,0,150,200");
});
