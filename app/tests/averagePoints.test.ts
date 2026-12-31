import assert from "node:assert/strict";
import test from "node:test";
import { averagePoints, key, type PointKey } from "../src/editor/geometry.ts";
import type { Contour } from "../src/engine.ts";

const off = (x: number, y: number) => ({ x, y });

// A curve from (0,0) to (100,40), with handles at (0,20) and (100,20).
const curve = (): Contour[] => [{ closed: false, points: [{ x: 0, y: 0, type: "move" as const }, off(0, 20), off(100, 20), { x: 100, y: 40, type: "curve" as const }] }];
const both: Set<PointKey> = new Set([key(0, 0), key(0, 3)]);

test("averaging both axes stacks the anchors on their mean, handles following", () => {
  const p = averagePoints(curve(), both, "both")![0].points;
  assert.deepEqual([p[0].x, p[0].y, p[3].x, p[3].y], [50, 20, 50, 20]);
  assert.deepEqual([p[1].x, p[1].y], [50, 40]); // moved with point 0 by (+50, +20)
  assert.deepEqual([p[2].x, p[2].y], [50, 0]); // moved with point 3 by (-50, -20)
});

test("horizontal lines them up on one y, vertical on one x", () => {
  const h = averagePoints(curve(), both, "horizontal")![0].points;
  assert.deepEqual([h[0].x, h[0].y, h[3].x, h[3].y], [0, 20, 100, 20]);
  const v = averagePoints(curve(), both, "vertical")![0].points;
  assert.deepEqual([v[0].x, v[0].y, v[3].x, v[3].y], [50, 0, 50, 40]);
});

test("needs two points; handles alone are averaged when no anchor is picked", () => {
  assert.equal(averagePoints(curve(), new Set([key(0, 0)]), "both"), null);
  const p = averagePoints(curve(), new Set([key(0, 1), key(0, 2)]), "horizontal")![0].points;
  assert.deepEqual([p[1].y, p[2].y, p[0].y, p[3].y], [20, 20, 0, 40]);
});
