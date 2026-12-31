// Big corner radii: selected corners share their sides fairly, and full rounding stays editable.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { inkTraps, liveCorners, prepareCorners, roundCornersToRadius, setCornerRadius } from "../src/editor/corners.ts";
import { contourKeys, ellipseContour, isOn, key, moveSelection, outlineBounds, rectangleContour, type PointKey } from "../src/editor/geometry.ts";

const all = (cs: Contour[]) => contourKeys(cs, [0]);
const poly = (pts: number[][], closed = true): Contour => ({
  closed,
  points: pts.map(([x, y], i) => ({ x, y, type: !closed && i === 0 ? ("move" as const) : ("line" as const) })),
});
const radii = (cs: Contour[]) => liveCorners(cs).map((l) => l.r);
const ons = (c: Contour) => c.points.filter(isOn);
const at = (c: Contour, x: number, y: number): PointKey => {
  const i = c.points.findIndex((p) => isOn(p) && p.x === x && p.y === y);
  assert.ok(i >= 0, `no point at ${x},${y}`);
  return key(0, i);
};

test("all corners of a square get the same radius, however big", () => {
  for (const r of [100, 180, 199]) {
    const sq = [rectangleContour(0, 0, 400, 400)];
    assert.deepEqual(radii(roundCornersToRadius(sq, all(sq), r).contours), [r, r, r, r]);
  }
});

test("half the side or more turns a square into a circle", () => {
  for (const r of [200, 1000]) {
    const sq = [rectangleContour(0, 0, 400, 400)];
    const out = roundCornersToRadius(sq, all(sq), r).contours;
    const xy = (c: Contour) => ons(c).map((p) => `${p.x},${p.y}`).sort();
    assert.deepEqual(xy(out[0]), xy(ellipseContour(0, 0, 400, 400)));
    assert.equal(out[0].points.length, 12); // no zero-length sides left behind
    assert.deepEqual(outlineBounds(out), [0, 0, 400, 400]);
    assert.deepEqual(radii(out), [200, 200, 200, 200]);
  }
});

test("a rectangle becomes a pill", () => {
  const box = [rectangleContour(0, 0, 600, 200)];
  const out = roundCornersToRadius(box, all(box), 500).contours;
  assert.equal(ons(out[0]).length, 6);
  assert.deepEqual(radii(out), [100, 100, 100, 100]);
});

test("a fully rounded square can be made less round, sharpened and rounded again", () => {
  const sq = [rectangleContour(0, 0, 400, 400)];
  const full = setCornerRadius(sq, all(sq), 1000);
  const smaller = setCornerRadius(full.contours, full.sel, 60);
  assert.deepEqual(radii(smaller.contours), [60, 60, 60, 60]);
  const sharp = setCornerRadius(full.contours, full.sel, 0).contours;
  assert.deepEqual(sharp[0].points.map((p) => `${p.x},${p.y}`).sort(), sq[0].points.map((p) => `${p.x},${p.y}`).sort());
  assert.ok(sharp[0].points.every((p) => !p.cornerJoin));
});

test("one point of a full circle re-rounds the two corners that meet there", () => {
  const sq = [rectangleContour(0, 0, 400, 400)];
  const full = roundCornersToRadius(sq, all(sq), 200).contours;
  const out = setCornerRadius(full, new Set([at(full[0], 200, 0)]), 50).contours;
  assert.deepEqual(radii(out).sort((a, b) => a - b), [50, 50, 200, 200]);
  assert.deepEqual(outlineBounds(out), [0, 0, 400, 400]);
});

test("full rounding survives a move, and drawn circles still have no corners", () => {
  const sq = [rectangleContour(0, 0, 400, 400)];
  const full = roundCornersToRadius(sq, all(sq), 200).contours;
  assert.deepEqual(radii(moveSelection(full, all(full), 30, -10)), [200, 200, 200, 200]);
  assert.equal(liveCorners([ellipseContour(0, 0, 400, 400)]).length, 0);
});

test("a corner alone may use nearly the whole side, but a sharp neighbour stays", () => {
  const sq = [rectangleContour(0, 0, 400, 400)];
  const out = roundCornersToRadius(sq, new Set([at(sq[0], 400, 400)]), 1000).contours;
  assert.deepEqual(radii(out), [360]);
  for (const [x, y] of [[0, 0], [400, 0], [0, 400]]) at(out[0], x, y);
});

test("odd sides and slanted shapes stay symmetric and editable", () => {
  const odd = [rectangleContour(0, 0, 401, 401)];
  const full = setCornerRadius(odd, all(odd), 999);
  assert.equal(radii(full.contours).length, 4);
  assert.deepEqual(radii(setCornerRadius(full.contours, full.sel, 40).contours), [40, 40, 40, 40]);

  const diamond = [poly([[0, 0], [150, 260], [300, 0], [150, -260]])];
  for (const r of [80, 120, 1000]) {
    const got = radii(roundCornersToRadius(diamond, all(diamond), r).contours);
    assert.equal(got.length, 4, `radius ${r}: ${got}`);
    assert.ok(Math.abs(got[0] - got[2]) <= 2 && Math.abs(got[1] - got[3]) <= 2, `radius ${r}: ${got}`);
  }
});

test("the ends of an open path stay put", () => {
  const z = [poly([[0, 0], [0, 200], [200, 200], [200, 0]], false)];
  const out = roundCornersToRadius(z, all(z), 500).contours;
  assert.deepEqual(radii(out), [100, 100]);
  assert.deepEqual([out[0].points[0].x, out[0].points[0].y], [0, 0]);
  const last = out[0].points.at(-1)!;
  assert.deepEqual([last.x, last.y], [200, 0]);
  const { base } = prepareCorners(out, all(out));
  assert.equal(base[0].points.length, 4);
});

test("a curved side with both ends rounded is trimmed at both", () => {
  const dome: Contour = { closed: true, points: [
    { x: 0, y: 0, type: "line" }, { x: 0, y: 100, type: "line" }, { x: 60, y: 160 }, { x: 240, y: 160 }, { x: 300, y: 100, type: "curve" }, { x: 300, y: 0, type: "line" },
  ] };
  const out = roundCornersToRadius([dome], new Set([key(0, 1), key(0, 4)]), 40).contours[0];
  const mirrored = ons(out).map((p) => `${300 - p.x},${p.y}`).sort();
  assert.deepEqual(ons(out).map((p) => `${p.x},${p.y}`).sort(), mirrored);
});

test("big ink traps are equally wide", () => {
  // A plus sign has four inner corners; opposite arms must come out alike.
  const plus = [poly([[100, 0], [100, 100], [0, 100], [0, 200], [100, 200], [100, 300], [200, 300], [200, 200], [300, 200], [300, 100], [200, 100], [200, 0]])];
  const { contours, changed } = inkTraps(plus, all(plus), 1000, 10);
  assert.equal(changed, 4);
  const pts = ons(contours[0]).map((p) => `${p.x},${p.y}`).sort();
  assert.deepEqual(ons(contours[0]).map((p) => `${300 - p.x},${p.y}`).sort(), pts);
});

test("rounded corners that are not square are recognized at their own radius", () => {
  // Corners of 60 and 120 degrees.
  const diamond = [poly([[0, 0], [150, 260], [300, 0], [150, -260]])];
  const got = setCornerRadius(diamond, all(diamond), 60);
  for (const r of radii(got.contours)) assert.ok(Math.abs(r - 60) <= 2, `${r}`);
  assert.equal(radii(got.contours).length, 4);
  const sharp = setCornerRadius(got.contours, got.sel, 0).contours[0];
  assert.equal(sharp.points.length, 4);
  for (const p of sharp.points) assert.ok(diamond[0].points.some((q) => Math.hypot(p.x - q.x, p.y - q.y) <= 2));
});
