// Selection tool: a click on a shape takes its counters with it, so an O moves whole. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { withCounters } from "../src/editor/geometry.ts";

type P = [number, number];
const poly = (pts: P[]): Contour => ({ closed: true, points: pts.map(([x, y]) => ({ x, y, type: "line" as const })) });
// Clockwise in y-up is an outline, counterclockwise a counter, as in a font.
const outer = (x0: number, y0: number, x1: number, y1: number) => poly([[x0, y0], [x0, y1], [x1, y1], [x1, y0]]);
const hole = (x0: number, y0: number, x1: number, y1: number) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);

test("an outline brings the counters inside it; a counter comes alone", () => {
  // An O and, beside it, a B with two counters.
  const cs = [outer(0, 0, 100, 100), hole(20, 20, 80, 80), outer(200, 0, 300, 200), hole(220, 20, 280, 90), hole(220, 110, 280, 180)];
  assert.deepEqual(withCounters(cs, 0), [0, 1]);
  assert.deepEqual(withCounters(cs, 2), [2, 3, 4]);
  assert.deepEqual(withCounters(cs, 1), [1]);
});

test("a shape inside a counter is a shape of its own, and so is one that only overlaps", () => {
  // A ring with a dot in its counter (runs like an outline), and a square across the ring's edge.
  const cs = [outer(0, 0, 100, 100), hole(20, 20, 80, 80), outer(40, 40, 60, 60), outer(90, 40, 140, 60)];
  assert.deepEqual(withCounters(cs, 0), [0, 1]);
  assert.deepEqual(withCounters(cs, 2), [2]);
  assert.deepEqual(withCounters(cs, 3), [3]);
  assert.deepEqual(withCounters(cs, 1), [1]); // the counter, without the dot in it
});

test("open paths and contours drawn the same way are left out", () => {
  const open: Contour = { closed: false, points: [{ x: 30, y: 30, type: "move" }, { x: 60, y: 60, type: "line" }] };
  const cs = [outer(0, 0, 100, 100), open, outer(20, 20, 80, 80)];
  assert.deepEqual(withCounters(cs, 0), [0]);
});

test("a stroke skeleton is no shape: it has no counters and is no counter", () => {
  const sk = { ...hole(20, 20, 80, 80), stroke: true };
  assert.deepEqual(withCounters([outer(0, 0, 100, 100), sk], 0), [0]);
  assert.deepEqual(withCounters([{ ...outer(0, 0, 100, 100), stroke: true }, hole(20, 20, 80, 80)], 0), [0]);
});
