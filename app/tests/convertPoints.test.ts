// Convert to corner / smooth for the selected points, as in the Control bar of vector apps.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { convertPoints, key } from "../src/editor/geometry.ts";

// A triangle of straight lines: (0,0) -> (100,0) -> (50,100).
const triangle = (): Contour => ({
  closed: true,
  points: [
    { x: 0, y: 0, type: "line", smooth: false },
    { x: 100, y: 0, type: "line", smooth: false },
    { x: 50, y: 100, type: "line", smooth: false },
  ],
});

test("smooth gives a corner between two lines aligned handles along the neighbours' chord", () => {
  const c = convertPoints([triangle()], new Set([key(0, 2)]), "smooth")[0];
  const apex = c.points.find((p) => p.x === 50 && p.y === 100)!;
  assert.equal(apex.smooth, true);
  assert.equal(apex.type, "curve");
  const i = c.points.indexOf(apex);
  const hin = c.points[i - 1];
  const hout = c.points[(i + 1) % c.points.length];
  // Chord from (100,0) to (0,0) is horizontal, so both handles sit level with the apex.
  assert.equal(hin.y, 100);
  assert.equal(hout.y, 100);
  assert.ok(hin.x > 50 && hout.x < 50);
  assert.equal(c.points.filter((p) => p.type).length, 3);
});

test("corner pulls the handles into the point and straightens segments left with no handles", () => {
  const smooth = convertPoints([triangle()], new Set([key(0, 2)]), "smooth");
  const apexKey = key(0, smooth[0].points.findIndex((p) => p.x === 50 && p.y === 100));
  const back = convertPoints(smooth, new Set([apexKey]), "corner")[0];
  assert.deepEqual(back.points.map((p) => [p.x, p.y, p.type]), triangle().points.map((p) => [p.x, p.y, p.type]));
  assert.equal(back.points[2].smooth, false);
});

test("handles only go where there is a neighbour on an open path", () => {
  const open: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 100, y: 0, type: "line" }, { x: 200, y: 50, type: "line" }] };
  const c = convertPoints([open], new Set([key(0, 0), key(0, 1)]), "smooth")[0];
  assert.equal(c.points[0].type, "move");
  assert.equal(c.points.filter((p) => p.type).length, 3);
  assert.ok(c.points.find((p) => p.x === 100 && p.y === 0)!.smooth);
});

test("rounding to a radius: a square corner of radius 20 starts 20 along each side", async () => {
  const { roundCornersToRadius } = await import("../src/editor/corners.ts");
  const square: Contour = {
    closed: true,
    points: [
      { x: 0, y: 0, type: "line", smooth: false },
      { x: 100, y: 0, type: "line", smooth: false },
      { x: 100, y: 100, type: "line", smooth: false },
      { x: 0, y: 100, type: "line", smooth: false },
    ],
  };
  const r = roundCornersToRadius([square], new Set([key(0, 1), key(0, 2)]), 20);
  assert.equal(r.changed, 2);
  const ons = r.contours[0].points.filter((p) => p.type).map((p) => [p.x, p.y]);
  for (const p of [[80, 0], [100, 20], [100, 80], [80, 100]]) assert.ok(ons.some((q) => q[0] === p[0] && q[1] === p[1]), `missing ${p}`);
});

test("corner widgets sit on the bisector of selected corners only", async () => {
  const { cornerWidgets } = await import("../src/editor/corners.ts");
  const c: Contour = {
    closed: true,
    points: [
      { x: 0, y: 0, type: "line", smooth: false },
      { x: 100, y: 0, type: "line", smooth: false },
      { x: 100, y: 100, type: "line", smooth: true },
    ],
  };
  const ws = cornerWidgets([c], new Set([key(0, 0), key(0, 2)]));
  assert.equal(ws.length, 1); // the smooth point gets none
  // The corner at the origin is 45 degrees between (100,0) and (100,100): bisector at 22.5 degrees.
  assert.ok(Math.abs(Math.atan2(ws[0].dir.y, ws[0].dir.x) - Math.PI / 8) < 1e-9);
});

import { cornerWidgets, liveCorners, roundCornersToRadius, setCornerRadius } from "../src/editor/corners.ts";
import { ellipseContour, rectangleContour } from "../src/editor/geometry.ts";

test("a rounded corner is found again and can be re-rounded or sharpened", () => {
  const square = [rectangleContour(0, 0, 400, 400)];
  const corner = square[0].points.findIndex((p) => p.x === 400 && p.y === 400);
  const rounded = roundCornersToRadius(square, new Set([`0:${corner}` as const]), 50).contours;
  const lc = liveCorners(rounded);
  assert.equal(lc.length, 1);
  assert.deepEqual([Math.round(lc[0].at.x), Math.round(lc[0].at.y), lc[0].r], [400, 400, 50]);
  const ends = new Set([`0:${lc[0].a}` as const]);
  assert.equal(cornerWidgets(rounded, ends)[0].r, 50);

  const bigger = setCornerRadius(rounded, ends, 120);
  const again = liveCorners(bigger.contours);
  assert.equal(again.length, 1);
  assert.equal(again[0].r, 120);
  assert.equal(bigger.sel.size, 2); // both ends stay selected, so the widget stays

  const sharp = setCornerRadius(rounded, ends, 0);
  assert.equal(sharp.contours[0].points.length, 4);
  assert.ok(sharp.contours[0].points.some((p) => p.x === 400 && p.y === 400));
  assert.equal(liveCorners(sharp.contours).length, 0);
});

test("circles and ellipses are not rounded corners", () => {
  assert.equal(liveCorners([ellipseContour(0, 0, 300, 300)]).length, 0);
  assert.equal(liveCorners([ellipseContour(0, 0, 500, 200)]).length, 0);
});

test("a radius too big for the sides still gives a symmetric, re-editable arc", () => {
  const box = [rectangleContour(87, -3, 512, 611)];
  const pi = box[0].points.findIndex((p) => p.x === 512 && p.y === 611);
  const out = roundCornersToRadius(box, new Set([`0:${pi}` as const]), 400).contours;
  const lc = liveCorners(out);
  assert.equal(lc.length, 1);
  assert.deepEqual([Math.round(lc[0].at.x), Math.round(lc[0].at.y)], [512, 611]);
});

test("a corner between curves, beside a circle's arc, stays a live corner after rounding", () => {
  // The corner at the top: an S-curve comes up into it, a quarter circle leaves it.
  const shape: Contour[] = [{ closed: true, points: [
    { x: 0, y: 400, type: "curve", smooth: false },
    { x: 221, y: 400 }, { x: 400, y: 221 }, { x: 400, y: 0, type: "curve", smooth: false },
    { x: -300, y: 100, type: "line", smooth: false },
    { x: -100, y: 100 }, { x: 0, y: 250 },
  ] }];
  const rounded = roundCornersToRadius(shape, new Set(["0:0" as const]), 40).contours;
  const lc = liveCorners(rounded);
  assert.equal(lc.length, 1);
  assert.ok(Math.hypot(lc[0].at.x, lc[0].at.y - 400) < 25, `corner near the old one, got ${JSON.stringify(lc[0].at)}`);
  assert.ok(Math.abs(lc[0].r - 40) <= 12, `radius about 40, got ${lc[0].r}`);
  // Dragging it again re-rounds it, and it stays live.
  const ends = new Set([`0:${lc[0].a}` as const]);
  const bigger = setCornerRadius(rounded, ends, 80);
  const again = liveCorners(bigger.contours);
  assert.equal(again.length, 1);
  assert.ok(again[0].r > lc[0].r, `bigger radius, got ${again[0].r}`);
});

test("a sharp corner of a teardrop keeps its widget however far it is rounded", async () => {
  const { prepareCorners, cornerSelection } = await import("../src/editor/corners.ts");
  const drop: Contour[] = [{ closed: true, points: [
    { x: 180, y: 700, type: "curve", smooth: false },
    { x: 320, y: 650 }, { x: 460, y: 560 }, { x: 460, y: 450, type: "curve", smooth: true },
    { x: 460, y: 300 }, { x: 300, y: 270 }, { x: 220, y: 280, type: "curve", smooth: true },
    { x: 100, y: 300 }, { x: 60, y: 420 }, { x: 90, y: 470, type: "curve", smooth: true },
    { x: 150, y: 560 }, { x: 200, y: 640 },
  ] }];
  const { base, keys, targets } = prepareCorners(drop, new Set(["0:0" as const]));
  for (const r of [5, 15, 30, 50]) {
    const out = roundCornersToRadius(base, keys, r).contours;
    assert.ok(cornerSelection(out, targets).size === 2, `radius ${r}: the rounded corner stays selected`);
  }
});
