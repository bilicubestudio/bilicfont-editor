// Point Reduce on a drawn edge whose handles are a unit or two long (seen while testing v0.9.0).
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { addAnchor, ellipseContour, key, reducePoints } from "../src/editor/geometry.ts";

function fromSvg(d: string): Contour {
  const n = d.match(/-?[\d.]+/g)!.map(Number);
  const points: Contour["points"] = [{ x: n[0], y: -n[1], type: "line", smooth: false }];
  for (let i = 2; i + 5 < n.length; i += 6)
    points.push({ x: n[i], y: -n[i + 1] }, { x: n[i + 2], y: -n[i + 3] }, { x: n[i + 4], y: -n[i + 5], type: "curve", smooth: true });
  return { closed: true, points };
}

const EDGE =
  "M165 -467C168 -497 176 -522 183 -545C184 -546 184 -546 184 -547C185 -548 185 -548 185 -549C187 -554 205 -594 205 -597" +
  "C207 -601 208 -605 210 -608C210 -609 211 -610 211 -611C212 -614 213 -617 215 -620C217 -625 218 -629 220 -634" +
  "C220 -636 221 -637 221 -639C222 -641 222 -643 223 -645C224 -649 225 -654 226 -658C229 -663 229 -674 230 -680" +
  "C306 -613 428 -604 439 -471C424 -470 409 -468 398 -467Z";

test("tiny rounded handles don't make every point a corner", () => {
  const c = fromSvg(EDGE);
  const all = new Set(c.points.flatMap((p, i) => (p.type ? [key(0, i)] : [])));
  const out = reducePoints([c], all, 2)[0].points.filter((p) => p.type);
  assert.deepEqual(out.map((p) => [p.x, p.y]), [[165, 467], [230, 680], [439, 471], [398, 467]]);
});

test("an ellipse with extra points beside its extremes reduces back to its four extremes", () => {
  // Points added next to the right extreme, where the outline is nearly upright but still runs one way, and some
  // landing on the same spot: before, all of these counted as extremes and stayed.
  let cs: Contour[] = [ellipseContour(0, 0, 300, 440)];
  for (const after of [0, 0, 0, 0, 0, 1, 1, 1, 1, 1]) {
    const nodes = cs[0].points.filter((p) => p.type);
    const right = nodes.findIndex((p) => p.x === 300);
    cs = addAnchor(cs, 0, (right + after) % nodes.length, 0.5).contours;
  }
  assert.ok(cs[0].points.filter((p) => p.type).length > 10);
  const all = new Set(cs[0].points.flatMap((p, i) => (p.type ? [key(0, i)] : [])));
  const out = reducePoints(cs, all, 2)[0].points.filter((p) => p.type);
  assert.deepEqual(out.map((p) => [Math.round(p.x), Math.round(p.y)]), [[0, 220], [150, 440], [300, 220], [150, 0]]);
});

test("a small bump of two points beside an extreme goes, together", () => {
  // Copied from the app after editing an ellipse: two points near its right extreme make a bump about a unit
  // high. Taking out either alone bends the curve more than the tolerance, so they go as a pair.
  const c = fromSvg(
    "M140 -420C140 -558 209 -670 295 -670C376 -670 421 -583 439 -513C439 -500 447 -478 447 -463" +
      "C447 -449 450 -435 450 -420C450 -282 381 -170 295 -170C209 -170 140 -282 140 -420Z",
  );
  c.points.pop(); // the path ends back on its start
  c.points[0].type = "curve";
  const all = new Set(c.points.flatMap((p, i) => (p.type ? [key(0, i)] : [])));
  const out = reducePoints([c], all, 2)[0].points.filter((p) => p.type);
  assert.deepEqual(out.map((p) => [p.x, p.y]), [[140, 420], [295, 670], [450, 420], [295, 170]]);
});

test("two points a unit apart, joined by a tiny straight side, go too", () => {
  // Also copied from the app: an edited ellipse left a 1-unit straight side near its right extreme. A side that
  // short is no flat extreme, and points that close are duplicates.
  const c = fromSvg(
    "M140 -420C140 -558 209 -670 295 -670C400 -670 432 -545 448 -464C448 -464 448 -463 448 -463" +
      "C449 -447 450 -433 450 -420C450 -282 381 -170 295 -170C209 -170 140 -282 140 -420Z",
  );
  c.points.pop();
  c.points[0].type = "curve";
  // The tiny side is a straight line, as in the app's outline.
  const i = c.points.findIndex((p) => p.type && p.x === 448 && p.y === 463);
  c.points.splice(i - 2, 2);
  c.points[i - 2].type = "line";
  const all = new Set(c.points.flatMap((p, k) => (p.type ? [key(0, k)] : [])));
  const out = reducePoints([c], all, 2)[0].points.filter((p) => p.type);
  assert.deepEqual(out.map((p) => [p.x, p.y]), [[140, 420], [295, 670], [450, 420], [295, 170]]);
});
