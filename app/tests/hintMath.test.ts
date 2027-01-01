import { test } from "node:test";
import assert from "node:assert/strict";
import { diagonalFromPoints, stemFromPoints, withStem } from "../src/editor/hintMath.ts";

test("a horizontal or vertical stem from two points", () => {
  assert.deepEqual(stemFromPoints("h", [{ x: 10, y: 400 }, { x: 300, y: 320 }]), [320, 80]);
  assert.deepEqual(stemFromPoints("v", [{ x: 130, y: 0 }, { x: 50, y: 700 }]), [50, 80]);
  assert.equal(typeof stemFromPoints("h", [{ x: 0, y: 5 }, { x: 90, y: 5 }]), "string");
  assert.equal(typeof stemFromPoints("v", [{ x: 0, y: 5 }]), "string");
});

test("a diagonal stem from four points in any order", () => {
  const d = diagonalFromPoints([{ x: 0, y: 0 }, { x: 330, y: 700 }, { x: 250, y: 700 }, { x: 80, y: 0 }]);
  assert.ok(Array.isArray(d));
  const [, , , , ux, uy] = d as number[];
  assert.ok(ux > 0 && uy > 0 && Math.abs(ux * ux + uy * uy - 1) < 1e-3);
  assert.equal(typeof diagonalFromPoints([{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 0, y: 700 }, { x: 80, y: 700 }]), "string");
  assert.equal(typeof diagonalFromPoints([{ x: 0, y: 0 }, { x: 10, y: 0 }]), "string");
});

test("a stem is added once, in order", () => {
  assert.deepEqual(withStem([[370, 80]], [50, 80]), [[50, 80], [370, 80]]);
  assert.deepEqual(withStem([[50, 80]], [50, 80]), [[50, 80]]);
});
