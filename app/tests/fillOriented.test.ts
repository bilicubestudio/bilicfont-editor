import { test } from "node:test";
import assert from "node:assert/strict";
import { fillOriented, flattenOutline, reverseContour } from "../src/editor/geometry.ts";
import type { Contour } from "../src/engine.ts";

const box = (x0: number, y0: number, x1: number, y1: number): Contour => ({
  closed: true,
  points: [
    { x: x0, y: y0, type: "line" }, { x: x1, y: y0, type: "line" },
    { x: x1, y: y1, type: "line" }, { x: x0, y: y1, type: "line" },
  ],
});
const sign = (c: Contour) => {
  const r = flattenOutline(c, 8);
  return Math.sign(r.reduce((a, p, i) => a + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0));
};

test("overlapping shapes drawn opposite ways both fill", () => {
  const [a, b] = fillOriented([box(0, 0, 100, 100), reverseContour(box(50, 50, 150, 150))]);
  assert.equal(sign(a), sign(b));
});

test("a shape inside another keeps its way relative to it: the other way a hole, the same way filled", () => {
  // As in Illustrator: the counter of an O is drawn the other way; a shape laid over another the same way adds to it.
  const [o, hole, dot] = fillOriented([box(0, 0, 300, 300), reverseContour(box(50, 50, 250, 250)), box(100, 100, 200, 200)]);
  assert.notEqual(sign(o), sign(hole));
  assert.equal(sign(o), sign(dot));
  const [a, over] = fillOriented([box(0, 0, 300, 300), box(50, 50, 250, 250)]);
  assert.equal(sign(a), sign(over));
});

test("an object drawn counter-clockwise turns with everything inside it", () => {
  // A whole O drawn the other way round still fills with its counter open.
  const [o, hole] = fillOriented([reverseContour(box(0, 0, 300, 300)), box(50, 50, 250, 250)]);
  assert.equal(sign(o), -1); // clockwise, y up
  assert.notEqual(sign(o), sign(hole));
});

test("a picked shape drawn counter-clockwise keeps its fill when moved inside another", async () => {
  const { keepFill, contourKeys, moveSelection } = await import("../src/editor/geometry.ts");
  // a big square and, apart from it, a small one drawn the other way: on its own it fills
  const before = [reverseContour(box(0, 0, 300, 300)), box(400, 100, 450, 150)]; // box() runs counter-clockwise
  const sel = contourKeys(before, [1]);
  const moved = moveSelection(before, sel, -300, 0); // now wholly inside the big square
  const next = keepFill(before, moved, sel);
  assert.equal(sign(next[1]), sign(next[0])); // the same way as the square: filled, not a hole
  // and the other way round: a shape moved into one drawn counter-clockwise
  const ccw = [box(0, 0, 300, 300), reverseContour(box(400, 100, 450, 150))];
  const csel = contourKeys(ccw, [1]);
  const inside = keepFill(ccw, moveSelection(ccw, csel, -300, 0), csel);
  assert.equal(sign(inside[1]), sign(inside[0]));
  // a counter (inside and the other way already before) is left a counter
  const o = [reverseContour(box(0, 0, 300, 300)), box(100, 100, 200, 200)];
  const osel = contourKeys(o, [1]);
  assert.notEqual(sign(keepFill(o, moveSelection(o, osel, 10, 0), osel)[1]), sign(o[0]));
});

test("joining the two ends of an open path closes it clockwise", async () => {
  const { joinEnds, key } = await import("../src/editor/geometry.ts");
  // drawn counter-clockwise, left open
  const open: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 100, y: 0, type: "line" }, { x: 100, y: 100, type: "line" }, { x: 0, y: 100, type: "line" }] };
  const [c] = joinEnds([open], new Set([key(0, 0), key(0, 3)]))!;
  assert.equal(sign(c), -1);
});
