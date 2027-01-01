import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { canonicalOrder, canonicalStart, isClockwise, remapSelection, reorder, setDirection } from "../src/editor/contourOrder.ts";

const sq = (x0: number, y0: number, x1: number, y1: number): Contour => ({
  closed: true,
  points: [
    { x: x1, y: y0, type: "line" }, { x: x0, y: y0, type: "line" }, { x: x0, y: y1, type: "line" }, { x: x1, y: y1, type: "line" },
  ],
});

test("reorder moves picked contours like the engine", () => {
  assert.deepEqual(reorder(4, new Set([2]), "first"), [2, 0, 1, 3]);
  assert.deepEqual(reorder(4, new Set([1]), "last"), [0, 2, 3, 1]);
  assert.deepEqual(reorder(4, new Set([1, 2]), "earlier"), [1, 2, 0, 3]);
  assert.deepEqual(reorder(4, new Set([1, 2]), "later"), [0, 3, 1, 2]);
  assert.deepEqual([...remapSelection(new Set(["2:1"]), [2, 0, 1])], ["0:1"]);
});

test("canonical start is the leftmost point, lowest on a tie; contours go left to right", () => {
  const c = canonicalStart(sq(0, 0, 100, 100));
  assert.deepEqual([c.points[0].x, c.points[0].y], [0, 0]);
  assert.deepEqual(canonicalOrder([sq(500, 0, 600, 100), sq(0, 0, 100, 100), sq(250, 0, 350, 100)]), [1, 2, 0]);
});

test("direction turns only the contours that run the other way", () => {
  const a = sq(0, 0, 100, 100);
  const cw = isClockwise(a);
  assert.equal(setDirection([a], new Set([0]), cw!), null);
  const turned = setDirection([a], new Set([0]), !cw)!;
  assert.equal(isClockwise(turned[0]), !cw);
});
