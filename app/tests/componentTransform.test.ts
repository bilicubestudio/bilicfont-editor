import { test } from "node:test";
import assert from "node:assert/strict";
import { flipped, readShape, withShape } from "../src/editor/componentTransform.ts";

const at = (m: number[], x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} vs ${b}`));

test("read shape: identity, scaled, rotated, flipped", () => {
  assert.deepEqual(readShape([1, 0, 0, 1, 30, 40]), { scaleX: 1, scaleY: 1, rotate: 0 });
  assert.deepEqual(readShape([0, 2, -2, 0, 0, 0]), { scaleX: 2, scaleY: 2, rotate: 90 });
  assert.deepEqual(readShape([1, 0, 0, -1, 0, 0]), { scaleX: 1, scaleY: -1, rotate: 0 });
});

test("with shape: scales and turns around the pivot, which stays put", () => {
  const m = [1, 0, 0, 1, 100, 0];
  const pivot = { x: 150, y: 50 }; // centre of a 100-unit box placed at x 100
  const s = withShape(m, { scaleX: 0.5, scaleY: 0.5, rotate: 0 }, pivot);
  near(at(s, 50, 50), [150, 50]); // the component's own centre is still at the pivot
  near(at(s, 0, 0), [125, 25]); // its corner moved halfway in
  const r = withShape(m, { scaleX: 1, scaleY: 1, rotate: 90 }, pivot);
  near(at(r, 50, 50), [150, 50]);
  near(at(r, 100, 50), [150, 100]); // the right middle now points up
  assert.deepEqual(readShape(r), { scaleX: 1, scaleY: 1, rotate: 90 });
  // Setting the shape it already has changes nothing.
  near(withShape([2, 0, 0, 3, 7, 9], { scaleX: 2, scaleY: 3, rotate: 0 }, { x: 40, y: 40 }), [2, 0, 0, 3, 7, 9]);
});

test("flipped: mirrors across the pivot and back again", () => {
  const m = [1, 0, 0, 1, 100, 0];
  const pivot = { x: 150, y: 50 };
  const h = flipped(m, "x", pivot);
  near(at(h, 0, 0), [200, 0]); // the left edge goes to the right
  assert.deepEqual(readShape(h), { scaleX: -1, scaleY: 1, rotate: 0 }); // reads as a negative width, not a half turn
  // Flipping a turned component reads as a negative width and the opposite angle.
  assert.deepEqual(readShape(flipped(withShape(m, { scaleX: 0.5, scaleY: 1, rotate: 30 }, pivot), "x", pivot)), {
    scaleX: -0.5, scaleY: 1, rotate: -30,
  });
  near(flipped(h, "x", pivot), m);
  near(at(flipped(m, "y", pivot), 0, 0), [100, 100]);
});
