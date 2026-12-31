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
  const a = cutSegment(m.nodes[prev], m.ctrl[prev], P, how.size, true);
  const c = cutSegment(P, m.ctrl[k], m.nodes[(k + 1) % n], how.size, false);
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
}

/** The widgets for the selected corner points: none for smooth points, ends of open paths or straight runs. */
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
    out.push({ ci, pi, at: { x: p.x, y: p.y }, dir, k: 1 / (1 / Math.sin(angle / 2) - 1) });
  }
  return out;
}

/** Screen pixels from the corner to its widget while nothing is rounded. */
export const CORNER_WIDGET_OFFSET = 18;
