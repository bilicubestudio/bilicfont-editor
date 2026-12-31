// Pencil: fit a freehand stroke with as few cubic curves as the tolerance allows (after Schneider's algorithm),
// keeping sharp turns as corners.
import type { Contour, OutlinePoint } from "../engine.ts";
import { fitHandles, reverseContour, simplifyPolyline } from "./geometry.ts";

type Pt = { x: number; y: number };
type Segment = { line: true } | { line: false; h1: Pt; h2: Pt };

const CORNER_DEG = 65; // a turn sharper than this in the simplified stroke stays a corner

const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (x: number, y: number): Pt => {
  const d = Math.hypot(x, y) || 1;
  return { x: x / d, y: y / d };
};

function dedupe(points: Pt[], minGap: number): Pt[] {
  const out: Pt[] = [];
  for (const p of points) if (!out.length || dist(out[out.length - 1], p) >= minGap) out.push(p);
  return out;
}

/** Light smoothing against mouse jitter: a 1-2-1 average that keeps the ends and the corners where they are. */
function smooth(out: Pt[], closed: boolean, fixed: Set<number>): Pt[] {
  if (out.length < 3) return out;
  const n = out.length;
  return out.map((p, i) => {
    if (fixed.has(i) || (!closed && (i === 0 || i === n - 1))) return p;
    const a = out[(i - 1 + n) % n], b = out[(i + 1) % n];
    return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
  });
}

/** Direction along the stroke at sample i, looking `reach` units ahead (dir 1) or behind (dir -1). */
function tangent(pts: Pt[], i: number, dir: 1 | -1, reach: number): Pt {
  let j = i;
  while (j + dir >= 0 && j + dir < pts.length && dist(pts[i], pts[j]) < reach) j += dir;
  if (j === i) j = Math.max(0, Math.min(pts.length - 1, i + dir));
  return unit(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
}

function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

/** Index and size of the sample farthest from the curve (or from the chord when `h` is null). */
function worst(pts: Pt[], h: [Pt, Pt] | null): [number, number] {
  const a = pts[0], b = pts[pts.length - 1];
  const poly = h ? Array.from({ length: 49 }, (_, k) => cubicAt(a, h[0], h[1], b, k / 48)) : [a, b];
  let far = 0, at = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    let d = Infinity;
    for (let k = 1; k < poly.length; k++) {
      const p = poly[k - 1], q = poly[k];
      const dx = q.x - p.x, dy = q.y - p.y;
      const t = Math.max(0, Math.min(1, ((pts[i].x - p.x) * dx + (pts[i].y - p.y) * dy) / (dx * dx + dy * dy || 1)));
      d = Math.min(d, Math.hypot(pts[i].x - p.x - t * dx, pts[i].y - p.y - t * dy));
    }
    if (d > far) [far, at] = [d, i];
  }
  return [at, far];
}

/** Fit pts (one stretch without corners) with lines and cubics; t1 leaves the start, t2 leaves the end backwards. */
function fitStretch(pts: Pt[], t1: Pt, t2: Pt, tol: number, out: { end: Pt; seg: Segment; smooth: boolean }[]) {
  const a = pts[0], b = pts[pts.length - 1];
  if (pts.length < 3 || worst(pts, null)[1] <= tol) {
    out.push({ end: b, seg: { line: true }, smooth: false });
    return;
  }
  const [h1, h2] = fitHandles(pts, a, b, t1, t2);
  const [at, err] = worst(pts, [h1, h2]);
  if (err <= tol || pts.length < 6) {
    out.push({ end: b, seg: { line: false, h1, h2 }, smooth: false });
    return;
  }
  const split = Math.max(2, Math.min(pts.length - 3, at));
  const mid = unit(pts[split + 1].x - pts[split - 1].x, pts[split + 1].y - pts[split - 1].y);
  fitStretch(pts.slice(0, split + 1), t1, { x: -mid.x, y: -mid.y }, tol, out);
  out[out.length - 1].smooth = true;
  fitStretch(pts.slice(split), mid, t2, tol, out);
}

/**
 * Fit a run of samples with cubics (and lines where the run is straight), leaving the start along `t1` and arriving
 * at the end from `t2` (pointing back into the run), with no corners of its own. Returns the points after the start:
 * handles, then on-curve points, the last on-curve point at the end. Joints inside the run are smooth.
 */
export function fitRun(pts: Pt[], t1: Pt, t2: Pt, tol: number): OutlinePoint[] {
  const segs: { end: Pt; seg: Segment; smooth: boolean }[] = [];
  fitStretch(pts, unit(t1.x, t1.y), unit(t2.x, t2.y), tol, segs);
  const r = (p: Pt) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const out: OutlinePoint[] = [];
  segs.forEach(({ end, seg, smooth }) => {
    if (!seg.line) out.push(r(seg.h1), r(seg.h2));
    out.push({ ...r(end), type: seg.line ? "line" : "curve", smooth });
  });
  return out;
}

/** The sample `reach` units of arc before (dir -1) or after (dir 1) sample i, or the stroke's end. */
function along(pts: Pt[], i: number, dir: 1 | -1, reach: number): number {
  let j = i;
  while (j + dir >= 0 && j + dir < pts.length && dist(pts[i], pts[j]) < reach) j += dir;
  return j;
}

/**
 * Where the stroke turns around horizontally or vertically (its extremes), with the tangent there: vertical for an
 * x extreme, horizontal for a y extreme. Points on the extremes are what font outlines want.
 */
function extremes(pts: Pt[], near: number): { i: number; tan: Pt }[] {
  // Extremes are flat, so look farther along the stroke than for tangents, or noise hides the turn.
  const reach = near * 4;
  const found: { i: number; tan: Pt }[] = [];
  for (const axis of ["x", "y"] as const) {
    const other = axis === "x" ? "y" : "x";
    let run: number[] = [];
    const flush = () => {
      if (!run.length) return;
      // The true extreme of a cluster: the sample farthest out.
      const side = Math.sign(pts[run[0]][axis] - pts[along(pts, run[0], -1, reach)][axis]);
      const i = run.reduce((best, k) => ((pts[k][axis] - pts[best][axis]) * side > 0 ? k : best), run[0]);
      const b = along(pts, i, -1, reach), f = along(pts, i, 1, reach);
      const s = Math.sign(pts[f][other] - pts[b][other]) || 1;
      found.push({ i, tan: axis === "x" ? { x: 0, y: s } : { x: s, y: 0 } });
      run = [];
    };
    for (let i = 1; i < pts.length - 1; i++) {
      const b = along(pts, i, -1, reach), f = along(pts, i, 1, reach);
      const before = pts[i][axis] - pts[b][axis], after = pts[f][axis] - pts[i][axis];
      const turns = before * after < 0 && Math.abs(before) > reach * 0.03 && Math.abs(after) > reach * 0.03;
      if (turns) run.push(i);
      else flush();
    }
    flush();
  }
  return found.sort((a, b) => a.i - b.i);
}

/**
 * The contour for a pencil stroke in font units: `tol` is how far the curve may stray from the stroke, and a stroke
 * that ends within `closeDist` of its start closes. Points go on corners and extremes. Closed contours run clockwise.
 * Null for a stroke too short to draw.
 */
export function fitPencil(stroke: Pt[], tol: number, closeDist: number): Contour | null {
  if (stroke.length < 2) return null;
  const length = stroke.slice(1).reduce((s, p, i) => s + dist(stroke[i], p), 0);
  if (length < tol * 2) return null;
  const closed = stroke.length > 8 && dist(stroke[0], stroke[stroke.length - 1]) <= closeDist && length > closeDist * 4;
  let pts = dedupe(closed ? stroke.slice(0, -1) : stroke, tol / 4);
  if (pts.length < 2) return null;
  const reach = tol * 4;

  // Corners: sharp turns of the stroke with detail below the tolerance ironed out.
  const rough = simplifyPolyline(closed ? [...pts, pts[0]] : pts, tol * 1.5);
  const ring = rough.length - 1; // a closed ring repeats its first point at the end
  let corners = new Set<number>();
  for (let k = 1; k < (closed ? rough.length : ring); k++) {
    const p = rough[k], prev = rough[k - 1], next = closed ? rough[(k + 1) % ring] : rough[k + 1];
    const u = unit(p.x - prev.x, p.y - prev.y), v = unit(next.x - p.x, next.y - p.y);
    const turn = (Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y))) * 180) / Math.PI;
    if (turn > CORNER_DEG) corners.add(pts.indexOf(p) === -1 ? 0 : pts.indexOf(p));
  }
  pts = smooth(pts, closed, corners);

  // A closed stroke is cut open at a corner, else at an extreme, and the cut point repeats at the end.
  let startTan: Pt | null = null;
  if (closed) {
    const ext = corners.size ? [] : extremes([...pts, ...pts.slice(0, Math.ceil(pts.length / 4))], reach).filter((e) => e.i < pts.length);
    const first = corners.size ? Math.min(...corners) : ext.length ? ext[0].i : 0;
    if (!corners.size) startTan = ext.length ? ext[0].tan : unit(pts[1].x - pts[pts.length - 1].x, pts[1].y - pts[pts.length - 1].y);
    const n = pts.length;
    pts = [...pts.slice(first), ...pts.slice(0, first), pts[first]];
    corners = new Set([...corners].map((i) => (i - first + n) % n));
  }

  // Joints split the stroke: corners, extremes clear of corners, and both ends.
  const last = pts.length - 1;
  type Joint = { i: number; corner: boolean; tan: Pt | null };
  const joints: Joint[] = [{ i: 0, corner: !startTan, tan: startTan }];
  const cornerList = [...corners].filter((i) => i > 0 && i < last);
  const clear = (i: number) =>
    [0, last, ...cornerList].every((c) => dist(pts[c], pts[i]) > reach) && joints.every((j) => dist(pts[j.i], pts[i]) > reach);
  const ext = extremes(pts, reach);
  for (const i of [...cornerList, ...ext.map((e) => e.i)].sort((a, b) => a - b)) {
    if (corners.has(i)) joints.push({ i, corner: true, tan: null });
    else if (clear(i)) joints.push({ i, corner: false, tan: ext.find((e) => e.i === i)!.tan });
  }
  joints.sort((a, b) => a.i - b.i);
  joints.push({ i: last, corner: !startTan, tan: startTan });

  const segs: { end: Pt; seg: Segment; smooth: boolean }[] = [];
  for (let k = 0; k + 1 < joints.length; k++) {
    const [a, b] = [joints[k], joints[k + 1]];
    if (b.i - a.i < 1) continue;
    const run = pts.slice(a.i, b.i + 1);
    const t1 = a.tan ?? tangent(run, 0, 1, reach);
    const t2 = b.tan ? { x: -b.tan.x, y: -b.tan.y } : tangent(run, run.length - 1, -1, reach);
    fitStretch(run, t1, t2, tol, segs);
    segs[segs.length - 1].smooth = !b.corner;
  }

  // Contour points: each on-curve point follows the handles leading into it.
  const r = (p: Pt) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const out: OutlinePoint[] = [];
  if (!closed) out.push({ ...r(pts[0]), type: "move", smooth: false });
  segs.forEach(({ end, seg, smooth }, i) => {
    const isLast = closed && i === segs.length - 1;
    const nextCurve = closed ? segs[(i + 1) % segs.length].seg.line === false : segs[i + 1]?.seg.line === false;
    const on: OutlinePoint = { ...r(end), type: seg.line ? "line" : "curve", smooth: smooth && !seg.line && nextCurve };
    if (!seg.line) out.push(r(seg.h1), r(seg.h2));
    // A closed contour's first point is the end of its last segment; its incoming handles stay at the end of the list.
    if (isLast) out.unshift(on);
    else out.push(on);
  });
  let c: Contour = { closed, points: out };
  if (closed) {
    const poly = out.filter((p) => p.type);
    const area = poly.reduce((s, p, i) => s + p.x * poly[(i + 1) % poly.length].y - poly[(i + 1) % poly.length].x * p.y, 0);
    if (area > 0) c = reverseContour(c);
  }
  return c;
}

/**
 * A pencil stroke that starts (or ends) on an end of an open contour carries that contour on; ending on another
 * open end joins that one too, or closes the contour when it is its own other end. Null when the stroke touches
 * no open end, so it stays a contour of its own. `reach` is how close an end must be, in glyph units.
 */
export function continueStroke(contours: Contour[], drawn: Contour, reach: number): { contours: Contour[]; index: number } | null {
  if (drawn.closed || drawn.points.length < 2) return null;
  type End = { ci: number; atStart: boolean };
  const ends: (End & Pt)[] = [];
  contours.forEach((c, ci) => {
    if (c.closed || c.points.length < 2) return;
    ends.push({ ci, atStart: true, ...c.points[0] }, { ci, atStart: false, ...c.points[c.points.length - 1] });
  });
  const near = (p: Pt, not?: End | null) => {
    let best: End | null = null, bd = reach;
    for (const e of ends) {
      if (not && e.ci === not.ci && e.atStart === not.atStart) continue;
      const d = dist(e, p);
      if (d <= bd) [best, bd] = [{ ci: e.ci, atStart: e.atStart }, d];
    }
    return best;
  };
  let stroke = drawn;
  let s = near(stroke.points[0]);
  let e = near(stroke.points[stroke.points.length - 1], s);
  if (!s && !e) return null;
  if (!s) {
    stroke = reverseContour(stroke);
    [s, e] = [e, null];
  }
  const from = s!;
  const a = from.atStart ? reverseContour(contours[from.ci]) : contours[from.ci];
  // The stroke's first point is the contour's end: drop it, its first segment now starts there.
  const points: OutlinePoint[] = [...a.points.map((p) => ({ ...p })), ...stroke.points.slice(1).map((p) => ({ ...p }))];
  const used = new Set([from.ci]);
  let closed = false;
  if (e && e.ci === from.ci) {
    // Back to the contour's other end: the last point becomes the first one, which closes it.
    const last = points.pop()!;
    points[0] = { ...points[0], type: last.type, smooth: false };
    closed = true;
  } else if (e) {
    const b = e.atStart ? contours[e.ci] : reverseContour(contours[e.ci]);
    const last = points[points.length - 1];
    points[points.length - 1] = { ...b.points[0], type: last.type, smooth: false };
    points.push(...b.points.slice(1).map((p) => ({ ...p })));
    used.add(e.ci);
  }
  let joined: Contour = { closed, points };
  if (closed) {
    const poly = points.filter((p) => p.type);
    const area = poly.reduce((sum, p, i) => sum + p.x * poly[(i + 1) % poly.length].y - poly[(i + 1) % poly.length].x * p.y, 0);
    if (area > 0) joined = reverseContour(joined); // clockwise, as an outer contour
  }
  const rest = contours.filter((_, ci) => !used.has(ci));
  return { contours: [...rest, joined], index: rest.length };
}
