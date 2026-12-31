// Anchors group of the editor bar: remove selected anchors, cut paths at selected anchors.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { cutAtAnchors, isOn, key, removeAnchors } from "../src/editor/geometry.ts";

const square = (): Contour => ({
  closed: true,
  points: [
    { x: 0, y: 0, type: "line", smooth: false },
    { x: 100, y: 0, type: "line", smooth: false },
    { x: 100, y: 100, type: "line", smooth: false },
    { x: 0, y: 100, type: "line", smooth: false },
  ],
});
const ons = (c: Contour) => c.points.filter(isOn).map((p) => [p.x, p.y]);

test("one cut opens a closed contour at that point", () => {
  const r = cutAtAnchors([square()], new Set([key(0, 1)]))!;
  assert.equal(r.contours.length, 1);
  assert.equal(r.contours[0].closed, false);
  assert.deepEqual(ons(r.contours[0]), [[100, 0], [100, 100], [0, 100], [0, 0], [100, 0]]);
  assert.equal(r.contours[0].points[0].type, "move");
  assert.deepEqual(r.ends, [key(0, 0), key(0, 4)]);
});

test("two cuts split a closed contour in two", () => {
  const r = cutAtAnchors([square()], new Set([key(0, 0), key(0, 2)]))!;
  assert.deepEqual(r.contours.map(ons), [[[0, 0], [100, 0], [100, 100]], [[100, 100], [0, 100], [0, 0]]]);
});

test("cutting an open path at an inner point gives two paths; its ends can't be cut", () => {
  const open: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 10, y: 20 }, { x: 40, y: 20 }, { x: 50, y: 0, type: "curve" }, { x: 90, y: 0, type: "line" }] };
  assert.equal(cutAtAnchors([open], new Set([key(0, 0)])), null);
  const r = cutAtAnchors([open], new Set([key(0, 3)]))!;
  assert.equal(r.contours.length, 2);
  assert.equal(r.contours[0].points.length, 4); // the curve keeps its handles
  assert.deepEqual(ons(r.contours[1]), [[50, 0], [90, 0]]);
});

test("removing selected anchors keeps the rest", () => {
  const out = removeAnchors([square()], new Set([key(0, 1), key(0, 3)]));
  assert.equal(out[0].points.filter(isOn).length, 2);
});
