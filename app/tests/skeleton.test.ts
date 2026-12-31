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

test("with no closed contour picked there is nothing to swap", () => {
  assert.equal(toggleSkeletons([sq, open], [1]), null);
  assert.equal(toggleSkeletons([sq], []), null);
});
