// Snapping: pull a dragged point onto guides, metric lines, sidebearings and the other points of the glyph, and
// (M20.5a) onto the outline itself: its anchors, where paths cross, segment middles and path edges.
import type { Contour, Guide } from "../engine.ts";
import { isOn, key, type PointKey } from "./geometry.ts";
import { at, segments, type Pt, type Segment } from "./qa.ts";

/** Positions to snap to, per axis, in font units. */
export interface SnapTargets {
  xs: number[];
  ys: number[];
}

export interface Snapped {
  x: number;
  y: number;
  /** The target each axis snapped to, or null; for drawing the snap line. */
  snapX: number | null;
  snapY: number | null;
}

/** Each axis of `p` moves to the nearest target within `tolPx` screen pixels. */
export function snapPoint(p: { x: number; y: number }, targets: SnapTargets, tolPx: number, scale: number): Snapped {
  const tol = tolPx / scale;
  const nearest = (v: number, list: number[]): number | null => {
    let best: number | null = null;
    for (const t of list) if (Math.abs(t - v) <= tol && (best == null || Math.abs(t - v) < Math.abs(best - v))) best = t;
    return best;
  };
  const snapX = nearest(p.x, targets.xs);
  const snapY = nearest(p.y, targets.ys);
  return { x: snapX ?? p.x, y: snapY ?? p.y, snapX, snapY };
}

/**
 * Each axis that didn't snap to a target goes to the nearest grid line, `step` font units apart; targets win
 * because they are what the designer is aiming at. Grid lines aren't drawn as snap lines.
 */
export function snapToGrid(s: Snapped, step: number): Snapped {
  if (!(step > 0)) return s;
  const g = (v: number) => {
    const r = Math.round(v / step) * step;
    return Object.is(r, -0) ? 0 : r;
  };
  return { ...s, x: s.snapX == null ? g(s.x) : s.x, y: s.snapY == null ? g(s.y) : s.y };
}

/**
 * Moving a whole shape: its box (left, middle and right; bottom, middle and top) after a move of dx, dy is pulled onto
 * the nearest line target within `tolPx`, so the edges and the centre meet a guide, a metric line or a sidebearing,
 * not only the one point that was grabbed. Returns the corrected move and the lines hit.
 */
export function snapBoxToLines(
  box: readonly [number, number, number, number],
  dx: number,
  dy: number,
  targets: SnapTargets,
  tolPx: number,
  scale: number,
): { dx: number; dy: number; snapX: number | null; snapY: number | null } {
  const tol = tolPx / scale;
  const pull = (edges: number[], list: number[]): { d: number; at: number } | null => {
    let best: { d: number; at: number } | null = null;
    for (const e of edges) for (const t of list) if (Math.abs(t - e) <= tol && (!best || Math.abs(t - e) < Math.abs(best.d))) best = { d: t - e, at: t };
    return best;
  };
  const [x0, y0, x1, y1] = box;
  const sx = pull([x0 + dx, (x0 + x1) / 2 + dx, x1 + dx], targets.xs);
  const sy = pull([y0 + dy, (y0 + y1) / 2 + dy, y1 + dy], targets.ys);
  return { dx: dx + (sx?.d ?? 0), dy: dy + (sy?.d ?? 0), snapX: sx?.at ?? null, snapY: sy?.at ?? null };
}

/** A move limited to the nearest multiple of 45°, keeping its length along that direction (Shift while moving). */
export function constrainMove(dx: number, dy: number): { dx: number; dy: number } {
  if (!dx && !dy) return { dx, dy };
  const step = Math.PI / 4;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  const len = dx * Math.cos(a) + dy * Math.sin(a);
  const c = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
  return { dx: c(Math.cos(a) * len), dy: c(Math.sin(a) * len) };
}

/**
 * Everything a point may snap to: horizontal and vertical guides (angled ones are left out), the metric lines,
 * both sidebearings, and the on-curve points that are not being moved.
 */
export function snapTargets(o: {
  contours: Contour[];
  moving: Set<PointKey>;
  guides: Guide[];
  metrics: number[];
  width: number;
}): SnapTargets {
  const xs = new Set<number>([0, o.width]);
  const ys = new Set<number>(o.metrics);
  for (const g of o.guides) {
    if (g.angle === 90) xs.add(g.x);
    else if (g.angle === 0) ys.add(g.y);
  }
  o.contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      if (!isOn(p) || o.moving.has(key(ci, pi))) return;
      xs.add(p.x);
      ys.add(p.y);
    }),
  );
  return { xs: [...xs], ys: [...ys] };
}

// -- Snapping to the outline itself (M20.5a), as in Illustrator's smart guides --------------------------------------

/** What a point snapped onto: an anchor (on-curve point), where two paths cross, a segment's middle, or a path edge. */
export type SnapKind = "anchor" | "intersection" | "midpoint" | "path";
export interface PointSnap extends Pt {
  kind: SnapKind;
}

/** Everything on the outline a point may snap to, worked out once per drag (see `pathTargets`). */
export interface PathTargets {
  anchors: Pt[];
  intersections: Pt[];
  midpoints: Pt[];
  segs: Segment[];
}

/** How close, in screen pixels, each kind pulls; anchors pull hardest, then crossings, middles and edges. */
export const POINT_SNAP_PX: Record<SnapKind, number> = { anchor: 8, intersection: 7, midpoint: 6, path: 5 };

const FLAT = 24; // pieces per curve when looking for crossings and the nearest point

/** Whether a segment has a point being moved: its ends, or anything between them (its handles). */
function segMoves(s: Segment, c: Contour, moving: Set<PointKey>): boolean {
  if (!moving.size) return false;
  const n = c.points.length;
  if (s.ia < 0 || s.ib < 0) return c.points.some((_, pi) => moving.has(key(s.ci, pi)));
  for (let i = s.ia; ; i = (i + 1) % n) {
    if (moving.has(key(s.ci, i))) return true;
    if (i === s.ib) return false;
  }
}

function flatten(s: Segment): Pt[] {
  if (s.kind === "line") return [s.a, s.b];
  const out: Pt[] = [];
  for (let i = 0; i <= FLAT; i++) out.push(at(s, i / FLAT));
  return out;
}

type Box = [number, number, number, number];
const boxOf = (ps: Pt[]): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of ps) [x0, y0, x1, y1] = [Math.min(x0, p.x), Math.min(y0, p.y), Math.max(x1, p.x), Math.max(y1, p.y)];
  return [x0, y0, x1, y1];
};
const overlaps = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Where two straight pieces cross, strictly inside both (touching ends don't count: those are anchors). */
function cross(p: Pt, q: Pt, r: Pt, s: Pt, inner: [boolean, boolean]): Pt | null {
  const d = (q.x - p.x) * (s.y - r.y) - (q.y - p.y) * (s.x - r.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((r.x - p.x) * (s.y - r.y) - (r.y - p.y) * (s.x - r.x)) / d;
  const u = ((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / d;
  const e = 1e-6;
  if (t < (inner[0] ? -e : e) || t > 1 + e || u < (inner[1] ? -e : e) || u > 1 + e) return null;
  return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
}

/** Points where the segments cross each other, a crossing near an anchor or another crossing counted once. */
export function intersections(segs: Segment[], anchors: Pt[] = []): Pt[] {
  const flat = segs.map(flatten);
  const boxes = flat.map(boxOf);
  const out: Pt[] = [];
  const known = (p: Pt) => [...anchors, ...out].some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1);
  for (let i = 0; i < segs.length; i++)
    for (let j = i + 1; j < segs.length; j++) {
      if (!overlaps(boxes[i], boxes[j])) continue;
      const [A, B] = [flat[i], flat[j]];
      for (let a = 0; a < A.length - 1; a++)
        for (let b = 0; b < B.length - 1; b++) {
          // pieces inside a curve may touch at their shared ends; only the first piece's start is skipped
          const p = cross(A[a], A[a + 1], B[b], B[b + 1], [a > 0, b > 0]);
          if (p && !known(p)) out.push(p);
        }
    }
  return out;
}

/** The anchors, crossings, segment middles and edges a point may snap to; whatever is being moved is left out. */
export function pathTargets(contours: Contour[], moving: Set<PointKey>): PathTargets {
  const anchors: Pt[] = [];
  contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      if (isOn(p) && !moving.has(key(ci, pi))) anchors.push({ x: p.x, y: p.y });
    }),
  );
  const segs = contours.flatMap((c, ci) => segments(c, ci).filter((s) => !segMoves(s, c, moving)));
  return { anchors, intersections: intersections(segs, anchors), midpoints: segs.map((s) => at(s, 0.5)), segs };
}

/** The nearest point on a segment to `p`, found by sampling and then narrowing down. */
export function nearestOn(s: Segment, p: Pt): Pt & { t: number; d: number } {
  const dist = (t: number) => {
    const q = at(s, t);
    return Math.hypot(q.x - p.x, q.y - p.y);
  };
  let best = 0;
  for (let i = 1; i <= FLAT; i++) if (dist(i / FLAT) < dist(best / FLAT)) best = i;
  let [lo, hi] = [Math.max(0, (best - 1) / FLAT), Math.min(1, (best + 1) / FLAT)];
  for (let k = 0; k < 40; k++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (dist(m1) < dist(m2)) hi = m2;
    else lo = m1;
  }
  const t = (lo + hi) / 2;
  return { ...at(s, t), t, d: dist(t) };
}

/**
 * `p` pulled onto the outline, or null: the nearest anchor, crossing or segment middle within its reach wins, taken
 * in that order; else the nearest point on a path edge. Reaches are screen pixels, so they feel the same at any zoom.
 */
export function snapToOutline(p: Pt, t: PathTargets, scale: number, reach = POINT_SNAP_PX): PointSnap | null {
  for (const kind of ["anchor", "intersection", "midpoint"] as const) {
    const list = kind === "anchor" ? t.anchors : kind === "intersection" ? t.intersections : t.midpoints;
    const tol = reach[kind] / scale;
    let best: Pt | null = null;
    let bestD = Infinity;
    for (const q of list) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= tol && d < bestD) [best, bestD] = [q, d];
    }
    if (best) return { x: best.x, y: best.y, kind };
  }
  const tol = reach.path / scale;
  let best: PointSnap | null = null;
  let bestD = Infinity;
  for (const s of t.segs) {
    const [x0, y0, x1, y1] = boxOf(s.kind === "line" ? [s.a, s.b] : s.kind === "quad" ? [s.a, s.c, s.b] : [s.a, s.c1, s.c2, s.b]);
    if (p.x < x0 - tol || p.x > x1 + tol || p.y < y0 - tol || p.y > y1 + tol) continue;
    const q = nearestOn(s, p);
    if (q.d <= tol && q.d < bestD) [best, bestD] = [{ x: q.x, y: q.y, kind: "path" }, q.d];
  }
  return best;
}
