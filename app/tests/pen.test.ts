import assert from "node:assert/strict";
import test from "node:test";
import { penAdd, penCorner, penDrag, type PenState } from "../src/editor/geometry.ts";

const NO_PEN: PenState = { contour: -1, out: null };

const start = () => {
  let r = penAdd([], NO_PEN, 0, 0);
  r = penAdd(r.contours, r.pen, 100, 0);
  return penDrag(r.contours, r.pen, 150, 50); // a smooth curve point at 100,0 with out handle 150,50
};

test("clicking the last point drops its outgoing handle, so the next segment is straight", () => {
  const r = penCorner(start().contours, start().pen);
  assert.equal(r.pen.out, null);
  const pts = r.contours[0].points;
  assert.equal(pts[pts.length - 1].smooth, false);
  const n = penAdd(r.contours, r.pen, 200, 0);
  const last = n.contours[0].points.at(-1)!;
  assert.equal(last.type, "line");
  assert.equal(n.contours[0].points.length, pts.length + 1); // no extra point at the same place
});

test("dragging out of the last point (or with Alt) moves only the outgoing handle", () => {
  const s = start();
  const before = s.contours[0].points.map((p) => ({ ...p }));
  const r = penDrag(s.contours, penCorner(s.contours, s.pen).pen, 100, 80, true);
  assert.deepEqual(r.pen.out, { x: 100, y: 80 });
  const pts = r.contours[0].points;
  assert.deepEqual(pts.slice(0, -1), before.slice(0, -1)); // incoming handle unchanged
  assert.equal(pts.at(-1)!.smooth, false);
});

test("Alt-dragging a new corner point keeps its incoming segment straight", () => {
  let r = penAdd([], NO_PEN, 0, 0);
  r = penAdd(r.contours, r.pen, 100, 0);
  const d = penDrag(r.contours, r.pen, 100, 60, true);
  assert.equal(d.contours[0].points.at(-1)!.type, "line");
  assert.equal(d.contours[0].points.length, 2);
  assert.deepEqual(d.pen.out, { x: 100, y: 60 });
  const n = penAdd(d.contours, d.pen, 200, 0);
  assert.equal(n.contours[0].points.at(-1)!.type, "curve");
});

test("dragging while closing rounds the first point instead of leaving a sharp corner", async () => {
  const { penClose, penCloseDrag } = await import("../src/editor/geometry.ts");
  let r = penAdd([], NO_PEN, 0, 0);
  r = penAdd(r.contours, r.pen, 100, 0);
  r = penAdd(r.contours, r.pen, 100, 100);
  const closed = penClose(r.contours, r.pen).contours;
  const c = penCloseDrag(closed, 0, 30, -30)[0];
  const p0 = c.points[0];
  assert.equal(p0.type, "curve");
  assert.equal(p0.smooth, true);
  assert.deepEqual(c.points.at(-1), { x: -30, y: 30 }); // incoming handle, mirrored
  assert.deepEqual(c.points[1], { x: 30, y: -30 }); // outgoing handle on the first segment
  assert.equal(c.points.filter((p) => p.type).length, 3); // no extra points
  // Alt: only the incoming handle, the first segment stays straight.
  const alt = penCloseDrag(closed, 0, 30, -30, true)[0];
  assert.equal(alt.points[1].type, "line");
  assert.equal(alt.points[0].smooth, false);
});
