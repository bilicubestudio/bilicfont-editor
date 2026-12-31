// Width tool on a curve far tighter than the stroke: the outline is the clean edge of the swept pen, with no
// folds, ears or loops left of the offset lines, both in the preview and after Expand.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { widthOutlines, widthPolygons } from "../src/editor/widthStroke.ts";

type Pt = { x: number; y: number };

// An arch with a tight top (radius about 31) and a width peak of 220 there: 3.5 times the radius, so the inner
// edge folds over itself and over the other leg.
const arch = (peak: number): Contour => ({
  closed: false,
  points: [
    { x: 0, y: 0, type: "move", w: 40 }, { x: 0, y: 160 }, { x: 40, y: 200 }, { x: 60, y: 200, type: "curve", w: peak },
    { x: 80, y: 200 }, { x: 120, y: 160 }, { x: 120, y: 0, type: "curve", w: 40 },
  ],
});

/** Points along the path's curves. */
function pathSamples(c: Contour): Pt[] {
  const p = c.points;
  const out: Pt[] = [];
  for (let i = 0; i + 3 < p.length; i += 3)
    for (let k = 0; k <= 64; k++) {
      const t = k / 64, u = 1 - t;
      out.push({
        x: u * u * u * p[i].x + 3 * u * u * t * p[i + 1].x + 3 * u * t * t * p[i + 2].x + t * t * t * p[i + 3].x,
        y: u * u * u * p[i].y + 3 * u * u * t * p[i + 1].y + 3 * u * t * t * p[i + 2].y + t * t * t * p[i + 3].y,
      });
    }
  return out;
}

/** Proper crossings between edges of all the loops (shared corners don't count). */
function crossings(loops: Pt[][]): number {
  const edges = loops.flatMap((l) => l.map((p, i) => [p, l[(i + 1) % l.length]] as const));
  let n = 0;
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const [a, b] = edges[i];
      const [c, d] = edges[j];
      const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
      if (Math.abs(den) < 1e-12) continue;
      const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
      const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
      if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) n++;
    }
  return n;
}

/** Nonzero winding of a point in the loops. */
function winding(loops: Pt[][], p: Pt): number {
  let w = 0;
  for (const l of loops)
    l.forEach((a, i) => {
      const b = l[(i + 1) % l.length];
      if (a.y <= p.y) {
        if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) w++;
      } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) w--;
    });
  return w;
}

test("a stroke far wider than its curve has a clean outline", () => {
  const loops = widthPolygons(arch(220), 40, "round")!;
  assert.ok(loops.length >= 1);
  assert.equal(crossings(loops), 0);
});

test("everything the pen covers is filled, and nothing else", () => {
  const loops = widthPolygons(arch(220), 40, "round")!;
  // Under the apex the pen (110 around the top) covers the whole gap between the legs.
  for (const p of [{ x: 60, y: 200 }, { x: 60, y: 150 }, { x: 60, y: 110 }, { x: 0, y: 20 }, { x: 120, y: 20 }])
    assert.notEqual(winding(loops, p), 0, `${p.x},${p.y} should be filled`);
  // Well away from the pen: empty. And no edge reaches past the widest pen.
  for (const p of [{ x: 60, y: 20 }, { x: 60, y: 340 }, { x: -60, y: 100 }]) assert.equal(winding(loops, p), 0, `${p.x},${p.y} should be empty`);
  const path = pathSamples(arch(220));
  for (const l of loops)
    for (const p of l) assert.ok(Math.min(...path.map((q) => Math.hypot(p.x - q.x, p.y - q.y))) <= 111, `${p.x},${p.y} is past the pen`);
  // Filled once, never twice: the edge has no ears folded back over the shape.
  for (const l of loops) for (const p of l) {
    for (const [dx, dy] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) assert.ok(Math.abs(winding(loops, { x: p.x + dx, y: p.y + dy })) <= 1);
  }
});

test("a hole between the legs stays a hole", () => {
  // A narrower peak covers the top but leaves room between the legs lower down.
  const loops = widthPolygons(arch(90), 40, "butt")!;
  assert.equal(crossings(loops), 0);
  assert.equal(winding(loops, { x: 60, y: 60 }), 0);
  assert.notEqual(winding(loops, { x: 60, y: 200 }), 0);
});

test("Expand gives the same clean shape as smooth contours", () => {
  const out = widthOutlines(arch(220), 40, "round");
  assert.ok(out.length >= 1);
  for (const c of out) assert.equal(c.closed, true);
  const pts = out.map((c) => c.points.filter((p) => p.type));
  assert.equal(crossings(pts), 0);
  assert.notEqual(winding(pts, { x: 60, y: 150 }), 0);
});

// Measured off Erry's screen: an arch from ends 20 wide to 245 at the top, the top only a little rounder than the
// pen is wide. A round pen covers every point within its half width of the top, so there is no notch under it.
const ersArch = (): Contour => ({
  closed: false,
  points: [
    { x: 28, y: 245, type: "move" }, { x: 89, y: 325 }, { x: 93, y: 482 }, { x: 209, y: 485, type: "curve", w: 245 },
    { x: 326, y: 488 }, { x: 320, y: 273 }, { x: 370, y: 255, type: "curve" },
  ],
});

test("no notch under a wide top: the whole round pen is covered", () => {
  const loops = widthPolygons(ersArch(), 20, "round")!;
  assert.equal(crossings(loops), 0);
  for (let k = 0; k < 72; k++) {
    const a = (2 * Math.PI * k) / 72;
    const p = { x: 209 + Math.cos(a) * 120, y: 485 + Math.sin(a) * 120 };
    assert.notEqual(winding(loops, p), 0, `${p.x.toFixed(0)},${p.y.toFixed(0)} is inside the pen at the top`);
  }
  for (const l of loops) for (const p of l) for (const [dx, dy] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]])
    assert.ok(Math.abs(winding(loops, { x: p.x + dx, y: p.y + dy })) <= 1);
});
