// Align and distribute. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { alignSelection, distributeSelection } from "../src/editor/align.ts";
import { contourKeys, key, outlineBounds, rectangleContour } from "../src/editor/geometry.ts";

const glyphBox: [number, number, number, number] = [0, 0, 600, 700];
const boxes = () => [rectangleContour(0, 0, 100, 100), rectangleContour(200, 50, 260, 300), rectangleContour(400, 20, 450, 80)];
const all = (cs: ReturnType<typeof boxes>) => contourKeys(cs, [0, 1, 2]);
const bx = (c: ReturnType<typeof boxes>[number]) => outlineBounds([c])!;

test("whole contours align to the selection's bounds", () => {
  const cs = boxes();
  const left = alignSelection(cs, all(cs), "left", glyphBox);
  assert.deepEqual(left.map((c) => bx(c)[0]), [0, 0, 0]);
  const top = alignSelection(cs, all(cs), "top", glyphBox);
  assert.deepEqual(top.map((c) => bx(c)[3]), [300, 300, 300]);
  const mid = alignSelection(cs, all(cs), "vcenter", glyphBox);
  assert.deepEqual(mid.map((c) => (bx(c)[1] + bx(c)[3]) / 2), [150, 150, 150]);
  // Shapes keep their size.
  assert.deepEqual(left.map((c) => bx(c)[2] - bx(c)[0]), [100, 60, 50]);
});

test("one contour aligns to the glyph box", () => {
  const cs = boxes();
  const out = alignSelection(cs, contourKeys(cs, [1]), "hcenter", glyphBox);
  const b = bx(out[1]);
  assert.equal((b[0] + b[2]) / 2, 300);
  assert.deepEqual(out[0], cs[0]); // the others stay
  assert.equal(bx(alignSelection(cs, contourKeys(cs, [1]), "top", glyphBox)[1])[3], 700);
});

test("loose points align on their own, with their handles", () => {
  const cs = boxes();
  // Opposite corners of the first box: point 0 is (0, 0), point 2 is (100, 100).
  const out = alignSelection(cs, new Set([key(0, 0), key(0, 2)]), "right", glyphBox);
  assert.equal(out[0].points[0].x, 100);
  assert.equal(out[0].points[2].x, 100);
  assert.equal(out[0].points[1].x, 0); // unselected corners stay
});

test("distribute evens the gaps between three or more objects", () => {
  const cs = boxes();
  const out = distributeSelection(cs, all(cs), "x");
  const b = out.map(bx).sort((a, z) => a[0] - z[0]);
  const gaps = [b[1][0] - b[0][2], b[2][0] - b[1][2]];
  assert.equal(gaps[0], gaps[1]);
  assert.equal(b[0][0], 0); // the outer objects stay
  assert.equal(b[2][2], 450);
  assert.equal(distributeSelection(cs, contourKeys(cs, [0, 1]), "x"), cs); // fewer than three: unchanged
});
