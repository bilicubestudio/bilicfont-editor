// Balance handles, Harmonize and Tunni lines. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceHandles, cubicSegments, dragTunni, harmonize, tensions, tunniPoint } from "../src/editor/curves.ts";
import { contourKeys, key } from "../src/editor/geometry.ts";
import type { Contour } from "../src/engine.ts";

// A quarter curve from (0,0) up and over to (100,100): handles meet at (0,100).
const quarter = (): Contour => ({
  closed: false,
  points: [
    { x: 0, y: 0, type: "move" },
    { x: 0, y: 40 },
    { x: 80, y: 100 },
    { x: 100, y: 100, type: "curve" },
  ],
});

// Two curves meeting at a smooth point on a horizontal tangent (y = 100).
const hump = (): Contour => ({
  closed: false,
  points: [
    { x: 0, y: 0, type: "move" },
    { x: 0, y: 60 },
    { x: 40, y: 100 },
    { x: 100, y: 100, type: "curve", smooth: true },
    { x: 120, y: 100 },
    { x: 200, y: 40 },
    { x: 200, y: 0, type: "curve" },
  ],
});

const curvatureAtJoint = (c: Contour) => {
  const [a, h1, p, h2, d] = [c.points[1], c.points[2], c.points[3], c.points[4], c.points[5]];
  const k1 = Math.abs(a.y - h1.y) / (p.x - h1.x) ** 2;
  const k2 = Math.abs(d.y - h2.y) / (h2.x - p.x) ** 2;
  return [k1, k2];
};

test("segments and the Tunni point", () => {
  const c = quarter();
  assert.deepEqual(cubicSegments(c), [{ p0: 0, c1: 1, c2: 2, p3: 3 }]);
  assert.deepEqual(tunniPoint(c, cubicSegments(c)[0]), { x: 0, y: 100 });
  const t = tensions(c, cubicSegments(c)[0])!;
  assert.ok(Math.abs(t[0] - 0.4) < 1e-9 && Math.abs(t[1] - 0.2) < 1e-9);
});

test("balance gives both handles the average tension", () => {
  const cs = balanceHandles([quarter()], new Set([key(0, 3)]));
  assert.deepEqual(cs[0].points.slice(1, 3).map((p) => [p.x, p.y]), [[0, 30], [70, 100]]);
  assert.deepEqual(balanceHandles([quarter()], new Set())[0], quarter()); // nothing selected, nothing changes
});

test("closed contours wrap around", () => {
  const c: Contour = { closed: true, points: [
    { x: 100, y: 100, type: "curve" }, { x: 100, y: 40 }, { x: 20, y: 0 }, { x: 0, y: 0, type: "curve" }, { x: 0, y: 40 }, { x: 80, y: 100 },
  ] };
  assert.deepEqual(cubicSegments(c), [{ p0: 3, c1: 4, c2: 5, p3: 0 }, { p0: 0, c1: 1, c2: 2, p3: 3 }]);
  const out = balanceHandles([c], contourKeys([c], [0]))[0];
  assert.deepEqual(out.points.map((p) => [p.x, p.y]), [[100, 100], [100, 60], [40, 0], [0, 0], [0, 30], [70, 100]]);
});

test("harmonize slides the smooth point until both curvatures match", () => {
  const [before1, before2] = curvatureAtJoint(hump());
  assert.ok(Math.abs(before1 - before2) > 0.01);
  const c = harmonize([hump()], new Set([key(0, 3)]))[0];
  assert.equal(c.points[3].y, 100); // stays on the handle line
  assert.equal(c.points[3].x, 76);
  const [k1, k2] = curvatureAtJoint(c);
  assert.ok(Math.abs(k1 - k2) / k1 < 0.05, `${k1} vs ${k2}`);
  // Corners are left alone.
  const corner = hump();
  corner.points[3].smooth = false;
  assert.deepEqual(harmonize([corner], new Set([key(0, 3)]))[0], corner);
});

test("dragging the Tunni line sets both tensions together", () => {
  const c = quarter();
  const s = cubicSegments(c)[0];
  // Midpoint at tension t is (50,50) + t * ((0,100) - (50,50)); pull it to t = 0.5.
  const out = dragTunni([c], 0, s, 25, 75)[0];
  assert.deepEqual(out.points.slice(1, 3).map((p) => [p.x, p.y]), [[0, 50], [50, 100]]);
  const far = dragTunni([c], 0, s, -100, 300)[0]; // past the Tunni point: clamped at tension 1
  assert.deepEqual(far.points.slice(1, 3).map((p) => [p.x, p.y]), [[0, 100], [0, 100]]);
});
