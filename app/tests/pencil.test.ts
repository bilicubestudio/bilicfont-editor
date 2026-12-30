// Pencil: a freehand stroke becomes a tidy bezier contour. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitPencil } from "../src/editor/pencil.ts";
import { flattenOutline, isOn } from "../src/editor/geometry.ts";
import type { Contour } from "../src/engine.ts";

type Pt = { x: number; y: number };
const ons = (c: Contour) => c.points.filter(isOn);

/** Largest distance from any stroke sample to the drawn contour. */
function deviation(c: Contour, samples: Pt[]): number {
  const poly = flattenOutline(c);
  const seg = (p: Pt, a: Pt, b: Pt) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  };
  return Math.max(...samples.map((p) => Math.min(...poly.slice(1).map((b, i) => seg(p, poly[i], b)))));
}

function area(c: Contour): number {
  const poly = flattenOutline(c);
  return poly.reduce((s, p, i) => s + p.x * poly[(i + 1) % poly.length].y - poly[(i + 1) % poly.length].x * p.y, 0) / 2;
}

test("a straight stroke becomes one line segment", () => {
  const pts = Array.from({ length: 30 }, (_, i) => ({ x: i * 10, y: 100 + (i % 2 ? 0.6 : -0.6) }));
  const c = fitPencil(pts, 3, 10)!;
  assert.equal(c.closed, false);
  assert.equal(c.points.length, 2);
  assert.equal(c.points[0].type, "move");
});

test("a circle drawn back to its start closes, smooth, clockwise and close to the stroke", () => {
  const pts = Array.from({ length: 120 }, (_, i) => {
    const a = (i / 120) * Math.PI * 2;
    return { x: 300 + 200 * Math.cos(a) + Math.sin(i * 7) * 0.8, y: 300 + 200 * Math.sin(a) + Math.cos(i * 5) * 0.8 };
  });
  const c = fitPencil([...pts, { x: pts[0].x + 3, y: pts[0].y - 2 }], 3, 10)!;
  assert.equal(c.closed, true);
  assert.equal(ons(c).length, 4, "a circle should have its four extremes");
  // Points on the extremes have horizontal or vertical handles.
  c.points.forEach((p, i) => {
    if (!isOn(p)) return;
    const h = c.points[(i + 1) % c.points.length];
    assert.ok(Math.abs(h.x - p.x) <= 1 || Math.abs(h.y - p.y) <= 1, `handle of (${p.x}, ${p.y}) is not on an axis`);
  });
  assert.ok(ons(c).every((p) => p.smooth));
  assert.ok(area(c) < 0, "not clockwise");
  assert.ok(deviation(c, pts) < 6, `deviation ${deviation(c, pts)}`);
});

test("a sharp turn stays a corner", () => {
  const down = Array.from({ length: 20 }, (_, i) => ({ x: 0, y: 400 - i * 20 }));
  const across = Array.from({ length: 20 }, (_, i) => ({ x: (i + 1) * 20, y: 20 }));
  const c = fitPencil([...down, ...across], 3, 10)!;
  assert.equal(ons(c).length, 3);
  assert.equal(ons(c)[1].smooth, false);
  assert.deepEqual([Math.round(ons(c)[1].x / 10), Math.round(ons(c)[1].y / 10)], [0, 2]);
});

test("a coarse circle, as fast mouse moves give it, still gets four points", () => {
  const pts = Array.from({ length: 41 }, (_, i) => {
    const a = Math.PI / 2 - (i / 40) * Math.PI * 2;
    return { x: 700 + 120 * Math.cos(a) + (i % 3 === 0 ? 1 : 0), y: 450 + 120 * Math.sin(a) };
  });
  const c = fitPencil(pts, 3, 10)!;
  assert.equal(c.closed, true);
  assert.equal(ons(c).length, 4);
  assert.ok(deviation(c, pts) < 6, `deviation ${deviation(c, pts)}`);
});

test("a wavy stroke needs far fewer points than it has samples", () => {
  const pts = Array.from({ length: 200 }, (_, i) => ({ x: i * 3, y: 200 + 80 * Math.sin(i / 20) }));
  const c = fitPencil(pts, 3, 10)!;
  assert.ok(ons(c).length <= 10, `${ons(c).length} points`);
  assert.ok(deviation(c, pts) < 5, `deviation ${deviation(c, pts)}`);
  assert.equal(fitPencil([{ x: 0, y: 0 }], 3, 10), null);
});

test("a closed teardrop keeps its one corner, wherever the stroke started", () => {
  // Round bottom, pointed top at (300, 600).
  const tip = { x: 300, y: 600 };
  const loop: Pt[] = [];
  for (let i = 0; i <= 30; i++) loop.push({ x: 300 - i * 5, y: 600 - i * 10 }); // down the left side
  for (let i = 1; i < 60; i++) {
    const a = Math.PI + (i / 60) * Math.PI; // around the bottom
    loop.push({ x: 300 + 150 * Math.cos(a), y: 300 + 150 * Math.sin(a) });
  }
  for (let i = 30; i >= 1; i--) loop.push({ x: 300 + i * 5, y: 600 - i * 10 }); // up the right side
  for (const start of [0, 45]) {
    const stroke = [...loop.slice(start), ...loop.slice(0, start)];
    const c = fitPencil([...stroke, { ...stroke[0], x: stroke[0].x + 2 }], 3, 10)!;
    assert.equal(c.closed, true);
    const corners = ons(c).filter((p) => !p.smooth);
    assert.ok(corners.some((p) => dist(p, tip) < 8), `no corner at the tip (start ${start})`);
  }
});

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
