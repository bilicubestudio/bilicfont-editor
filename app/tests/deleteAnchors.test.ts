// Delete / Backspace on anchors: the anchor goes with both segments beside it, so a path opens or splits there.
// The Delete Anchor tool (`-`) still closes the gap; see removeAnchorKeepShape. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { deleteAnchors, isOn, key } from "../src/editor/geometry.ts";

type P = [number, number];
const poly = (pts: P[], closed = true): Contour => ({
  closed,
  points: pts.map(([x, y], i) => ({ x, y, type: i === 0 && !closed ? "move" : "line" })),
});
const xy = (c: Contour) => c.points.map((p) => [p.x, p.y]);
const square = () => poly([[0, 0], [100, 0], [100, 100], [0, 100]]);

test("a closed contour opens at the deleted anchor, its ends at the two neighbours", () => {
  const out = deleteAnchors([square()], new Set([key(0, 2)]));
  assert.equal(out.length, 1);
  assert.equal(out[0].closed, false);
  assert.deepEqual(xy(out[0]), [[0, 100], [0, 0], [100, 0]]);
  assert.equal(out[0].points[0].type, "move");
});

test("two anchors on a closed contour leave two open pieces, or one when they are neighbours", () => {
  const hex = poly([[0, 0], [100, 0], [200, 0], [200, 100], [100, 100], [0, 100]]);
  const apart = deleteAnchors([hex], new Set([key(0, 1), key(0, 4)]));
  assert.deepEqual(apart.map(xy), [[[200, 0], [200, 100]], [[0, 100], [0, 0]]]);
  const next = deleteAnchors([hex], new Set([key(0, 1), key(0, 2)]));
  assert.deepEqual(next.map(xy), [[[200, 100], [100, 100], [0, 100], [0, 0]]]);
});

test("an open path splits at an inner anchor and gets shorter at an end", () => {
  const path = poly([[0, 0], [100, 0], [200, 0], [300, 0], [400, 0]], false);
  assert.deepEqual(deleteAnchors([path], new Set([key(0, 2)])).map(xy), [[[0, 0], [100, 0]], [[300, 0], [400, 0]]]);
  assert.deepEqual(deleteAnchors([path], new Set([key(0, 0)])).map(xy), [[[100, 0], [200, 0], [300, 0], [400, 0]]]);
  assert.deepEqual(deleteAnchors([path], new Set([key(0, 4)])).map(xy), [[[0, 0], [100, 0], [200, 0], [300, 0]]]);
});

test("a piece left with one point is dropped, and so is a contour selected whole", () => {
  const path = poly([[0, 0], [100, 0], [200, 0]], false);
  assert.deepEqual(deleteAnchors([path], new Set([key(0, 1)])), []);
  assert.deepEqual(deleteAnchors([square(), path], new Set([0, 1, 2, 3].map((i) => key(0, i)))).map(xy), [xy(path)]);
  const tri = poly([[0, 0], [100, 0], [50, 80]]);
  assert.deepEqual(deleteAnchors([tri], new Set([key(0, 0), key(0, 1)])), []);
});

test("curves keep their handles on the segments that stay", () => {
  // A closed contour of two lines and a curve from (100,100) back to (0,0).
  const c: Contour = {
    closed: true,
    points: [
      { x: 0, y: 0, type: "curve" }, { x: 100, y: 0, type: "line" }, { x: 100, y: 100, type: "line" },
      { x: 60, y: 140 }, { x: -40, y: 40 },
    ],
  };
  const out = deleteAnchors([c], new Set([key(0, 1)]));
  assert.equal(out.length, 1);
  assert.deepEqual(xy(out[0]), [[100, 100], [60, 140], [-40, 40], [0, 0]]);
  assert.deepEqual(out[0].points.map((p) => p.type), ["move", undefined, undefined, "curve"]);
  assert.ok(isOn(out[0].points[0]) && isOn(out[0].points[3]));
});

test("other contours stay as they are, and a selected handle alone is only pulled back", () => {
  const curve: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 30, y: 60 }, { x: 70, y: 60 }, { x: 100, y: 0, type: "curve" }] };
  const out = deleteAnchors([square(), curve], new Set([key(1, 1)]));
  assert.deepEqual(xy(out[0]), xy(square()));
  assert.equal(out.length, 2);
  assert.ok(out[1].points.length < curve.points.length);
});
