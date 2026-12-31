// Width tool geometry: widths at anchors, evened out between them, and the stroke outline.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { anchorWidths, profiled, widthOutlines, widthPolygons } from "../src/editor/widthStroke.ts";

/** The stroke as one polygon: these strokes have no holes. */
const one = (c: Contour, base: number, cap: "butt" | "round" | "square") => {
  const loops = widthPolygons(c, base, cap)!;
  assert.equal(loops.length, 1);
  return loops[0];
};

const bbox = (pts: { x: number; y: number }[]) => [
  Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y)),
].map(Math.round);

const line = (w0?: number, w1?: number): Contour => ({
  closed: false,
  points: [{ x: 0, y: 0, type: "move", w: w0 }, { x: 0, y: 200, type: "line" }, { x: 0, y: 400, type: "line", w: w1 }],
});

test("only open paths with a width are profiled", () => {
  assert.equal(profiled(line()), false);
  assert.equal(profiled(line(40)), true);
  assert.equal(profiled({ ...line(40), closed: true }), false);
});

test("widths even out between set anchors; ends default to the bar width", () => {
  assert.deepEqual(anchorWidths(line(40, 120), 80), [40, 80, 120]);
  assert.deepEqual(anchorWidths(line(40), 80), [40, 60, 80]);
});

test("the outline tapers from 40 to 120 with butt caps", () => {
  const poly = one(line(40, 120), 80, "butt")!;
  assert.deepEqual(bbox(poly), [-60, 0, 60, 400]);
  const near = (y: number) => Math.max(...poly.filter((p) => Math.abs(p.y - y) < 1).map((p) => p.x));
  assert.equal(Math.round(near(0)), 20);
  const round = one(line(40, 120), 80, "round")!;
  assert.deepEqual(bbox(round), [-60, -20, 60, 460]);
  const outs = widthOutlines(line(40, 120), 80, "butt");
  assert.equal(outs.length, 1);
  const out = outs[0];
  assert.equal(out.closed, true);
  assert.deepEqual(bbox(out.points), [-60, 0, 60, 400]);
});

test("the inside of a curve tighter than the pen has no loop", () => {
  // A tight arch: radius 31 at the top, under half the 80-unit stroke; the legs stay apart.
  const arch: Contour = {
    closed: false,
    points: [
      { x: 0, y: 0, type: "move", w: 80 }, { x: 0, y: 120 }, { x: 100, y: 120 }, { x: 100, y: 0, type: "curve", w: 80 },
    ],
  };
  const poly = one(arch, 80, "butt")!;
  const n = poly.length;
  let crossings = 0;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const [a, b, c, d] = [poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n]];
      const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
      if (Math.abs(den) < 1e-12) continue;
      const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
      const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
      if (t > 1e-9 && t < 1 - 1e-9 && u > 1e-9 && u < 1 - 1e-9) crossings++;
    }
  assert.equal(crossings, 0);
});

test("the edge has no notch where the width peaks", () => {
  const peak: Contour = {
    closed: false,
    points: [{ x: 0, y: 0, type: "move", w: 20 }, { x: 0, y: 200, type: "line", w: 120 }, { x: 0, y: 400, type: "line", w: 20 }],
  };
  const poly = one(peak, 20, "butt")!.filter((p) => p.x > 0.5);
  // Along the right edge the outward slope eases to zero at the peak instead of turning sharply.
  const near = poly.filter((p) => Math.abs(p.y - 200) < 30).sort((a, b) => a.y - b.y);
  const steps = near.slice(1).map((p, i) => Math.abs(p.x - near[i].x));
  assert.ok(Math.max(...steps) < 2, `steps ${steps.map((s) => s.toFixed(1))}`);
});
