import { test } from "node:test";
import assert from "node:assert/strict";
import { boundaryLoops, inkMask, traceMask } from "../src/editor/trace.ts";

/** A mask from rows of "#" (ink) and "." (paper). */
const mask = (rows: string[]) => ({
  w: rows[0].length,
  h: rows.length,
  ink: Uint8Array.from(rows.join("").split(""), (ch) => (ch === "#" ? 1 : 0)),
});
const area = (pts: { x: number; y: number }[]) =>
  pts.reduce((s, a, i) => s + a.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * a.y, 0) / 2;

test("boundary loops: a ring gives a clockwise outer loop and a counter-clockwise hole", () => {
  const m = mask(["#####", "#...#", "#...#", "#####"]);
  const loops = boundaryLoops(m.ink, m.w, m.h);
  assert.equal(loops.length, 2);
  const areas = loops.map(area).sort((a, b) => a - b);
  assert.deepEqual(areas, [-20, 6]); // outer 5x4 clockwise (negative, y up), hole 3x2
});

test("boundary loops: cells touching at a corner stay two shapes", () => {
  const m = mask(["#.", ".#"]);
  assert.equal(boundaryLoops(m.ink, m.w, m.h).length, 2);
});

test("ink mask: dark and opaque is ink, transparent is paper", () => {
  const px = Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 100, 100, 100, 255]);
  assert.deepEqual([...inkMask(px, 4, 1, 128)], [1, 0, 0, 1]);
});

test("trace: a filled disc becomes one smooth clockwise contour of the right size", () => {
  const n = 80, r = 30;
  const rows = Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => (Math.hypot(x + 0.5 - 40, y + 0.5 - 40) < r ? "#" : ".")).join(""));
  const m = mask(rows);
  const [c, ...rest] = traceMask(m.ink, m.w, m.h, { scale: 10, origin: { x: 0, y: 0 } });
  assert.equal(rest.length, 0);
  const on = c.points.filter((p) => p.type);
  assert.ok(on.length >= 4 && on.length <= 8, `on-curve points: ${on.length}`);
  assert.ok(area(on) < 0, "clockwise");
  const xs = c.points.map((p) => p.x), ys = c.points.map((p) => p.y);
  assert.ok(Math.abs(Math.min(...xs) - 100) <= 10 && Math.abs(Math.max(...xs) - 700) <= 10, `x ${Math.min(...xs)}..${Math.max(...xs)}`);
  assert.ok(Math.abs(Math.min(...ys) - 100) <= 10 && Math.abs(Math.max(...ys) - 700) <= 10);
});

test("trace: a letter O keeps its counter, wound the other way; specks are dropped", () => {
  const n = 60;
  const rows = Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => {
      const d = Math.hypot(x + 0.5 - 30, y + 0.5 - 30);
      return (d < 25 && d > 14) || (x === 2 && y === 2) ? "#" : ".";
    }).join(""));
  const m = mask(rows);
  const cs = traceMask(m.ink, m.w, m.h, { scale: 1, origin: { x: 0, y: 0 } });
  assert.equal(cs.length, 2);
  const signs = cs.map((c) => Math.sign(area(c.points.filter((p) => p.type)))).sort();
  assert.deepEqual(signs, [-1, 1]);
});
