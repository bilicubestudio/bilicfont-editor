import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { fillOriented, ringInside, withCounters } from "../src/editor/geometry.ts";

const poly = (pts: [number, number][]): Contour => ({ closed: true, points: pts.map(([x, y]) => ({ x, y, type: "line" as const })) });
const area = (c: Contour) => c.points.reduce((a, p, i) => a + p.x * c.points[(i + 1) % c.points.length].y - c.points[(i + 1) % c.points.length].x * p.y, 0) / 2;

// An A without its bar (one contour, drawn clockwise) and a bar over it whose corners all sit in the legs.
const legs = poly([[467, 0], [417, 0], [250, 434], [83, 0], [33, 0], [224, 500], [275, 500]]);
const bar = poly([[134, 160], [134, 200], [367, 200], [367, 160]]);

test("a bar with its corners in the legs of an A is not inside the A", () => {
  assert.equal(ringInside(bar.points, legs.points), false);
});

test("the bar over an A fills like the A, whichever way both were drawn", () => {
  const [a, b] = fillOriented([legs, bar]);
  assert.ok(area(a) > 0 && area(b) > 0);
});

test("a shape wholly inside another is still its counter", () => {
  const outer = poly([[0, 0], [100, 0], [100, 100], [0, 100]]);
  const inner = poly([[30, 30], [70, 30], [70, 70], [30, 70]]);
  assert.equal(ringInside(inner.points, outer.points), true);
  const [o, i] = fillOriented([outer, inner]);
  assert.ok(area(o) > 0 && area(i) < 0);
});

test("the bar is no counter of the A when the A is moved", () => {
  const reversedBar = poly([[134, 160], [367, 160], [367, 200], [134, 200]]);
  assert.deepEqual(withCounters([legs, reversedBar], 0), [0]);
});
