import assert from "node:assert/strict";
import test from "node:test";
import { isOn, key, rectangleContour } from "../src/editor/geometry.ts";
import { smoothPoints } from "../src/editor/smooth.ts";
import type { Contour } from "../src/engine.ts";

// A wobbly line: ten small zigzags between (0,0) and (1000,0).
const zigzag = (): Contour => ({
  closed: false,
  points: Array.from({ length: 21 }, (_, i) => ({ x: i * 50, y: i % 2 ? 12 : -12, type: i ? ("line" as const) : ("move" as const) })),
});
const anchors = (c: Contour) => c.points.filter(isOn);

test("smoothing a wobbly run leaves fewer points that stay near the line, and the ends where they were", () => {
  const z = zigzag();
  const all = new Set(z.points.map((_, i) => key(0, i)));
  const s = smoothPoints([z], all, 20)[0];
  assert.ok(anchors(s).length < anchors(z).length / 2, `${anchors(s).length} anchors`);
  for (const p of s.points) assert.ok(Math.abs(p.y) <= 20, `y ${p.y}`);
  assert.deepEqual([s.points[0].x, s.points[0].y], [0, -12]);
  const end = s.points[s.points.length - 1];
  assert.deepEqual([end.x, end.y], [1000, -12]);
  assert.equal(s.closed, false);
});

test("a swept corner of a closed shape rounds off; anchors the brush missed stay put", () => {
  const r = rectangleContour(0, 0, 400, 400);
  const corner = r.points.findIndex((p) => p.x === 400 && p.y === 400);
  const s = smoothPoints([r], new Set([key(0, corner)]), 10)[0];
  assert.equal(s.closed, true);
  assert.ok(s.points.some((p) => !isOn(p)), "curves appear");
  assert.ok(!s.points.some((p) => isOn(p) && p.x === 400 && p.y === 400), "the sharp corner is gone");
  for (const [x, y] of [[0, 0], [400, 0], [0, 400]]) assert.ok(s.points.some((p) => p.x === x && p.y === y), `${x},${y} stays`);
});

test("nothing swept, or only the ends of an open path, changes nothing", () => {
  const z = zigzag();
  assert.equal(smoothPoints([z], new Set(), 20)[0], z);
  assert.equal(smoothPoints([z], new Set([key(0, 0), key(0, 20)]), 20)[0], z);
});
