import test from "node:test";
import assert from "node:assert/strict";
import { intersections, nearestOn, pathTargets, snapToOutline } from "../src/editor/snap.ts";
import { segments } from "../src/editor/qa.ts";
import type { Contour, OutlinePoint } from "../src/engine.ts";

const P = (x: number, y: number, type?: OutlinePoint["type"]): OutlinePoint => (type ? { x, y, type } : { x, y });
const box = (x0: number, y0: number, x1: number, y1: number): Contour => ({
  closed: true,
  points: [P(x0, y0, "line"), P(x0, y1, "line"), P(x1, y1, "line"), P(x1, y0, "line")],
});
const round = (p: { x: number; y: number }) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];

test("two overlapping squares cross twice", () => {
  const t = pathTargets([box(0, 0, 100, 100), box(50, 50, 150, 150)], new Set());
  assert.equal(t.anchors.length, 8);
  assert.deepEqual(t.intersections.map(round).sort(), [[100, 50], [50, 100]].sort());
  assert.equal(t.midpoints.length, 8);
  assert.deepEqual(round(t.midpoints[0]), [0, 50]);
});

test("corners where a square's sides meet are anchors, not crossings", () => {
  const t = pathTargets([box(0, 0, 100, 100)], new Set());
  assert.equal(t.intersections.length, 0);
});

test("a curve crossing a line", () => {
  const arch: Contour = { closed: false, points: [P(0, 0, "move"), P(0, 100), P(100, 100), P(100, 0, "curve")] };
  const bar: Contour = { closed: false, points: [P(-10, 50, "move"), P(110, 50, "line")] };
  const segs = [...segments(arch, 0), ...segments(bar, 1)];
  const x = intersections(segs);
  assert.equal(x.length, 2);
  for (const p of x) assert.ok(Math.abs(p.y - 50) < 0.01);
  // the arch at height 50: 3t(1-t)·100 + t³·0 … symmetric, so the crossings mirror around x = 50
  const [l, r] = x.map((p) => p.x).sort((a, b) => a - b);
  assert.ok(Math.abs(l + r - 100) < 0.5);
});

test("what is being moved is left out", () => {
  const cs = [box(0, 0, 100, 100), box(50, 50, 150, 150)];
  const t = pathTargets(cs, new Set(["1:0"]));
  assert.equal(t.anchors.length, 7);
  // point 1:0 is on two sides of the second square; those sides go, and with them both crossings
  assert.equal(t.segs.length, 6);
  assert.deepEqual(t.intersections, []);
  // moving the far corner keeps the sides that cross
  assert.equal(pathTargets(cs, new Set(["1:2"])).intersections.length, 2);
});

test("nearest point on a curve", () => {
  const [s] = segments({ closed: false, points: [P(0, 0, "move"), P(0, 100), P(100, 100), P(100, 0, "curve")] });
  const q = nearestOn(s, { x: 50, y: 90 });
  assert.ok(Math.abs(q.x - 50) < 0.01);
  assert.ok(Math.abs(q.y - 75) < 0.01);
  assert.ok(Math.abs(q.d - 15) < 0.01);
});

test("snapping order and reach", () => {
  const t = pathTargets([box(0, 0, 100, 100), box(50, 50, 150, 150)], new Set());
  // scale 1: an anchor pulls from 8 units, beating the path edge it sits on
  assert.deepEqual(snapToOutline({ x: 6, y: 5 }, t, 1), { x: 0, y: 0, kind: "anchor" });
  assert.deepEqual(snapToOutline({ x: 104, y: 53 }, t, 1), { x: 100, y: 50, kind: "intersection" });
  assert.deepEqual(snapToOutline({ x: 3, y: 48 }, t, 1), { x: 0, y: 50, kind: "midpoint" });
  const e = snapToOutline({ x: 3, y: 30 }, t, 1)!;
  assert.equal(e.kind, "path");
  assert.deepEqual(round(e), [0, 30]);
  assert.equal(snapToOutline({ x: 20, y: 30 }, t, 1), null);
  // zoomed in 4×: reaches shrink in font units
  assert.equal(snapToOutline({ x: 6, y: 5 }, t, 4), null);
  assert.equal(snapToOutline({ x: 1, y: 1 }, t, 4)!.kind, "anchor");
});

test("quadratic outlines snap too", () => {
  const q: Contour = { closed: true, points: [P(0, 0, "qcurve"), P(0, 100), P(100, 100), P(100, 0, "qcurve")] };
  const t = pathTargets([q], new Set());
  assert.equal(t.anchors.length, 2);
  // the implied point between the two handles is a segment end, so the middles include points on the curve
  assert.equal(t.midpoints.length, 3);
  assert.deepEqual(t.midpoints.map(round), [[12.5, 75], [87.5, 75], [50, 0]]);
  const e = snapToOutline({ x: 50, y: 103 }, t, 1)!;
  assert.equal(e.kind, "path");
  assert.deepEqual(round(e), [50, 100]);
});
