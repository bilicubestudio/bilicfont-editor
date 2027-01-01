// Live ink traps: a cut ink trap keeps its size and depth, and can be cut again or put back.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { inkTraps, liveTraps, setInkTraps } from "../src/editor/corners.ts";
import { contourKeys, isOn, key, type PointKey } from "../src/editor/geometry.ts";

const poly = (pts: number[][]): Contour => ({ closed: true, points: pts.map(([x, y]) => ({ x, y, type: "line" as const })) });
// The same plus sign the ink trap tool is tested on: four inner corners.
const plus = [poly([[100, 0], [100, 100], [0, 100], [0, 200], [100, 200], [100, 300], [200, 300], [200, 200], [300, 200], [300, 100], [200, 100], [200, 0]])];
const all = (cs: Contour[]) => contourKeys(cs, [0]);
const keyAt = (c: Contour, x: number, y: number): PointKey => {
  const i = c.points.findIndex((p) => isOn(p) && p.x === x && p.y === y);
  assert.ok(i >= 0, `no point at ${x},${y}`);
  return key(0, i);
};

test("a cut ink trap is found again with its size, depth and corner", () => {
  const cut = inkTraps(plus, all(plus), 20, 15).contours;
  const traps = liveTraps(cut);
  assert.equal(traps.length, 4);
  for (const t of traps) {
    assert.equal(t.size, 20);
    assert.equal(t.depth, 15); // the values it was cut with, not a rounded measurement
    assert.ok([[100, 100], [100, 200], [200, 200], [200, 100]].some(([x, y]) => Math.hypot(t.at.x - x, t.at.y - y) <= 1));
  }
  assert.equal(cut[0].points.filter((p) => p.trap).length, 4);
});

test("a picked ink trap is cut again at a new size and depth, and stays picked", () => {
  const cut = inkTraps(plus, new Set([keyAt(plus[0], 100, 100)]), 20, 15).contours;
  const [t] = liveTraps(cut);
  const picked = new Set([key(0, t.d)]);
  const again = setInkTraps(cut, picked, 40, 30);
  assert.equal(again.changed, 1);
  assert.equal(again.recut, 1);
  const traps = liveTraps(again.contours);
  assert.equal(traps.length, 1);
  assert.equal(traps[0].size, 40);
  assert.equal(traps[0].depth, 30);
  // Same number of points as one trap: the old trap was put back before the new cut.
  assert.equal(again.contours[0].points.length, plus[0].points.length + 2);
  assert.equal(liveTraps(again.contours, again.sel).length, 1);
});

test("re-cutting every trap of a shape keeps it symmetric", () => {
  const cut = inkTraps(plus, all(plus), 20, 15).contours;
  const again = setInkTraps(cut, all(cut), 35, 25).contours;
  assert.equal(liveTraps(again).length, 4);
  const pts = again[0].points.map((p) => `${p.x},${p.y}`).sort();
  assert.deepEqual(again[0].points.map((p) => `${300 - p.x},${p.y}`).sort(), pts);
});

test("a plain corner and a trap picked together are both cut at the new values", () => {
  const cut = inkTraps(plus, new Set([keyAt(plus[0], 100, 100)]), 20, 15).contours;
  const [t] = liveTraps(cut);
  const sel = new Set([key(0, t.a), keyAt(cut[0], 200, 200)]);
  const r = setInkTraps(cut, sel, 30, 20);
  assert.equal(r.changed, 2);
  assert.deepEqual(liveTraps(r.contours).map((x) => x.size), [30, 30]);
});

test("a trap whose sides were moved off is no longer live", () => {
  const cut = inkTraps(plus, new Set([keyAt(plus[0], 100, 100)]), 20, 15).contours;
  const [t] = liveTraps(cut);
  // Drag the deep point outside the shape: it no longer cuts in.
  const moved: Contour[] = [{ ...cut[0], points: cut[0].points.map((p, i) => (i === t.d ? { ...p, x: 60, y: 60 } : p)) }];
  assert.equal(liveTraps(moved).length, 0);
});
