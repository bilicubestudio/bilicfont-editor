// Shape/Stroke mode: closed contours as stroke skeletons. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { fills, isSkeleton, openPaths, toggleSkeletons } from "../src/editor/stroke.ts";

const sq: Contour = { closed: true, points: [{ x: 0, y: 0, type: "line" }, { x: 0, y: 9, type: "line" }, { x: 9, y: 9, type: "line" }] };
const open: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 9, y: 0, type: "line" }] };

test("a skeleton is stroked like an open path and never filled", () => {
  const sk = { ...sq, stroke: true };
  assert.deepEqual(openPaths([sq, open, sk]), [1, 2]);
  assert.equal(fills(sk), false);
  assert.equal(fills(sq), true);
  assert.equal(isSkeleton({ ...open, stroke: true }), false);
});

test("Shift+X swaps the picked closed contours, all the way the first goes", () => {
  const made = toggleSkeletons([sq, open, sq], [0, 1, 2])!;
  assert.deepEqual(made.map((c) => c.stroke), [true, undefined, true]);
  const back = toggleSkeletons(made, [0, 2])!;
  assert.deepEqual(back.map((c) => "stroke" in c), [false, false, false]);
  const mixed = toggleSkeletons([sq, { ...sq, stroke: true }], [0, 1])!;
  assert.deepEqual(mixed.map((c) => c.stroke), [true, true]);
});

test("with nothing picked there is nothing to swap", () => {
  assert.equal(toggleSkeletons([sq], []), null);
});

test("an open path swaps between a stroked path and a plain line", async () => {
  const { isStroked, openPaths, skeletonState } = await import("../src/editor/stroke.ts");
  const plain = toggleSkeletons([sq, open], [1])!;
  assert.equal(plain[1].stroke, false, "a stroked open path becomes plain");
  assert.equal(isStroked(plain[1]), false);
  assert.deepEqual(openPaths(plain), [], "a plain path gets no stroke");
  assert.equal(skeletonState(plain, [1]), "shape");
  const back = toggleSkeletons(plain, [1])!;
  assert.equal("stroke" in back[1], false, "and back to a stroked path");
  assert.deepEqual(openPaths(back), [1]);
});

test("a skeleton stays a skeleton when its points are edited", async () => {
  const g = await import("../src/editor/geometry.ts");
  const sk: Contour = { ...sq, stroke: true };
  const moved = g.moveSelection([sk], new Set(["0:1"]), 5, 5);
  assert.equal(isSkeleton(moved[0]), true);
  const dragged = g.setPointPosition([sk], 0, 2, 20, 20);
  assert.equal(isSkeleton(dragged[0]), true);
  const turned = g.transformSelection([sk], new Set(["0:0", "0:1", "0:2"]), [2, 0, 0, 2], 0, 0);
  assert.equal(isSkeleton(turned[0]), true);
  const smoothed = g.makeSmooth([sk], 0, 1);
  assert.equal(isSkeleton(smoothed[0]), true);
  assert.equal(isSkeleton(g.reverseContour(sk)), true);
});
