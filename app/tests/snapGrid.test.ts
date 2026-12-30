import { test } from "node:test";
import assert from "node:assert/strict";
import { constrainMove, snapPoint, snapToGrid } from "../src/editor/snap.ts";

test("grid: free axes go to the nearest line, a target snap wins", () => {
  const free = snapPoint({ x: 23, y: -7 }, { xs: [], ys: [] }, 6, 1);
  assert.deepEqual(snapToGrid(free, 10), { x: 20, y: -10, snapX: null, snapY: null });
  const onGuide = snapPoint({ x: 23, y: 47 }, { xs: [], ys: [50] }, 6, 1);
  assert.deepEqual(snapToGrid(onGuide, 10), { x: 20, y: 50, snapX: null, snapY: 50 });
  assert.equal(snapToGrid(snapPoint({ x: 2, y: 3 }, { xs: [], ys: [] }, 6, 1), 10).x, 0); // never -0
  assert.deepEqual(snapToGrid(free, 0), free);
});

test("Shift move: held to 0, 45 or 90 degrees", () => {
  assert.deepEqual(constrainMove(100, 8), { dx: 100, dy: 0 });
  assert.deepEqual(constrainMove(-6, 90), { dx: 0, dy: 90 });
  const d = constrainMove(100, 90);
  assert.ok(Math.abs(d.dx - d.dy) < 1e-9 && d.dx > 90 && d.dx < 100);
  assert.deepEqual(constrainMove(0, 0), { dx: 0, dy: 0 });
});
