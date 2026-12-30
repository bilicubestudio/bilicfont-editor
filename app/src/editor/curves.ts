// Curve quality tools: Balance handles, Harmonize and Tunni lines, on cubic segments.
import type { Contour } from "../engine.ts";
import { clone, isOn, parseKey, type PointKey } from "./geometry.ts";

type Pt = { x: number; y: number };

/** A cubic segment of a contour, as point indices: start, first handle, second handle, end. */
export type Cubic = { p0: number; c1: number; c2: number; p3: number };

/** The cubic segments of a contour, in order. */
export function cubicSegments(c: Contour): Cubic[] {
  const n = c.points.length;
  const out: Cubic[] = [];
  const at = (i: number) => (c.closed ? ((i % n) + n) % n : i);
  for (let j = 0; j < n; j++) {
    if (c.points[j].type !== "curve") continue;
    const [c2, c1, p0] = [at(j - 1), at(j - 2), at(j - 3)];
    if (c1 < 0 || p0 < 0 || c2 < 0) continue;
    if (isOn(c.points[c2]) || isOn(c.points[c1]) || !isOn(c.points[p0])) continue;
    out.push({ p0, c1, c2, p3: j });
  }
  return out;
}

/** Where the lines through two points with directions meet, as distances along each: a + d1*s = b + d2*t. */
function meet(a: Pt, d1: Pt, b: Pt, d2: Pt): { s: number; t: number } | null {
  const det = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(det) < 1e-9) return null;
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  return { s: (ex * d2.y - ey * d2.x) / det, t: (ex * d1.y - ey * d1.x) / det };
}

/** The Tunni point of a cubic segment, where its handle lines cross in front of both handles, or null. */
export function tunniPoint(c: Contour, s: Cubic): Pt | null {
  const [p0, c1, c2, p3] = [c.points[s.p0], c.points[s.c1], c.points[s.c2], c.points[s.p3]];
  const d1 = { x: c1.x - p0.x, y: c1.y - p0.y };
  const d2 = { x: c2.x - p3.x, y: c2.y - p3.y };
  const m = meet(p0, d1, p3, d2);
  if (!m || m.s < 1 || m.t < 1 || m.s > 50 || m.t > 50) return null; // handles shorter than the reach, both forward
  return { x: p0.x + d1.x * m.s, y: p0.y + d1.y * m.s };
}

/** Handle tension: how far each handle reaches toward the Tunni point, 0..1. */
export function tensions(c: Contour, s: Cubic): [number, number] | null {
  const x = tunniPoint(c, s);
  if (!x) return null;
  const [p0, c1, c2, p3] = [c.points[s.p0], c.points[s.c1], c.points[s.c2], c.points[s.p3]];
  return [Math.hypot(c1.x - p0.x, c1.y - p0.y) / Math.hypot(x.x - p0.x, x.y - p0.y),
    Math.hypot(c2.x - p3.x, c2.y - p3.y) / Math.hypot(x.x - p3.x, x.y - p3.y)];
}

/** Put both handles of a segment at tension t, keeping their directions. */
function setTension(c: Contour, s: Cubic, t: number, x: Pt) {
  const [p0, p3] = [c.points[s.p0], c.points[s.p3]];
  c.points[s.c1] = { ...c.points[s.c1], x: Math.round(p0.x + (x.x - p0.x) * t), y: Math.round(p0.y + (x.y - p0.y) * t) };
  c.points[s.c2] = { ...c.points[s.c2], x: Math.round(p3.x + (x.x - p3.x) * t), y: Math.round(p3.y + (x.y - p3.y) * t) };
}

const touches = (sel: Set<PointKey>, ci: number, s: Cubic) => [s.p0, s.c1, s.c2, s.p3].some((pi) => sel.has(`${ci}:${pi}`));

/** Balance handles: give both handles of every touched segment the same tension, their average. */
export function balanceHandles(contours: Contour[], sel: Set<PointKey>): Contour[] {
  const next = clone(contours);
  next.forEach((c, ci) => {
    for (const s of cubicSegments(c)) {
      if (!touches(sel, ci, s)) continue;
      const x = tunniPoint(c, s);
      const t = tensions(c, s);
      if (x && t) setTension(c, s, (t[0] + t[1]) / 2, x);
    }
  });
  return next;
}

/** Distance of a point from the line through a with direction d. */
const offLine = (p: Pt, a: Pt, d: Pt) => Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x) / Math.hypot(d.x, d.y);

/**
 * Harmonize: slide each selected smooth point along its handle line so the curvature is the same on both sides
 * (G2), keeping the handles. Curvature at the joint is h / L² on each side (h: the far handle's distance from the
 * tangent, L: the near handle's length), so L1 : L2 = sqrt(h1) : sqrt(h2).
 */
export function harmonize(contours: Contour[], sel: Set<PointKey>): Contour[] {
  const next = clone(contours);
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const c = next[ci];
    const p = c?.points[pi];
    if (!p || !isOn(p) || !p.smooth) continue;
    const segs = cubicSegments(c);
    const before = segs.find((s) => s.p3 === pi);
    const after = segs.find((s) => s.p0 === pi);
    if (!before || !after) continue;
    const [a, h1, h2, d] = [c.points[before.c1], c.points[before.c2], c.points[after.c1], c.points[after.c2]];
    const dir = { x: h2.x - h1.x, y: h2.y - h1.y };
    if (Math.hypot(dir.x, dir.y) < 1e-6) continue;
    const r1 = Math.sqrt(offLine(a, h1, dir));
    const r2 = Math.sqrt(offLine(d, h1, dir));
    if (r1 + r2 < 1e-6) continue;
    const t = r1 / (r1 + r2);
    c.points[pi] = { ...p, x: Math.round(h1.x + dir.x * t), y: Math.round(h1.y + dir.y * t) };
  }
  return next;
}

/** The Tunni line of a segment: from handle tip to handle tip, with its midpoint as the grip. */
export function tunniLine(c: Contour, s: Cubic): { a: Pt; b: Pt; mid: Pt; x: Pt } | null {
  const x = tunniPoint(c, s);
  if (!x) return null;
  const [a, b] = [c.points[s.c1], c.points[s.c2]];
  return { a, b, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, x };
}

/**
 * Drag a segment's Tunni line to (x, y): both handles take the same tension, the one whose Tunni line midpoint
 * comes closest to the pointer. The handle directions stay.
 */
export function dragTunni(contours: Contour[], ci: number, s: Cubic, px: number, py: number): Contour[] {
  const next = clone(contours);
  const c = next[ci];
  const x = tunniPoint(c, s);
  if (!x) return contours;
  const [p0, p3] = [c.points[s.p0], c.points[s.p3]];
  const m0 = { x: (p0.x + p3.x) / 2, y: (p0.y + p3.y) / 2 }; // midpoint at tension 0
  const v = { x: x.x - m0.x, y: x.y - m0.y }; // midpoint moves along this as tension goes 0 to 1
  const len2 = v.x * v.x + v.y * v.y;
  if (len2 < 1e-9) return contours;
  const t = Math.max(0.05, Math.min(1, ((px - m0.x) * v.x + (py - m0.y) * v.y) / len2));
  setTension(c, s, t, x);
  return next;
}

// -- Curvature comb ------------------------------------------------------------------------------

/** Every curved piece of a contour as cubic control points; quadratic splines are split at their implied points. */
export function curvePieces(c: Contour): Pt[][] {
  const n = c.points.length;
  const first = c.points.findIndex(isOn);
  if (first < 0 || n < 2) return [];
  const order = c.closed ? Array.from({ length: n + 1 }, (_, i) => c.points[(first + i) % n]) : c.points.slice(first);
  const out: Pt[][] = [];
  let start: Pt = order[0];
  let offs: Pt[] = [];
  for (let i = 1; i < order.length; i++) {
    const p = order[i];
    if (!isOn(p)) {
      offs.push(p);
      continue;
    }
    if (p.type === "curve" && offs.length === 2) {
      out.push([start, offs[0], offs[1], p]);
    } else if (offs.length >= 1 && p.type !== "curve") {
      // Quadratic spline: between two off-curve points lies an implied on-curve point at their middle.
      let s = start;
      offs.forEach((q, k) => {
        const e = k === offs.length - 1 ? p : { x: (q.x + offs[k + 1].x) / 2, y: (q.y + offs[k + 1].y) / 2 };
        out.push([s, { x: s.x + (2 / 3) * (q.x - s.x), y: s.y + (2 / 3) * (q.y - s.y) },
          { x: e.x + (2 / 3) * (q.x - e.x), y: e.y + (2 / 3) * (q.y - e.y) }, e]);
        s = e;
      });
    }
    start = p;
    offs = [];
  }
  return out;
}

/** Signed curvature of a cubic at t (positive turning left), with its point and left normal. */
export function curvatureAt(p: Pt[], t: number): { at: Pt; normal: Pt; k: number } {
  const u = 1 - t;
  const at = {
    x: u * u * u * p[0].x + 3 * u * u * t * p[1].x + 3 * u * t * t * p[2].x + t * t * t * p[3].x,
    y: u * u * u * p[0].y + 3 * u * u * t * p[1].y + 3 * u * t * t * p[2].y + t * t * t * p[3].y,
  };
  const d1 = {
    x: 3 * u * u * (p[1].x - p[0].x) + 6 * u * t * (p[2].x - p[1].x) + 3 * t * t * (p[3].x - p[2].x),
    y: 3 * u * u * (p[1].y - p[0].y) + 6 * u * t * (p[2].y - p[1].y) + 3 * t * t * (p[3].y - p[2].y),
  };
  const d2 = {
    x: 6 * u * (p[2].x - 2 * p[1].x + p[0].x) + 6 * t * (p[3].x - 2 * p[2].x + p[1].x),
    y: 6 * u * (p[2].y - 2 * p[1].y + p[0].y) + 6 * t * (p[3].y - 2 * p[2].y + p[1].y),
  };
  const speed = Math.hypot(d1.x, d1.y);
  if (speed < 1e-9) return { at, normal: { x: 0, y: 0 }, k: 0 };
  return { at, normal: { x: -d1.y / speed, y: d1.x / speed }, k: (d1.x * d2.y - d1.y * d2.x) / speed ** 3 };
}

/**
 * The curvature comb of a contour: for each curved piece, teeth from points on the curve outward (away from the
 * centre of curvature), as long as the curvature times `gain` (font units squared).
 */
export function curvatureComb(c: Contour, gain: number, teeth = 24): { base: Pt; tip: Pt }[][] {
  return curvePieces(c).map((p) =>
    Array.from({ length: teeth + 1 }, (_, i) => {
      const { at, normal, k } = curvatureAt(p, i / teeth);
      return { base: at, tip: { x: at.x - normal.x * k * gain, y: at.y - normal.y * k * gain } };
    }),
  );
}
