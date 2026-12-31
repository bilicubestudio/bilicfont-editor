// Rotate, Reflect and Scale: where the reference point lands when put or dragged. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { snapReference, type Box } from "../src/editor/transform.ts";

const box: Box = [100, 0, 300, 400];

test("it snaps to the box's corners, edge middles and centre", () => {
  assert.deepEqual(snapReference({ x: 103, y: 398 }, box, [], 8), { x: 100, y: 400 });
  assert.deepEqual(snapReference({ x: 296, y: 205 }, box, [], 8), { x: 300, y: 200 });
  assert.deepEqual(snapReference({ x: 205, y: 196 }, box, [], 8), { x: 200, y: 200 });
});

test("it snaps to an anchor, the nearest mark winning", () => {
  assert.deepEqual(snapReference({ x: 152, y: 98 }, box, [{ x: 150, y: 100 }], 8), { x: 150, y: 100 });
  // Nearer the anchor than the box's left middle.
  assert.deepEqual(snapReference({ x: 105, y: 196 }, box, [{ x: 107, y: 195 }], 8), { x: 107, y: 195 });
});

test("away from every mark it stays where it was put, in whole units", () => {
  assert.deepEqual(snapReference({ x: 160.4, y: 80.6 }, box, [{ x: 150, y: 100 }], 8), { x: 160, y: 81 });
  assert.deepEqual(snapReference({ x: 160.4, y: 80.6 }, null, [], 8), { x: 160, y: 81 });
});
