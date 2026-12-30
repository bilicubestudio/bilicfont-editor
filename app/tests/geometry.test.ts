// Behaviour of the point and transform helpers behind the M8 tools. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import {
  setPointPosition,
  makeCorner,
    addAnchor, bounds, contourKeys, ellipseContour, isOn, joinEnds, key, nearestOnContour, pullHandles, rectangleContour,
  reflection, removeAnchorKeepShape, retractHandles, reverseContour, rotation, traceContour, transformSelection,
} from "../src/editor/geometry.ts";

type P = [number, number];

/** The outline flattened into a polyline, for comparing shapes. */
function flatten(c: Contour): P[] {
  const out: P[] = [];
  let at: P = [0, 0];
  const steps = 24;
  traceContour(
    {
      moveTo: (x, y) => { at = [x, y]; out.push(at); },
      lineTo: (x, y) => { at = [x, y]; out.push(at); },
      bezierCurveTo: (x1, y1, x2, y2, x, y) => {
        const [x0, y0] = at;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, u = 1 - t;
          out.push([
            u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
            u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
          ]);
        }
        at = [x, y];
      },
      quadraticCurveTo: (_x1, _y1, x, y) => { at = [x, y]; out.push(at); },
      closePath: () => {},
    },
    c,
    (x, y) => [x, y],
  );
  return out;
}

/** Largest distance from any point of one outline to the other (both ways). */
function shapeDistance(a: Contour, b: Contour): number {
  const pa = flatten(a), pb = flatten(b);
  const toSegment = ([x, y]: P, [x0, y0]: P, [x1, y1]: P) => {
    const dx = x1 - x0, dy = y1 - y0;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len)) : 0;
    return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy));
  };
  const far = (from: P[], to: P[]) =>
    Math.max(...from.map((p) => Math.min(...to.map((q, i) => toSegment(p, q, to[(i + 1) % to.length])))));
  return Math.max(far(pa, pb), far(pb, pa));
}

/** Positive for clockwise with y up, the direction of outer contours. */
function clockwiseArea(c: Contour): number {
  const p = flatten(c);
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    s += x0 * y1 - x1 * y0;
  }
  return -s / 2;
}

const onCount = (c: Contour) => c.points.filter(isOn).length;
const rect = () => rectangleContour(0, 0, 400, 600);
const ellipse = () => ellipseContour(0, 0, 400, 600);

test("add anchor splits a line at its midpoint without changing the shape", () => {
  const hit = nearestOnContour(rect(), 0, 300)!;
  assert.ok(hit.dist < 1);
  const { contours, point } = addAnchor([rect()], 0, hit.node, hit.t);
  assert.equal(onCount(contours[0]), 5);
  assert.deepEqual([contours[0].points[point].x, contours[0].points[point].y], [0, 300]);
  assert.ok(shapeDistance(rect(), contours[0]) < 0.5);
});

test("add anchor on a curve keeps the curve", () => {
  const hit = nearestOnContour(ellipse(), 341, 512)!;
  const { contours } = addAnchor([ellipse()], 0, hit.node, hit.t);
  assert.equal(onCount(contours[0]), 5);
  assert.ok(shapeDistance(ellipse(), contours[0]) < 1.5);
});

test("delete anchor refits the neighbouring curves to keep the shape", () => {
  const hit = nearestOnContour(ellipse(), 341, 512)!;
  const added = addAnchor([ellipse()], 0, hit.node, hit.t);
  const removed = removeAnchorKeepShape(added.contours, 0, added.point);
  assert.equal(onCount(removed[0]), 4);
  assert.ok(shapeDistance(ellipse(), removed[0]) < 4, `drift ${shapeDistance(ellipse(), removed[0])}`);
});

test("delete anchor on a polygon joins the neighbours with a line", () => {
  const corner = rect().points.findIndex((p) => p.x === 400 && p.y === 600);
  const out = removeAnchorKeepShape([rect()], 0, corner)[0];
  assert.equal(out.points.length, 3);
  assert.ok(out.points.every((p) => p.type === "line"));
});

test("anchor point click turns a smooth point into a corner", () => {
  const top = ellipse().points.findIndex((p) => isOn(p) && p.y === 600);
  const out = retractHandles([ellipse()], 0, top)[0];
  const p = out.points.find((q) => isOn(q) && q.y === 600)!;
  assert.equal(p.smooth, false);
  const atAnchor = out.points.filter((q) => !isOn(q) && q.x === p.x && q.y === p.y);
  assert.equal(atAnchor.length, 2);
});

test("anchor point drag pulls symmetric handles out of a corner", () => {
  const corner = rect().points.findIndex((p) => p.x === 400 && p.y === 600);
  const out = pullHandles([rect()], 0, corner, 500, 600)[0];
  const offs = out.points.filter((p) => !isOn(p)).map((p) => `${p.x},${p.y}`);
  assert.ok(offs.includes("500,600") && offs.includes("300,600"));
  assert.ok(out.points.find((p) => p.x === 400 && p.y === 600)!.smooth);
});

test("join closes an open contour from its two end points", () => {
  const open: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 0, y: 100, type: "line" }, { x: 100, y: 100, type: "line" }] };
  const out = joinEnds([open], new Set([key(0, 0), key(0, 2)]))!;
  assert.equal(out.length, 1);
  assert.equal(out[0].closed, true);
});

test("join connects the ends of two open contours into one", () => {
  const a: Contour = { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 0, y: 100, type: "line" }] };
  const b: Contour = { closed: false, points: [{ x: 100, y: 100, type: "move" }, { x: 100, y: 0, type: "line" }] };
  const out = joinEnds([a, b], new Set([key(0, 1), key(1, 0)]))!;
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].points.map((p) => [p.x, p.y]), [[0, 0], [0, 100], [100, 100], [100, 0]]);
});

test("join needs exactly two open end points", () => {
  assert.equal(joinEnds([rect()], new Set([key(0, 0)])), null);
});

test("rotate 90 degrees around the center swaps width and height", () => {
  const out = transformSelection([rect()], contourKeys([rect()], [0]), rotation(90), 200, 300);
  assert.deepEqual(bounds(out), [-100, 100, 500, 500]);
});

test("reflect keeps outer contours clockwise", () => {
  const out = transformSelection([ellipse()], contourKeys([ellipse()], [0]), reflection(90), 200, 300);
  assert.ok(clockwiseArea(ellipse()) > 0);
  assert.ok(clockwiseArea(out[0]) > 0);
  assert.ok(shapeDistance(ellipse(), out[0]) < 1);
});

test("reversing twice gives the same outline", () => {
  const twice = reverseContour(reverseContour(ellipse()));
  assert.ok(clockwiseArea(reverseContour(ellipse())) < 0);
  assert.ok(shapeDistance(ellipse(), twice) < 0.01);
});

test("outline bounds follow the curve, not its handles", async () => {
  const { outlineBounds, selectionBounds } = await import("../src/editor/geometry.ts");
  assert.deepEqual(outlineBounds([ellipse()]), [0, 0, 400, 600]);
  // Rotated 30°, the handles stick out beyond the curve.
  const turned = transformSelection([ellipse()], contourKeys([ellipse()], [0]), rotation(30), 200, 300);
  const [x0, , x1] = outlineBounds(turned)!;
  const [hx0, , hx1] = bounds(turned)!;
  assert.ok(x1 - x0 < hx1 - hx0 - 5);
  const flat = flatten(turned[0]);
  const fx0 = Math.min(...flat.map((p) => p[0])), fx1 = Math.max(...flat.map((p) => p[0]));
  assert.ok(Math.abs(x0 - fx0) < 1 && Math.abs(x1 - fx1) < 1);
  // A whole selected contour uses the outline; loose points use the points and their handles.
  assert.deepEqual(selectionBounds(turned, contourKeys(turned, [0])), outlineBounds(turned));
});

test("simplifyPolyline drops points that add nothing", async () => {
  const { simplifyPolyline } = await import("../src/editor/geometry.ts");
  const wobbly = [{ x: 0, y: 0 }, { x: 10, y: 0.3 }, { x: 20, y: -0.2 }, { x: 30, y: 0 }, { x: 30, y: 40 }];
  assert.deepEqual(simplifyPolyline(wobbly, 1), [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 40 }]);
  assert.deepEqual(simplifyPolyline([{ x: 1, y: 2 }], 1), [{ x: 1, y: 2 }]);
});

test("reducePoints removes extra smooth points and keeps the shape", async () => {
  const { reducePoints } = await import("../src/editor/geometry.ts");
  // Split the quarters of an ellipse into uneven pieces: 16 points that draw the same 4-point shape.
  let c = [ellipse()];
  for (let k = 4; k >= 1; k--) c = addAnchor(c, 0, k % 4, 0.5).contours;
  for (let k = 8; k >= 1; k--) c = addAnchor(c, 0, k % 8, 0.5).contours;
  const before = c[0].points.filter(isOn).length;
  assert.equal(before, 16);
  const out = reducePoints(c, contourKeys(c, [0]), 2);
  assert.equal(out[0].points.filter(isOn).length, 4); // the extrema stay
  assert.ok(shapeDistance(out[0], ellipse()) < 2);
});

test("reducePoints keeps corners, drops points on straight lines, respects the tolerance", async () => {
  const { reducePoints } = await import("../src/editor/geometry.ts");
  const box = rectangleContour(0, 0, 100, 100);
  // Extra points along one straight side, as a Knife cut leaves them.
  const ons = box.points.slice();
  ons.splice(1, 0, { x: 0, y: 25, type: "line" }, { x: 0, y: 50, type: "line" }, { x: 0, y: 75, type: "line" });
  const lined: Contour = { closed: true, points: ons };
  const out = reducePoints([lined], contourKeys([lined], [0]), 1);
  assert.deepEqual(out[0].points.map((p) => [p.x, p.y]), box.points.map((p) => [p.x, p.y]));
  // A real bump is a shape change, not an extra point.
  const bump: Contour = { closed: true, points: [...box.points.slice(0, 1), { x: -10, y: 50, type: "line" }, ...box.points.slice(1)] };
  assert.equal(reducePoints([bump], contourKeys([bump], [0]), 1)[0].points.length, 5);
  // Only brushed points are candidates.
  assert.equal(reducePoints([lined], new Set([key(0, 2)]), 1)[0].points.length, 6);
});

test("lineCrossings finds where a measuring line crosses the outline", async () => {
  const { lineCrossings } = await import("../src/editor/geometry.ts");
  // An "o"-like shape: outer 0..100, counter 30..70.
  const outer = rectangleContour(0, 0, 100, 100);
  const counter = reverseContour(rectangleContour(30, 30, 70, 70));
  const hits = lineCrossings([outer, counter], { x: -50, y: 50 }, { x: 150, y: 50 });
  assert.deepEqual(hits.map((h) => Math.round(h.x)), [0, 30, 70, 100]); // stems of 30, a counter of 40
  assert.ok(hits.every((h, i) => i === 0 || h.t > hits[i - 1].t));
  // Curves count too: an ellipse 0..400 crossed through its middle.
  const across = lineCrossings([ellipse()], { x: -10, y: 300 }, { x: 410, y: 300 });
  assert.deepEqual(across.map((h) => Math.round(h.x)), [0, 400]);
  assert.deepEqual(lineCrossings([outer], { x: 200, y: 0 }, { x: 300, y: 0 }), []);
});

test("setPointPosition moves an on-curve point with its handles, and a handle keeps a smooth point smooth", () => {
  const e = ellipseContour(0, 0, 200, 100); // point 0 is the left extreme (0, 50), smooth, handles at 1 and the last index
  const p0 = e.points.findIndex((p) => p.type !== undefined);
  const moved = setPointPosition([e], 0, p0, 10, 60)[0];
  assert.deepEqual([moved.points[p0].x, moved.points[p0].y], [10, 60]);
  const hs = e.points.map((p, i) => (p.type === undefined ? i : -1)).filter((i) => i >= 0);
  const near = hs.filter((i) => Math.hypot(e.points[i].x - e.points[p0].x, e.points[i].y - e.points[p0].y) < 60);
  for (const h of near) assert.deepEqual([moved.points[h].x - e.points[h].x, moved.points[h].y - e.points[h].y], [10, 10]);

  // Moving one handle of the smooth left point swings the other to stay in line through the point.
  const [h1, h2] = near;
  const swung = setPointPosition([e], 0, h1, 0, e.points[h1].y + (e.points[h1].y > 50 ? 20 : -20))[0];
  const a = swung.points[p0], u = swung.points[h1], v = swung.points[h2];
  const cross = (u.x - a.x) * (v.y - a.y) - (u.y - a.y) * (v.x - a.x);
  assert.ok(Math.abs(cross) < 60, `handles not collinear: ${cross}`);
});

test("makeCorner marks a point as a corner without moving anything", () => {
  const e = ellipseContour(0, 0, 200, 100);
  const p0 = e.points.findIndex((p) => p.type !== undefined);
  const c = makeCorner([e], 0, p0)[0];
  assert.equal(c.points[p0].smooth, false);
  assert.deepEqual(c.points.map((p) => [p.x, p.y]), e.points.map((p) => [p.x, p.y]));
});
