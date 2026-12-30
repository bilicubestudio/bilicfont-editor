import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { continueStroke } from "../src/editor/pencil.ts";

const open = (...xy: [number, number][]): Contour => ({
  closed: false,
  points: xy.map(([x, y], i) => ({ x, y, type: i ? "line" : "move", smooth: false })),
});
const ons = (c: Contour) => c.points.filter((p) => p.type).map((p) => [p.x, p.y]);

test("a stroke from the end of an open path carries it on", () => {
  const path = open([0, 0], [100, 0]);
  const r = continueStroke([path], open([102, 1], [100, 100]), 10)!;
  assert.equal(r.contours.length, 1);
  assert.deepEqual(ons(r.contours[0]), [[0, 0], [100, 0], [100, 100]]);
  assert.equal(r.contours[0].closed, false);
});

test("from the start of a path, or ending on an end, joins the right way round", () => {
  const r = continueStroke([open([0, 0], [100, 0])], open([0, 100], [1, 2]), 10)!; // ends on the path's start
  assert.deepEqual(ons(r.contours[0]), [[100, 0], [0, 0], [0, 100]]);
  const s = continueStroke([open([0, 0], [100, 0])], open([-1, 1], [0, -100]), 10)!; // starts on the path's start
  assert.deepEqual(ons(s.contours[0]), [[100, 0], [0, 0], [0, -100]]);
});

test("ending on the path's other end closes it, clockwise", () => {
  const r = continueStroke([open([0, 0], [0, 100], [100, 100])], open([100, 99], [100, 0], [1, 0]), 10)!;
  const c = r.contours[0];
  assert.equal(c.closed, true);
  assert.equal(ons(c).length, 4);
  const poly = ons(c);
  const area = poly.reduce((s, p, i) => s + p[0] * poly[(i + 1) % 4][1] - poly[(i + 1) % 4][0] * p[1], 0);
  assert.ok(area < 0, "outer contour runs clockwise");
});

test("between two open paths it joins them into one; far from any end it is left alone", () => {
  const r = continueStroke([open([0, 0], [100, 0]), open([200, 0], [300, 0])], open([100, 0], [150, 50], [200, 1]), 10)!;
  assert.equal(r.contours.length, 1);
  assert.deepEqual(ons(r.contours[0]), [[0, 0], [100, 0], [150, 50], [200, 0], [300, 0]]);
  assert.equal(continueStroke([open([0, 0], [100, 0])], open([50, 50], [60, 90]), 10), null);
  assert.equal(continueStroke([{ ...open([0, 0], [100, 0], [100, 100]), closed: true }], open([0, 0], [0, -90]), 10), null);
});
