import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { arcPieces, centerBetweenHandles, hvCurve, insertPointAt, makeArc, makeLine, openContourKeys, pickedSegments, stepPoint, tangent } from "../src/editor/pointOps.ts";

const square = (): Contour => ({
  closed: true,
  points: [
    { x: 0, y: 0, type: "line" }, { x: 0, y: 100, type: "line" }, { x: 100, y: 100, type: "line" }, { x: 100, y: 0, type: "line" },
  ],
});
// A line from (0,0) up to (0,100), then a curve to (100,100) with a crooked first handle.
const bend = (): Contour => ({
  closed: false,
  points: [
    { x: 0, y: 0, type: "move" }, { x: 0, y: 100, type: "line", smooth: false },
    { x: 20, y: 130 }, { x: 80, y: 100 }, { x: 100, y: 100, type: "curve" },
  ],
});

test("segments need both end points picked", () => {
  assert.deepEqual(pickedSegments([square()], new Set(["0:1", "0:2"])), [[0, 2]]);
  assert.deepEqual(pickedSegments([square()], new Set(["0:0", "0:2"])), []);
});

test("make line drops handles; make arc builds a circle piece", () => {
  const out = makeLine([bend()], new Set(["0:1", "0:4"]))!;
  assert.equal(out[0].points.length, 3);
  assert.equal(out[0].points[2].type, "line");
  // A quarter circle from (0,0) to (100,100) leaving upward: centre (100,0), radius 100.
  const p = arcPieces({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 1 })!;
  assert.equal(p.length, 1);
  assert.ok(Math.abs(p[0].h1.y - 55.23) < 0.1 && Math.abs(p[0].h2.x - 44.77) < 0.1);
  // A straight edge of the square becomes a half circle: two pieces, one new point.
  const arc = makeArc([square()], new Set(["0:1", "0:2"]))!;
  assert.equal(arc[0].points.filter((q) => q.type).length, 5);
});

test("center, HV curve and tangent fix a point and its handles", () => {
  const c: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 10, y: 20 }, { x: 40, y: 50 }, { x: 52, y: 48, type: "curve" }, { x: 60, y: 40 }, { x: 90, y: 10 }, { x: 100, y: 0, type: "curve" }] };
  const mid = centerBetweenHandles([c], new Set(["0:3"]))!;
  assert.deepEqual([mid[0].points[3].x, mid[0].points[3].y], [50, 45]);
  const hv = hvCurve([c], new Set(["0:3"]))!;
  assert.equal(hv[0].points[2].y, 48);
  assert.equal(hv[0].points[4].y, 48);
  assert.ok(hv[0].points[2].x < 52 && hv[0].points[4].x > 52);
  const tg = tangent([bend()], new Set(["0:1"]))!;
  assert.deepEqual([tg[0].points[2].x, tg[0].points[2].y], [0, 136]);
});

test("insert point at t, x and y without changing the shape", () => {
  const r = insertPointAt([square()], new Set(["0:1", "0:2"]), { t: 0.25 })!;
  assert.deepEqual([r.contours[0].points[2].x, r.contours[0].points[2].y], [25, 100]);
  const x = insertPointAt([square()], new Set(["0:1", "0:2"]), { x: 60 })!;
  assert.equal(x.contours[0].points.length, 5);
  assert.deepEqual(x.added, ["0:2"]);
  assert.equal(insertPointAt([square()], new Set(["0:1", "0:2"]), { y: 60 }), null);
});

test("step through points and select open contours", () => {
  assert.equal(stepPoint([square()], new Set(["0:3"]), 1), "0:0");
  assert.equal(stepPoint([square()], new Set(), -1), "0:3");
  assert.equal(stepPoint([bend(), square()], new Set(["0:4"]), 1), "1:0");
  assert.deepEqual([...openContourKeys([square(), bend()])].length, 5);
});

test("quadratic contours: arcs of quadratic pieces, splits at one control point", () => {
  const q: Contour = { closed: true, points: [{ x: 0, y: 0, type: "line" }, { x: 0, y: 100, type: "line" }, { x: 50, y: 150 }, { x: 100, y: 100, type: "qcurve" }, { x: 100, y: 0, type: "line" }] };
  const arc = makeArc([q], new Set(["0:0", "0:1"]))!;
  assert.ok(arc[0].points.every((p) => p.type !== "curve"));
  assert.equal(arc[0].points.filter((p) => p.type === "qcurve").length, 1 + 4); // a half circle in four 45° pieces
  const r = insertPointAt([q], new Set(["0:1", "0:3"]), { t: 0.5 })!;
  assert.deepEqual([r.contours[0].points[3].x, r.contours[0].points[3].y], [50, 125]);
  assert.equal(r.contours[0].points.length, 7);
});


test("find intersections puts a point of each contour where they cross", async () => {
  const { findIntersections, mergeToLine } = await import("../src/editor/pointOps.ts");
  const a: Contour = { closed: true, points: [{ x: 0, y: 0, type: "line" }, { x: 0, y: 100, type: "line" }, { x: 100, y: 100, type: "line" }, { x: 100, y: 0, type: "line" }] };
  const b: Contour = { closed: true, points: [{ x: 50, y: 50, type: "line" }, { x: 50, y: 150, type: "line" }, { x: 150, y: 150, type: "line" }, { x: 150, y: 50, type: "line" }] };
  const r = findIntersections([a, b], new Set())!;
  assert.equal(r.added.length, 4);
  assert.equal(r.contours[0].points.length, 6);
  assert.ok(r.contours[0].points.some((p) => p.x === 50 && p.y === 100));
  assert.ok(r.contours[1].points.some((p) => p.x === 50 && p.y === 100));
  assert.equal(findIntersections([a], new Set()), null);
  // Merge to line: picking (0,100), (100,100) and (100,0) keeps the ends and drops the corner between.
  const m = mergeToLine([a], new Set(["0:1", "0:2", "0:3"]))!;
  assert.deepEqual(m[0].points.map((p) => [p.x, p.y]), [[0, 0], [0, 100], [100, 0]]);
});

test("points added on several segments of one contour all come back selected", async () => {
  const { findIntersections } = await import("../src/editor/pointOps.ts");
  const sq: Contour = { closed: true, points: [{ x: 0, y: 0, type: "line" }, { x: 0, y: 100, type: "line" }, { x: 100, y: 100, type: "line" }, { x: 100, y: 0, type: "line" }] };
  const bar: Contour = { closed: true, points: [{ x: -10, y: 40, type: "line" }, { x: -10, y: 60, type: "line" }, { x: 110, y: 60, type: "line" }, { x: 110, y: 40, type: "line" }] };
  const r = findIntersections([sq, bar], new Set())!;
  assert.equal(r.added.length, 8);
  assert.ok(r.added.every((k) => !k.endsWith(":-1")));
  const ins = insertPointAt([sq], new Set(["0:0", "0:1", "0:2", "0:3"]), { t: 0.5 })!;
  assert.equal(ins.added.length, 4);
});

