// Width tool geometry: widths at anchors, evened out between them, and the stroke outline.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { anchorWidths, profiled, widthOutline, widthPolygon } from "../src/editor/widthStroke.ts";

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
  const poly = widthPolygon(line(40, 120), 80, "butt")!;
  assert.deepEqual(bbox(poly), [-60, 0, 60, 400]);
  const near = (y: number) => Math.max(...poly.filter((p) => Math.abs(p.y - y) < 1).map((p) => p.x));
  assert.equal(Math.round(near(0)), 20);
  const round = widthPolygon(line(40, 120), 80, "round")!;
  assert.deepEqual(bbox(round), [-60, -20, 60, 460]);
  const out = widthOutline(line(40, 120), 80, "butt")!;
  assert.equal(out.closed, true);
  assert.deepEqual(bbox(out.points), [-60, 0, 60, 400]);
});
