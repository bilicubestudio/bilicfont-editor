// Snapping to guides, metric lines and other points. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { snapPoint, snapTargets } from "../src/editor/snap.ts";
import { key, rectangleContour } from "../src/editor/geometry.ts";

const scale = 1; // 1 font unit = 1 pixel, so the tolerance reads in units

test("snapPoint pulls each axis to the nearest target within the tolerance", () => {
  const targets = { xs: [0, 100], ys: [0, 500, 700] };
  assert.deepEqual(snapPoint({ x: 97, y: 503 }, targets, 6, scale), { x: 100, y: 500, snapX: 100, snapY: 500 });
  assert.deepEqual(snapPoint({ x: 50, y: 510 }, targets, 6, scale), { x: 50, y: 510, snapX: null, snapY: null });
  // The tolerance is in screen pixels: zoomed out, it reaches further in font units.
  assert.equal(snapPoint({ x: 90, y: 0 }, targets, 6, 2).snapX, null); // zoomed in: 3 units
  assert.equal(snapPoint({ x: 90, y: 0 }, targets, 6, 0.1).snapX, 100);
});

test("snapTargets gathers guides, metrics, sidebearings and points that are not moving", () => {
  const box = rectangleContour(10, 20, 110, 220);
  const t = snapTargets({
    contours: [box],
    moving: new Set([key(0, 0)]), // (10, 20) moves; the other corners stay
    guides: [{ x: 0, y: 300, angle: 0 }, { x: 250, y: 0, angle: 90 }, { x: 5, y: 5, angle: 45 }],
    metrics: [0, 500, 700, 800, -200],
    width: 600,
  });
  assert.deepEqual([...t.xs].sort((a, b) => a - b), [0, 10, 110, 250, 600]);
  assert.deepEqual([...t.ys].sort((a, b) => a - b), [-200, 0, 20, 220, 300, 500, 700, 800]);
});

test("snapBoxToLines pulls a box edge or its centre onto a guide", async () => {
  const { snapBoxToLines } = await import("../src/editor/snap.ts");
  const t = { xs: [0, 277], ys: [0, 500] };
  // box 100..200 wide; moved by 79 its right edge is at 279, near the guide at 277
  const r = snapBoxToLines([100, 0, 200, 100], 79, 0, t, 6, 1);
  assert.deepEqual([r.dx, r.snapX, r.snapY], [77, 277, 0]);
  // the centre of the box meets a guide too
  const c = snapBoxToLines([100, 0, 200, 100], 129, 405, t, 6, 1);
  assert.deepEqual([c.dx, c.snapX, c.dy, c.snapY], [127, 277, 400, 500]);
  // out of reach: untouched
  const n = snapBoxToLines([100, 0, 200, 100], 40, 40, t, 6, 1);
  assert.deepEqual([n.dx, n.dy, n.snapX, n.snapY], [40, 40, null, null]);
});
