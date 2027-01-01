import test from "node:test";
import assert from "node:assert/strict";
import { almostLevel, inflections, missingExtrema, offLevel, pointInfo, pointNumbers, pointsAtExtrema, readQa, segments, QA_DEFAULTS } from "../src/editor/qa.ts";
import type { Contour, OutlinePoint } from "../src/engine.ts";

const P = (x: number, y: number, type?: OutlinePoint["type"]): OutlinePoint => (type ? { x, y, type } : { x, y });
const closed = (points: OutlinePoint[]): Contour => ({ closed: true, points });

// A circle from four cubic quarters with points at its extrema.
const K = 0.5523 * 100;
const circle = closed([
  P(100, 0, "curve"), P(100, K), P(K, 100), P(0, 100, "curve"), P(-K, 100), P(-100, K),
  P(-100, 0, "curve"), P(-100, -K), P(-K, -100), P(0, -100, "curve"), P(K, -100), P(100, -K),
]);
// The same circle from two halves: the top and bottom have no point.
const halves = closed([P(100, 0, "curve"), P(100, 133), P(-100, 133), P(-100, 0, "curve"), P(-100, -133), P(100, -133)]);

test("segments of cubic, line and quadratic contours", () => {
  assert.deepEqual(segments(circle).map((s) => s.kind), ["cubic", "cubic", "cubic", "cubic"]);
  const box = closed([P(0, 0, "line"), P(0, 100, "line"), P(100, 100, "line"), P(100, 0, "line")]);
  assert.deepEqual(segments(box).map((s) => s.kind), ["line", "line", "line", "line"]);
  // TrueType: two handles in a row get an implied point between them
  const q = closed([P(0, 0, "qcurve"), P(0, 100), P(100, 100), P(100, 0, "qcurve")]);
  const s = segments(q);
  assert.deepEqual(s.map((x) => x.kind), ["quad", "quad", "line"]);
  assert.deepEqual(s[0].b, { x: 50, y: 100 });
  assert.equal(s[0].ib, -1);
  // all handles: a loop of quadratic pieces
  assert.deepEqual(segments(closed([P(0, 0), P(100, 0), P(100, 100), P(0, 100)])).map((x) => x.kind), ["quad", "quad", "quad", "quad"]);
});

test("missing extrema and points at extrema", () => {
  assert.equal(missingExtrema([circle]).length, 0);
  assert.equal(pointsAtExtrema([circle]).length, 4);
  const m = missingExtrema([halves]);
  assert.equal(m.length, 2);
  assert.ok(m.every((p) => Math.abs(p.x) < 0.5 && Math.abs(Math.abs(p.y) - 100) < 1 && p.axis === "y"));
  // a square's corners are its extrema
  const box = closed([P(0, 0, "line"), P(0, 100, "line"), P(100, 100, "line"), P(100, 0, "line")]);
  assert.equal(pointsAtExtrema([box]).length, 4);
  // a point in the middle of a straight side is not
  const six = closed([P(0, 0, "line"), P(0, 50, "line"), P(0, 100, "line"), P(100, 100, "line"), P(100, 0, "line")]);
  assert.deepEqual(pointsAtExtrema([six]).map((x) => x.pi).sort(), [0, 2, 3, 4]);
  // quadratic: an arch with its top between points
  const arch = closed([P(0, 0, "line"), P(50, 200), P(100, 0, "qcurve")]);
  const qm = missingExtrema([arch]);
  assert.equal(qm.length, 1);
  assert.deepEqual([Math.round(qm[0].x), Math.round(qm[0].y)], [50, 100]);
});

test("inflections", () => {
  assert.equal(inflections([circle]).length, 0);
  const s = { closed: false, points: [P(0, 0, "move"), P(100, 100), P(0, 100), P(100, 200, "curve")] } as Contour;
  const f = inflections([s]);
  assert.equal(f.length, 1);
  assert.deepEqual([Math.round(f[0].x), Math.round(f[0].y)], [50, 100]);
});

test("almost level lines and handles", () => {
  assert.deepEqual(offLevel(100, 0), { deg: 0, near: "horizontal" });
  assert.equal(Math.round(offLevel(1, 100)!.deg * 100) / 100, 0.57);
  assert.equal(offLevel(0, 0), null);
  const c = closed([P(0, 0, "line"), P(2, 300, "line"), P(300, 305, "line"), P(300, 0, "line")]);
  const m = almostLevel([c]);
  assert.equal(m.length, 2);
  assert.ok(m.every((x) => !x.handle));
  // a curve whose handle leans 1 unit over 60
  const h = closed([P(0, 0, "curve"), P(60, 1), P(100, 40), P(100, 100, "curve"), P(100, 200), P(0, 200)]);
  const hm = almostLevel([h]);
  assert.ok(hm.some((x) => x.handle && x.b.x === 60));
  assert.equal(almostLevel([circle]).length, 0);
});

test("point numbers run through the glyph", () => {
  const n = pointNumbers([circle, halves]);
  assert.equal(n.length, 18);
  assert.deepEqual(n[12], { ci: 1, pi: 0, n: 12, x: 100, y: 0, on: true });
  assert.equal(n[13].on, false);
});

test("point info", () => {
  assert.deepEqual(pointInfo([circle], 0, 0), ["100, 0", `in ${Math.round(K * 10) / 10} at 270°`, `out ${Math.round(K * 10) / 10} at 90°`]);
  assert.deepEqual(pointInfo([circle], 0, 1), ["100, 55.2", "55.2 at 90° from its point"]);
  assert.deepEqual(pointInfo([circle], 0, 99), []);
});

test("stored QA flags", () => {
  assert.deepEqual(readQa(null), QA_DEFAULTS);
  assert.deepEqual(readQa("not json"), QA_DEFAULTS);
  assert.deepEqual(readQa("[1]"), QA_DEFAULTS);
  const r = readQa(JSON.stringify({ extrema: true, dragOutline: false, odd: true, pointNumbers: "yes" }));
  assert.equal(r.extrema, true);
  assert.equal(r.dragOutline, false);
  assert.equal(r.pointNumbers, false);
  assert.equal("odd" in r, false);
});
