// Corner tools: Round corners (a fillet tangent to both sides) and Ink trap (a notch into inner corners).
import type { Contour, OutlinePoint } from "../engine.ts";
import { isOn, parseKey, type PointKey } from "./geometry.ts";

type Pt = { x: number; y: number };

/** A contour as nodes (on-curve points) and the handles of the segment after each node. */
type Nodes = { nodes: OutlinePoint[]; ctrl: Pt[][]; closed: boolean; index: number[] };

function toNodes(c: Contour): Nodes | null {
  const n = c.points.length;
  const first = c.points.findIndex(isOn);
  if (first < 0) return null;
  const order = c.closed ? Array.from({ length: n }, (_, i) => (first + i) % n) : Array.from({ length: n }, (_, i) => i);
  const out: Nodes = { nodes: [], ctrl: [], closed: c.closed, index: [] };
  for (const i of order) {
    const p = c.points[i];
    if (isOn(p)) {
      out.nodes.push({ ...p });
      out.ctrl.push([]);
      out.index.push(i);
    } else if (out.nodes.length) {
      out.ctrl[out.ctrl.length - 1].push({ x: p.x, y: p.y });
    } else {
      return null; // an open contour starting with a handle
    }
  }
  if (!c.closed) out.ctrl.pop(); // no segment after the last node of an open contour
  return out;
}

function fromNodes(m: Nodes): Contour {
  const typeOf = (ctrl: Pt[]): OutlinePoint["type"] => (ctrl.length === 2 ? "curve" : ctrl.length === 1 ? "qcurve" : "line");
  const pts: OutlinePoint[] = [];
  m.nodes.forEach((node, i) => {
    if (i === 0) {
      pts.push({ ...node, type: m.closed ? typeOf(m.ctrl[m.nodes.length - 1]) : "move" });
    } else {
      pts.push(...m.ctrl[i - 1].map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
      pts.push({ ...node, x: Math.round(node.x), y: Math.round(node.y), type: typeOf(m.ctrl[i - 1]) });
    }
  });
  if (m.closed) pts.push(...m.ctrl[m.nodes.length - 1].map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
  pts[0] = { ...pts[0], x: Math.round(pts[0].x), y: Math.round(pts[0].y) };
  return { closed: m.closed, points: pts };
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const len = (v: Pt) => Math.hypot(v.x, v.y);
const unit = (v: Pt): Pt => {
  const l = len(v);
  return l > 1e-9 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const cubicAt = (p: Pt[], t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * p[0].x + 3 * u * u * t * p[1].x + 3 * u * t * t * p[2].x + t * t * t * p[3].x,
    y: u * u * u * p[0].y + 3 * u * u * t * p[1].y + 3 * u * t * t * p[2].y + t * t * t * p[3].y,
  };
};
function split(p: Pt[], t: number): [Pt[], Pt[]] {
  const a = lerp(p[0], p[1], t), b = lerp(p[1], p[2], t), c = lerp(p[2], p[3], t);
  const d = lerp(a, b, t), e = lerp(b, c, t), m = lerp(d, e, t);
  return [[p[0], a, d, m], [m, e, c, p[3]]];
}

/**
 * Cut a segment `d` away from its corner end. Returns the new corner-side point, the segment's handles after the
 * cut, and the direction of travel at that point toward the corner (atEnd) or away from it (at the start).
 */
function cutSegment(from: Pt, ctrl: Pt[], to: Pt, d: number, atEnd: boolean): { at: Pt; ctrl: Pt[]; tangent: Pt } | null {
  if (ctrl.length === 1) return null; // quadratic segments are left alone
  const chord = len(sub(to, from));
  const dist = Math.min(d, chord * 0.45);
  if (dist < 0.5) return null;
  if (!ctrl.length) {
    const corner = atEnd ? to : from;
    const far = atEnd ? from : to;
    const at = lerp(corner, far, dist / chord);
    return { at, ctrl: [], tangent: unit(atEnd ? sub(to, from) : sub(to, from)) };
  }
  const p = [from, ctrl[0], ctrl[1], to];
  const corner = atEnd ? to : from;
  // Distance from the corner shrinks toward it; find where it equals dist.
  let [lo, hi] = atEnd ? [0, 1] : [0, 1];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const far = len(sub(cubicAt(p, mid), corner)) > dist;
    if (atEnd ? far : !far) lo = mid;
    else hi = mid;
  }
  const t = (lo + hi) / 2;
  const [left, right] = split(p, t);
  if (atEnd) {
    const tangent = unit(sub(left[3], left[2]));
    return { at: left[3], ctrl: [left[1], left[2]], tangent: len(tangent) ? tangent : unit(sub(to, from)) };
  }
  const tangent = unit(sub(right[1], right[0]));
  return { at: right[0], ctrl: [right[1], right[2]], tangent: len(tangent) ? tangent : unit(sub(to, from)) };
}

type Kind = { kind: "round"; size: number } | { kind: "inkTrap"; size: number; depth: number };

/** Change one corner node in place; returns false when it can't be done there. */
function changeCorner(m: Nodes, k: number, how: Kind): boolean {
  const n = m.nodes.length;
  const prev = m.closed ? (k - 1 + n) % n : k - 1;
  if (prev < 0 || (!m.closed && k >= n - 1) || n < (m.closed ? 3 : 3)) return false;
  const P = m.nodes[k];
  if (P.smooth) return false;
  // Both sides are cut the same distance, capped by the shorter one, so a round corner stays a true arc.
  const reach = Math.min(how.size, 0.45 * len(sub(P, m.nodes[prev])), 0.45 * len(sub(m.nodes[(k + 1) % n], P)));
  const a = cutSegment(m.nodes[prev], m.ctrl[prev], P, reach, true);
  const c = cutSegment(P, m.ctrl[k], m.nodes[(k + 1) % n], reach, false);
  if (!a || !c) return false;
  const tA = a.tangent; // travel direction arriving at the corner
  const tC = c.tangent; // travel direction leaving it
  const cross = tA.x * tC.y - tA.y * tC.x;
  const turn = Math.acos(Math.max(-1, Math.min(1, tA.x * tC.x + tA.y * tC.y)));
  if (turn < 0.05) return false; // practically straight
  let inserted: OutlinePoint[];
  let between: Pt[][];
  if (how.kind === "round") {
    const r = Math.min(len(sub(a.at, P)), len(sub(c.at, P))) / Math.tan(turn / 2);
    const h = (4 / 3) * Math.tan(turn / 4) * r;
    inserted = [{ x: a.at.x, y: a.at.y, smooth: true }, { x: c.at.x, y: c.at.y, smooth: true }];
    between = [[{ x: a.at.x + tA.x * h, y: a.at.y + tA.y * h }, { x: c.at.x - tC.x * h, y: c.at.y - tC.y * h }]];
  } else {
    // Ink traps go into inner corners only: the path turns left there, with the filled side on its right.
    if (cross <= 0) return false;
    const bis = unit({ x: tA.x - tC.x, y: tA.y - tC.y }); // away from the opening, into the material
    const deep = { x: P.x + bis.x * how.depth, y: P.y + bis.y * how.depth };
    inserted = [{ x: a.at.x, y: a.at.y }, { x: deep.x, y: deep.y }, { x: c.at.x, y: c.at.y }];
    between = [[], []];
  }
  m.ctrl[prev] = a.ctrl;
  const after = c.ctrl;
  m.nodes.splice(k, 1, ...inserted);
  m.ctrl.splice(k, 1, ...between, after);
  return true;
}

function apply(contours: Contour[], sel: Set<PointKey>, how: Kind): { contours: Contour[]; changed: number } {
  const byContour = new Map<number, Set<number>>();
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    if (!byContour.has(ci)) byContour.set(ci, new Set());
    byContour.get(ci)!.add(pi);
  }
  let changed = 0;
  const next = contours.map((c, ci) => {
    const picked = byContour.get(ci);
    if (!picked) return c;
    const m = toNodes(c);
    if (!m) return c;
    const nodes = m.index.map((pi, k) => (picked.has(pi) ? k : -1)).filter((k) => k >= 0).sort((x, y) => y - x);
    let any = false;
    for (const k of nodes) {
      if (changeCorner(m, k, how)) {
        changed++;
        any = true;
      }
    }
    return any ? fromNodes(m) : c;
  });
  return { contours: next, changed };
}

/** Round the selected corner points with an arc that starts `size` font units along each side. */
export function roundCorners(contours: Contour[], sel: Set<PointKey>, size: number) {
  return apply(contours, sel, { kind: "round", size });
}

/** Cut an ink trap into the selected inner corners: open `size` along each side, `depth` into the shape. */
export function inkTraps(contours: Contour[], sel: Set<PointKey>, size: number, depth: number) {
  return apply(contours, sel, { kind: "inkTrap", size, depth });
}

/**
 * Round the selected corner points to a radius, as the Corners field of vector apps does: each corner gets the
 * distance along its sides that an arc of that radius needs at its angle (r / tan(angle / 2)), so sharp and
 * blunt corners get the same roundness. Smooth points are left as they are.
 */
export function roundCornersToRadius(contours: Contour[], sel: Set<PointKey>, radius: number) {
  // One corner at a time, last index first, so the indices still to do stay valid as points are added.
  const keys = [...sel]
    .map((k) => parseKey(k))
    .filter(([ci, pi]) => contours[ci]?.points[pi] && isOn(contours[ci].points[pi]))
    .sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let cur = contours;
  let changed = 0;
  for (const [ci, pi] of keys) {
    const size = sideFor(cur[ci], pi, radius);
    if (size == null) continue;
    const r = roundCorners(cur, new Set([`${ci}:${pi}` as PointKey]), size);
    if (r.changed) {
      cur = r.contours;
      changed += r.changed;
    }
  }
  return { contours: cur, changed };
}

/** Distance along each side that a `radius` arc needs at this corner, or null where there is no corner. */
function sideFor(c: Contour, pi: number, radius: number): number | null {
  const n = c.points.length;
  const p = c.points[pi];
  const near = (step: 1 | -1): OutlinePoint | null => {
    for (let s = 1; s < n; s++) {
      const j = pi + step * s;
      if (!c.closed && (j < 0 || j >= n)) return null;
      const q = c.points[((j % n) + n) % n];
      if (q.x !== p.x || q.y !== p.y) return q;
    }
    return null;
  };
  const a = near(-1);
  const b = near(1);
  if (!a || !b) return null;
  const ux = a.x - p.x, uy = a.y - p.y, vx = b.x - p.x, vy = b.y - p.y;
  const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
  const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
  if (angle < 0.01 || angle > Math.PI - 0.01) return null;
  return radius / Math.tan(angle / 2);
}

/** A corner widget: drag it into the corner to round the selected corners (Direct Selection). */
export interface CornerWidget {
  ci: number;
  pi: number;
  /** The corner point, in font units. */
  at: Pt;
  /** Unit direction into the angle, along its bisector (font units, y up). */
  dir: Pt;
  /**
   * Radius per font unit of drag along `dir`: the arc's middle sits r / sin(a/2) - r from the corner, so
   * dragging the widget that far gives radius r.
   */
  k: number;
  /** The radius it is rounded to now: 0 for a sharp corner. The widget sits where the arc's middle is. */
  r: number;
}

/**
 * The widgets for the selected corners: sharp corner points, and rounded corners with an end selected. None for
 * smooth points, ends of open paths or straight runs.
 */
export function cornerWidgets(contours: Contour[], sel: Set<PointKey>, max = 40): CornerWidget[] {
  const out: CornerWidget[] = [];
  for (const k of sel) {
    if (out.length >= max) break;
    const [ci, pi] = parseKey(k);
    const c = contours[ci];
    const p = c?.points[pi];
    if (!p || !isOn(p) || p.smooth || c.points.some((q) => q.type === "qcurve")) continue;
    const n = c.points.length;
    const near = (step: 1 | -1): Pt | null => {
      for (let s = 1; s < n; s++) {
        const j = pi + step * s;
        if (!c.closed && (j < 0 || j >= n)) return null;
        const q = c.points[((j % n) + n) % n];
        if (q.x !== p.x || q.y !== p.y) return q;
      }
      return null;
    };
    const a = near(-1);
    const b = near(1);
    if (!a || !b) continue;
    const u = unit(sub(a, p));
    const v = unit(sub(b, p));
    const angle = Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y)));
    if (angle < 0.05 || angle > Math.PI - 0.05) continue;
    const dir = unit({ x: u.x + v.x, y: u.y + v.y });
    out.push({ ci, pi, at: { x: p.x, y: p.y }, dir, k: 1 / (1 / Math.sin(angle / 2) - 1), r: 0 });
  }
  for (const lc of liveCorners(contours, sel)) {
    if (out.length >= max) break;
    out.push({ ci: lc.ci, pi: lc.a, at: lc.at, dir: lc.dir, k: lc.k, r: lc.r });
  }
  return out;
}

/** Where a widget's arc middle is, in font units: the corner itself while it is sharp. */
export function widgetAnchor(w: CornerWidget): Pt {
  return w.r ? { x: w.at.x + (w.dir.x * w.r) / w.k, y: w.at.y + (w.dir.y * w.r) / w.k } : w.at;
}

/** Screen pixels from the corner (or the arc's middle) to its widget. */
export const CORNER_WIDGET_OFFSET = 18;

// -- Live corners: a rounded corner stays a corner you can re-round ------------------------------------------
//
// Nothing is stored for this: a rounded corner is recognized by its shape. It is a curve whose ends run on
// smoothly from the sides, whose two tangent lines meet at the old corner the same distance from both ends,
// and whose handles have the length of an arc at that angle. Arcs next to other arcs (circles, ellipses) are
// not corners.

/** A rounded corner: the curve from point `a` to point `b`, the corner it rounds (`at`) and its radius. */
export interface LiveCorner {
  ci: number;
  a: number;
  b: number;
  at: Pt;
  dir: Pt;
  k: number;
  r: number;
}

const cross2 = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const dot2 = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;

/** The rounded corner on the segment after node j, ignoring its neighbours. */
function arcAt(m: Nodes, j: number): Omit<LiveCorner, "ci" | "a" | "b"> | null {
  const n = m.nodes.length;
  const ctrl = m.ctrl[j];
  if (!ctrl || ctrl.length !== 2) return null;
  const hasPrev = m.closed || j > 0;
  const hasNext = m.closed || j + 1 < n - 1;
  if (!hasPrev || !hasNext || n < 3) return null;
  const A = m.nodes[j];
  const B = m.nodes[(j + 1) % n];
  const tA = unit(sub(ctrl[0], A));
  const tB = unit(sub(B, ctrl[1]));
  if (!len(tA) || !len(tB)) return null;
  // The sides run on smoothly into the curve.
  const prevSeg = m.ctrl[(j - 1 + n) % n];
  const before = prevSeg.length ? prevSeg[prevSeg.length - 1] : m.nodes[(j - 1 + n) % n];
  const nextSeg = m.ctrl[(j + 1) % n];
  const after = nextSeg.length ? nextSeg[0] : m.nodes[(j + 2) % n];
  const inDir = unit(sub(A, before));
  const outDir = unit(sub(after, B));
  if (!len(inDir) || !len(outDir)) return null;
  if (Math.abs(cross2(inDir, tA)) > 0.03 || dot2(inDir, tA) <= 0) return null;
  if (Math.abs(cross2(tB, outDir)) > 0.03 || dot2(tB, outDir) <= 0) return null;
  const turn = Math.acos(Math.max(-1, Math.min(1, dot2(tA, tB))));
  if (turn < 0.1 || turn > Math.PI - 0.1) return null;
  // Where the tangent lines meet: A + s·tA = B − u·tB.
  const den = cross2(tA, tB);
  if (Math.abs(den) < 1e-9) return null;
  const AB = sub(B, A);
  const s = cross2(AB, tB) / den;
  const u = cross2(tA, AB) / den;
  if (s <= 0 || u <= 0 || Math.abs(s - u) > Math.max(2, 0.06 * Math.max(s, u))) return null;
  const d = (s + u) / 2;
  const r = d * Math.tan(turn / 2);
  const h = (4 / 3) * Math.tan(turn / 4) * r;
  const tol = Math.max(2, 0.12 * h);
  if (Math.abs(len(sub(ctrl[0], A)) - h) > tol || Math.abs(len(sub(ctrl[1], B)) - h) > tol) return null;
  const at = { x: A.x + tA.x * s, y: A.y + tA.y * s };
  const inside = Math.PI - turn; // the corner's own angle
  return { at, dir: unit({ x: tB.x - tA.x, y: tB.y - tA.y }), k: 1 / (1 / Math.sin(inside / 2) - 1), r: Math.round(r) };
}

/** Segment indices (after node j) that are rounded corners. */
function cornerSegments(m: Nodes): number[] {
  const n = m.nodes.length;
  const arcs = m.ctrl.map((_, j) => arcAt(m, j) !== null);
  return arcs.flatMap((isArc, j) => {
    if (!isArc) return [];
    const prev = m.closed ? (j - 1 + n) % n : j - 1;
    const next = m.closed ? (j + 1) % n : j + 1;
    return (prev >= 0 && arcs[prev]) || (next < arcs.length && arcs[next]) ? [] : [j];
  });
}

/** The rounded corners in the contours; with `sel`, only those with an end selected. */
export function liveCorners(contours: Contour[], sel?: Set<PointKey>): LiveCorner[] {
  const out: LiveCorner[] = [];
  contours.forEach((c, ci) => {
    if (c.points.some((p) => p.type === "qcurve")) return;
    const m = toNodes(c);
    if (!m) return;
    for (const j of cornerSegments(m)) {
      const a = m.index[j];
      const b = m.index[(j + 1) % m.nodes.length];
      if (sel && !sel.has(`${ci}:${a}` as PointKey) && !sel.has(`${ci}:${b}` as PointKey)) continue;
      out.push({ ci, a, b, ...arcAt(m, j)! });
    }
  });
  return out;
}

/** Put the corner back: the curve and its two ends become one corner point where the sides meet. */
function unround(c: Contour, at: Pt): Contour | null {
  const m = toNodes(c);
  if (!m) return null;
  const n = m.nodes.length;
  const j = cornerSegments(m).find((s) => {
    const arc = arcAt(m, s)!;
    return Math.abs(arc.at.x - at.x) <= 2 && Math.abs(arc.at.y - at.y) <= 2;
  });
  if (j === undefined) return null;
  const arc = arcAt(m, j)!;
  const V: OutlinePoint = { x: arc.at.x, y: arc.at.y, type: "line", smooth: false };
  // The sides' handles stay where they are: they already point along the tangents to the corner.
  if (j + 1 === n) {
    m.nodes[0] = V;
    m.nodes.pop();
    m.ctrl.pop();
    m.index.pop();
  } else {
    m.nodes.splice(j, 2, V);
    m.ctrl.splice(j, 2, m.ctrl[j + 1]);
    m.index.splice(j, 2, -1);
  }
  return fromNodes(m);
}

type Target = { ci: number; x: number; y: number };

/**
 * Get the selected corners ready to be (re)rounded: rounded ones are put back to a sharp corner first. `keys`
 * are the corner points in `base`; `targets` are where the corners are, to find them again after rounding.
 */
export function prepareCorners(contours: Contour[], sel: Set<PointKey>): { base: Contour[]; keys: Set<PointKey>; targets: Target[] } {
  const targets: Target[] = [];
  for (const w of cornerWidgets(contours, sel)) if (!w.r) targets.push({ ci: w.ci, x: w.at.x, y: w.at.y });
  const live = liveCorners(contours, sel);
  const base = contours.slice();
  for (const lc of live) {
    const back = unround(base[lc.ci], lc.at);
    if (!back) continue;
    base[lc.ci] = back;
    targets.push({ ci: lc.ci, x: Math.round(lc.at.x), y: Math.round(lc.at.y) });
  }
  const keys = new Set<PointKey>();
  for (const t of targets) {
    const pi = base[t.ci].points.findIndex((p) => isOn(p) && !p.smooth && Math.abs(p.x - t.x) <= 1 && Math.abs(p.y - t.y) <= 1);
    if (pi >= 0) keys.add(`${t.ci}:${pi}` as PointKey);
  }
  return { base, keys, targets };
}

/** The selection that keeps these corners' widgets showing: the ends of each rounded one, or the sharp point. */
export function cornerSelection(contours: Contour[], targets: Target[]): Set<PointKey> {
  const out = new Set<PointKey>();
  const live = liveCorners(contours);
  for (const t of targets) {
    const lc = live.find((l) => l.ci === t.ci && Math.abs(l.at.x - t.x) <= 2 && Math.abs(l.at.y - t.y) <= 2);
    if (lc) {
      out.add(`${t.ci}:${lc.a}` as PointKey);
      out.add(`${t.ci}:${lc.b}` as PointKey);
      continue;
    }
    const pi = contours[t.ci]?.points.findIndex((p) => isOn(p) && Math.abs(p.x - t.x) <= 1 && Math.abs(p.y - t.y) <= 1) ?? -1;
    if (pi >= 0) out.add(`${t.ci}:${pi}` as PointKey);
  }
  return out;
}

/** Round (or re-round) the selected corners to `radius`; 0 makes them sharp again. */
export function setCornerRadius(contours: Contour[], sel: Set<PointKey>, radius: number) {
  const { base, keys, targets } = prepareCorners(contours, sel);
  const next = radius > 0 ? roundCornersToRadius(base, keys, radius).contours : base;
  return { contours: next, sel: cornerSelection(next, targets), changed: targets.length };
}
