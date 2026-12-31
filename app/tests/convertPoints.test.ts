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
