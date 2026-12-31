// The Rotate, Reflect and Scale dialog: the matrix its values make. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_NUMERIC, numericMatrix, type NumericValues } from "../src/editor/numericTransform.ts";

type Mat = [number, number, number, number];
const apply = (m: Mat, x: number, y: number) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y].map((n) => Math.round(n * 1e9) / 1e9 + 0);
const v = (o: Partial<NumericValues>): NumericValues => ({ ...DEFAULT_NUMERIC, ...o });

test("rotate turns counterclockwise by the angle", () => {
  assert.deepEqual(apply(numericMatrix("rotate", v({ angle: 90 }))!, 100, 0), [0, 100]);
  assert.deepEqual(apply(numericMatrix("rotate", v({ angle: -90 }))!, 100, 0), [0, -100]);
});

test("reflect mirrors across the chosen axis", () => {
  assert.deepEqual(apply(numericMatrix("reflect", v({ axis: "vertical" }))!, 100, 50), [-100, 50]);
  assert.deepEqual(apply(numericMatrix("reflect", v({ axis: "horizontal" }))!, 100, 50), [100, -50]);
  assert.deepEqual(apply(numericMatrix("reflect", v({ axis: "angle", axisAngle: 45 }))!, 100, 0), [0, 100]);
});

test("scale takes one percentage or one for each direction", () => {
  assert.deepEqual(apply(numericMatrix("scale", v({ uniform: true, percent: 50 }))!, 100, 200), [50, 100]);
  assert.deepEqual(apply(numericMatrix("scale", v({ uniform: false, percentH: 200, percentV: 50 }))!, 100, 200), [200, 100]);
});

test("values that make no transform give none", () => {
  assert.equal(numericMatrix("scale", v({ uniform: true, percent: 0 })), null);
  assert.equal(numericMatrix("rotate", v({ angle: Number.NaN })), null);
});
