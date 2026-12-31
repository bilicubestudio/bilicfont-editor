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
].map((v) => Math.round(v) + 0);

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

test("a broad pen keeps its shape along a path with width points", () => {
  // A vertical line with the pen held flat (angle 0): the stroke is the pen's full length across.
  // Butt ends: cut off square at the path's ends.
  const flat = widthPolygons(line(80, 80), 80, "butt", { nib: "flat", angle: 0, ratio: 0.2 })!;
  assert.equal(flat.length, 1);
  assert.deepEqual(bbox(flat[0]), [-40, 0, 40, 400]);
  // Round ends: as wide as the pen covers there.
  const round = widthPolygons(line(80, 80), 80, "round", { nib: "flat", angle: 0, ratio: 0.2 })!;
  assert.deepEqual(bbox(round[0]), [-40, -40, 40, 440]);
  // Held along the line (angle 90): only the pen's thickness across, and no blade sticking out at the ends.
  const thin = widthPolygons(line(80, 80), 80, "round", { nib: "flat", angle: 90, ratio: 0.2 })!;
  assert.deepEqual(bbox(thin[0]), [-8, -8, 8, 408]);
  // Width points scale the whole pen; each nib gives one clean outline, and nibs differ from the round pen.
  for (const nib of ["flat", "rounded", "oval"] as const) {
    const loops = widthPolygons(line(40, 120), 80, "round", { nib, angle: 30, ratio: 0.2 })!;
    assert.equal(loops.length, 1, nib);
    assert.ok(widthOutlines(line(40, 120), 80, "round", { nib, angle: 30, ratio: 0.2 }).length === 1, nib);
    const [x0, , x1] = bbox(loops[0]);
    assert.ok(x1 - x0 < 120, `${nib} is narrower across than the round pen`);
  }
});

test("a broad pen on a curve with fast width changes gives one clean outline", () => {
  // The s skeleton, its width growing fast from the top end and falling to the bottom one.
  const ws = [80, 200, 220, 120];
  let k = 0;
  const pts = [[360, 312, "move"], [340, 341], [283, 405], [200, 369, "curve"], [117, 334], [60, 253], [290, 169, "curve"], [438, 105], [245, -33], [140, 55, "curve"]];
  const s: Contour = { closed: false, points: pts.map(([x, y, type]) => (type ? { x: x as number, y: y as number, type: type as "move" | "curve", w: ws[k++] } : { x: x as number, y: y as number })) };
  for (const nib of ["flat", "rounded", "oval"] as const)
    for (const cap of ["round", "butt", "square"] as const) assert.equal(widthPolygons(s, 80, cap, { nib, angle: 30, ratio: 0.2 })!.length, 1, `${nib} ${cap}`);
});
