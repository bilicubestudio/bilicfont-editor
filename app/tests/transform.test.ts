// Behaviour of the Free Transform box and the Rotate, Reflect and Scale tools. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Mat } from "../src/editor/geometry.ts";
import {
  hitTransformBox, reflectAround, rotateAround, scaleAround, scaleFromHandle, skewFromHandle, snapAngle, type Box,
} from "../src/editor/transform.ts";

const box: Box = [100, 0, 300, 400];
/** Where a transform sends a point. */
const apply = ({ m, ox, oy }: { m: Mat; ox: number; oy: number }, x: number, y: number) => {
  const dx = x - ox, dy = y - oy;
  return [ox + m[0] * dx + m[2] * dy, oy + m[1] * dx + m[3] * dy].map((v) => Math.round(v * 1000) / 1000);
};

test("dragging a corner scales from the opposite corner", () => {
  const t = scaleFromHandle(box, "ne", { x: 500, y: 800 }, { proportional: false, fromCenter: false });
  assert.deepEqual(apply(t, 100, 0), [100, 0]);
  assert.deepEqual(apply(t, 300, 400), [500, 800]);
});

test("dragging an edge scales one axis only", () => {
  const t = scaleFromHandle(box, "e", { x: 500, y: 9999 }, { proportional: false, fromCenter: false });
  assert.deepEqual(apply(t, 300, 400), [500, 400]);
});

test("Shift keeps the proportions on a corner", () => {
  const t = scaleFromHandle(box, "ne", { x: 500, y: 500 }, { proportional: true, fromCenter: false });
  assert.deepEqual(apply(t, 300, 400), [500, 800]);
});

test("Alt scales from the center", () => {
  const t = scaleFromHandle(box, "e", { x: 400, y: 0 }, { proportional: false, fromCenter: true });
  assert.deepEqual(apply(t, 100, 200), [0, 200]);
  assert.deepEqual(apply(t, 300, 200), [400, 200]);
});

test("Ctrl+dragging the top edge skews horizontally from the bottom", () => {
  const t = skewFromHandle(box, "n", { x: 200, y: 400 }, { x: 300, y: 400 })!;
  assert.deepEqual(apply(t, 100, 0), [100, 0]);
  assert.deepEqual(apply(t, 100, 400), [200, 400]);
});

test("rotating sweeps the angle between the two pointer positions, snapped with Shift", () => {
  const o = { x: 0, y: 0 };
  assert.equal(Math.round(rotateAround(o, { x: 10, y: 0 }, { x: 0, y: 10 }, false).deg), 90);
  assert.equal(rotateAround(o, { x: 10, y: 0 }, { x: 10, y: 6 }, true).deg, 45);
  assert.equal(snapAngle(-50), -45);
});

test("scale tool scales by the ratio of distances, uniformly with Shift", () => {
  const t = scaleAround({ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 200, y: 100 }, false);
  assert.deepEqual(apply(t, 100, 100), [200, 100]);
  const u = scaleAround({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 300 }, true);
  assert.deepEqual(apply(u, 100, 100), [300, 300]);
});

test("reflect mirrors across the axis through the reference point", () => {
  const vertical = reflectAround({ x: 200, y: 0 }, { x: 200, y: 50 }, false);
  assert.deepEqual(apply(vertical, 100, 100), [300, 100]);
});

test("box hit: handles, inside, rotate zone just outside a corner, and nothing far away", () => {
  const screen = (p: { x: number; y: number }) => ({ x: p.x, y: 500 - p.y });
  assert.deepEqual(hitTransformBox(box, screen, 300, 100, 5), { kind: "handle", handle: "ne" });
  assert.deepEqual(hitTransformBox(box, screen, 200, 300, 5), { kind: "inside" });
  assert.deepEqual(hitTransformBox(box, screen, 312, 88, 5), { kind: "rotate", corner: "ne" });
  assert.equal(hitTransformBox(box, screen, 600, 600, 5), null);
});
