import assert from "node:assert/strict";
import test from "node:test";
import { cutAtAnchors, key, rectangleContour, scissorsAt } from "../src/editor/geometry.ts";
import type { Contour } from "../src/engine.ts";

test("scissors on a segment of a closed shape adds a point there and opens the shape at it", () => {
  const r = scissorsAt([rectangleContour(0, 0, 100, 100)], 50, 0.5, 4)!;
  assert.equal(r.contours.length, 1);
  const c = r.contours[0];
  assert.equal(c.closed, false);
  assert.equal(c.stroke, false); // a cut shape stays a plain path, not a stroke
  const [a, b] = [c.points[0], c.points[c.points.length - 1]];
  assert.deepEqual([a.x, a.y, b.x, b.y], [50, 0, 50, 0]);
  assert.equal(r.ends.length, 2);
});

test("scissors on an anchor of an open path splits it in two; ends and misses do nothing", () => {
  const open: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 100, y: 0, type: "line" }, { x: 200, y: 0, type: "line" }] };
  const r = scissorsAt([open], 101, 1, 4)!;
  assert.equal(r.contours.length, 2);
  assert.deepEqual(r.contours.map((c) => c.points.length), [2, 2]);
  assert.equal(r.contours[0].stroke, undefined); // an open stroked path stays stroked
  assert.equal(scissorsAt([open], 0, 0, 4), null);
  assert.equal(scissorsAt([open], 100, 50, 4), null);
});

test("a stroke skeleton cut open stays stroked", () => {
  const sk = { ...rectangleContour(0, 0, 100, 100), stroke: true };
  const r = cutAtAnchors([sk], new Set([key(0, 0)]))!;
  assert.equal(r.contours[0].stroke, undefined);
});
