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
const cross2 = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const dot2 = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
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
  const dist = d;
  if (dist < 0.5 || chord < 1e-9) return null;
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

/** What to do at a corner. `size` is the distance to cut along each side, given the corner's angle. */
type Kind = { kind: "round"; size: (angle: number) => number } | { kind: "inkTrap"; size: number; depth: number };

/** Distances s and u where the tangent lines meet: A + s·tA = B − u·tB; null unless both lie ahead. */
function tangentMeet(A: Pt, tA: Pt, B: Pt, tB: Pt): [number, number] | null {
  const den = cross2(tA, tB);
  if (Math.abs(den) < 1e-9) return null;
  const AB = sub(B, A);
  const s = cross2(AB, tB) / den;
  const u = cross2(tA, AB) / den;
  return s > 0 && u > 0 ? [s, u] : null;
}

/** The angle between the two sides at node k, or null where there is no corner to change. */
function cornerAngle(m: Nodes, k: number): number | null {
  const n = m.nodes.length;
  if (n < 3 || m.nodes[k].smooth || (!m.closed && (k === 0 || k === n - 1))) return null;
  const P = m.nodes[k];
  const prev = (k - 1 + n) % n;
  if (m.ctrl[prev].length === 1 || m.ctrl[k].length === 1) return null; // quadratic segments are left alone
  const away = (pts: Pt[]) => unit(sub(pts.find((q) => len(sub(q, P)) > 1e-9) ?? P, P));
  const u = away([...m.ctrl[prev]].reverse().concat(m.nodes[prev]));
  const v = away([...m.ctrl[k], m.nodes[(k + 1) % n]]);
  if (!len(u) || !len(v)) return null;
  const angle = Math.acos(Math.max(-1, Math.min(1, dot2(u, v))));
  return angle < 0.01 || angle > Math.PI - 0.01 ? null : angle;
}

type CornerCut = { a: NonNullable<ReturnType<typeof cutSegment>>; c: NonNullable<ReturnType<typeof cutSegment>>; nodes: OutlinePoint[]; between: Pt[][] };

/** The points that replace corner k when both its sides are cut `reach` away from it. */
function cutCorner(m: Nodes, k: number, reach: number, how: Kind): CornerCut | null {
  const n = m.nodes.length;
  const prev = (k - 1 + n) % n;
  const P = m.nodes[k];
  const a = cutSegment(m.nodes[prev], m.ctrl[prev], P, reach, true);
  const c = cutSegment(P, m.ctrl[k], m.nodes[(k + 1) % n], reach, false);
  if (!a || !c) return null;
  const tA = a.tangent; // travel direction arriving at the corner
  const tC = c.tangent; // travel direction leaving it
  const turn = Math.acos(Math.max(-1, Math.min(1, dot2(tA, tC))));
  if (turn < 0.05) return null; // practically straight
  if (how.kind === "round") {
    // Each handle is sized to its end's distance from where the two tangent lines meet: on straight sides that
    // is the old corner and the arc is circular; on curved sides the ends sit unevenly and this keeps it smooth.
    const k = (4 / 3) * Math.tan(turn / 4) / Math.tan(turn / 2);
    const meet = tangentMeet(a.at, tA, c.at, tC);
    const fallback = Math.min(len(sub(a.at, P)), len(sub(c.at, P)));
    const [s, u] = meet ?? [fallback, fallback];
    const hA = k * s;
    const hC = k * u;
    return {
      a, c,
      // The mark keeps it a live corner even where its sides are curves or it sits beside a circle's arc.
      nodes: [{ ...a.at, smooth: true, roundStart: true }, { ...c.at, smooth: true }],
      between: [[{ x: a.at.x + tA.x * hA, y: a.at.y + tA.y * hA }, { x: c.at.x - tC.x * hC, y: c.at.y - tC.y * hC }]],
    };
  }
  // Ink traps go into inner corners only: the path turns left there, with the filled side on its right.
  if (cross2(tA, tC) <= 0) return null;
  const bis = unit({ x: tA.x - tC.x, y: tA.y - tC.y }); // away from the opening, into the material
  // The mark keeps it a live ink trap: its size and depth can be changed later.
  const deep: OutlinePoint = { x: P.x + bis.x * how.depth, y: P.y + bis.y * how.depth, trap: [Math.round(reach), Math.round(how.depth)] };
  return { a, c, nodes: [{ ...a.at }, deep, { ...c.at }], between: [[], []] };
}

/**
 * Change the picked corners of one contour. Every cut is measured on the original sides, so the result does not
 * depend on the order of the corners and a symmetric shape stays symmetric.
 */
function changeCorners(m: Nodes, picked: number[], how: Kind): { nodes: Nodes; changed: number } {
  const n = m.nodes.length;
  const angles = new Map<number, number>();
  for (const k of picked) {
    const angle = cornerAngle(m, k);
    if (angle !== null) angles.set(k, angle);
  }
  // How much of segment s a corner may use, with node `other` at its far end.
  const share = (s: number, other: number): number => {
    const side = len(sub(m.nodes[(s + 1) % n], m.nodes[s]));
    if (how.kind === "inkTrap" || m.ctrl[s].length) return 0.45 * side;
    if (angles.has(other)) return side / 2; // two rounded corners meet in the middle
    // A smooth point can take over from the arc; a sharp one keeps a bit of its side.
    return m.nodes[other].smooth ? side : Math.min(0.9 * side, side - 1);
  };
  const cuts = new Map<number, CornerCut>();
  for (const [k, angle] of angles) {
    const prev = (k - 1 + n) % n;
    const size = how.kind === "round" ? how.size(angle) : how.size;
    const cut = cutCorner(m, k, Math.min(size, share(prev, prev), share(k, (k + 1) % n)), how);
    if (cut) cuts.set(k, cut);
  }

  const nodes: OutlinePoint[] = [];
  const ctrl: Pt[][] = [];
  const segStarts: number[] = []; // for each original segment, where its (cut) start is in `nodes`
  for (let k = 0; k < n; k++) {
    const cut = cuts.get(k);
    nodes.push(...(cut ? cut.nodes : [m.nodes[k]]));
    if (cut) ctrl.push(...cut.between);
    if (k >= m.ctrl.length) break; // the last node of an open contour
    const end = cuts.get((k + 1) % n);
    const rest = end ? end.a.ctrl : m.ctrl[k];
    // A curve cut at both ends: trim its start from what the cut at its end left.
    ctrl.push(cut ? (end ? cutSegment(m.nodes[k], rest, end.a.at, len(sub(cut.c.at, m.nodes[k])), false)?.ctrl ?? rest : cut.c.ctrl) : rest);
    segStarts.push(nodes.length - 1);
  }

  // Where rounded corners use up a straight side, its two ends become one point shared by both arcs.
  if (how.kind === "round") {
    const drop = new Set<number>();
    segStarts.forEach((i, k) => {
      const next = (k + 1) % n;
      const j = (i + 1) % nodes.length;
      if (ctrl[i].length || !(cuts.has(k) || cuts.has(next)) || len(sub(nodes[j], nodes[i])) > 0.99) return;
      const at = !cuts.has(k) ? nodes[i] : !cuts.has(next) ? nodes[j] : lerp(nodes[i], nodes[j], 0.5);
      nodes[j] = { ...nodes[j], x: at.x, y: at.y, smooth: true, cornerJoin: true };
      drop.add(i);
    });
    const keep = (_: unknown, i: number) => !drop.has(i);
    return { nodes: { nodes: nodes.filter(keep), ctrl: ctrl.filter(keep), closed: m.closed, index: [] }, changed: cuts.size };
  }
  return { nodes: { nodes, ctrl, closed: m.closed, index: [] }, changed: cuts.size };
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
    const r = changeCorners(m, m.index.flatMap((pi, k) => (picked.has(pi) ? [k] : [])), how);
    changed += r.changed;
    return r.changed ? { ...c, ...fromNodes(r.nodes) } : c;
  });
  return { contours: next, changed };
}

/** Round the selected corner points with an arc that starts `size` font units along each side. */
export function roundCorners(contours: Contour[], sel: Set<PointKey>, size: number) {
  return apply(contours, sel, { kind: "round", size: () => size });
}

/** Cut an ink trap into the selected inner corners: open `size` along each side, `depth` into the shape. */
export function inkTraps(contours: Contour[], sel: Set<PointKey>, size: number, depth: number) {
  return apply(contours, sel, { kind: "inkTrap", size, depth });
}

/**
 * Round the selected corner points to a radius, as the Corners field of vector apps does: each corner gets the
 * distance along its sides that an arc of that radius needs at its angle (r / tan(angle / 2)), so sharp and
 * blunt corners get the same roundness. Corners that share a side get at most half of it each, so a big enough
 * radius rounds a square into a circle. Smooth points are left as they are.
 */
export function roundCornersToRadius(contours: Contour[], sel: Set<PointKey>, radius: number) {
  return apply(contours, sel, { kind: "round", size: (angle) => radius / Math.tan(angle / 2) });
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
// A rounded corner is recognized by its shape, with nothing stored. It is a curve whose ends run on
// smoothly from the sides, whose two tangent lines meet at the old corner the same distance from both ends,
// and whose handles have the length of an arc at that angle. Arcs next to other arcs (circles, ellipses) are
// not corners, unless rounding made them meet: the point they share is then marked `cornerJoin`, which tells a
// fully rounded square from a drawn circle.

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
  // A marked rounded corner: its own handles give the tangents, and it stays live while they still fit an arc.
  if (A.roundStart) {
    // Whole-unit points make a short handle's direction rough: where a side runs on in line and is longer, its
    // direction is the more exact one.
    const sideDir = (from: Pt, to: Pt, handle: Pt, h: number): Pt => {
      const d = unit(sub(to, from));
      const slack = Math.max(0.03, 1.5 / Math.max(1e-9, h) + 1.5 / Math.max(1e-9, len(sub(to, from))));
      return len(d) && Math.abs(cross2(d, handle)) <= slack && dot2(d, handle) > 0 && len(sub(to, from)) > h ? d : handle;
    };
    const prevSeg = m.ctrl[(j - 1 + n) % n];
    const nextSeg = m.ctrl[(j + 1) % n];
    const before = hasPrev ? (prevSeg.length ? prevSeg[prevSeg.length - 1] : m.nodes[(j - 1 + n) % n]) : A;
    const after = hasNext ? (nextSeg.length ? nextSeg[0] : m.nodes[(j + 2) % n]) : B;
    const tIn = sideDir(before, A, tA, len(sub(ctrl[0], A)));
    const tOut = sideDir(B, after, tB, len(sub(B, ctrl[1])));
    const turn = Math.acos(Math.max(-1, Math.min(1, dot2(tIn, tOut))));
    if (turn < 0.05 || turn > Math.PI - 0.05) return null;
    const meet = tangentMeet(A, tIn, B, tOut);
    if (!meet) return null;
    const [s, u] = meet;
    const k = (4 / 3) * Math.tan(turn / 4) / Math.tan(turn / 2);
    const fits = (h: number, d: number) => Math.abs(h - k * d) <= Math.max(2, 0.25 * k * d);
    if (!fits(len(sub(ctrl[0], A)), s) || !fits(len(sub(ctrl[1], B)), u)) return null;
    const at = { x: A.x + tIn.x * s, y: A.y + tIn.y * s };
    const inside = Math.PI - turn;
    const r = ((s + u) / 2) / Math.tan(turn / 2);
    return { at, dir: unit({ x: tOut.x - tIn.x, y: tOut.y - tIn.y }), k: 1 / (1 / Math.sin(inside / 2) - 1), r: Math.round(r) };
  }
  // The sides run on smoothly into the curve.
  const prevSeg = m.ctrl[(j - 1 + n) % n];
  const before = prevSeg.length ? prevSeg[prevSeg.length - 1] : m.nodes[(j - 1 + n) % n];
  const nextSeg = m.ctrl[(j + 1) % n];
  const after = nextSeg.length ? nextSeg[0] : m.nodes[(j + 2) % n];
  const inDir = unit(sub(A, before));
  const outDir = unit(sub(after, B));
  if (!len(inDir) || !len(outDir)) return null;
  // Points sit on whole units, so a short handle's direction is only so exact: allow for that.
  const slackA = Math.max(0.03, 1.5 / len(sub(ctrl[0], A)) + 1.5 / len(sub(A, before)));
  const slackB = Math.max(0.03, 1.5 / len(sub(B, ctrl[1])) + 1.5 / len(sub(after, B)));
  if (Math.abs(cross2(inDir, tA)) > slackA || dot2(inDir, tA) <= 0) return null;
  if (Math.abs(cross2(tB, outDir)) > slackB || dot2(tB, outDir) <= 0) return null;
  // Where the tangent lines meet: A + s·tA = B − u·tB. Each line takes its direction from the longer of the
  // side and the handle, since whole-unit points make the longer one more exact.
  const tIn = len(sub(A, before)) > len(sub(ctrl[0], A)) ? inDir : tA;
  const tOut = len(sub(after, B)) > len(sub(B, ctrl[1])) ? outDir : tB;
  const turn = Math.acos(Math.max(-1, Math.min(1, dot2(tIn, tOut))));
  if (turn < 0.1 || turn > Math.PI - 0.1) return null;
  const den = cross2(tIn, tOut);
  if (Math.abs(den) < 1e-9) return null;
  const AB = sub(B, A);
  const s = cross2(AB, tOut) / den;
  const u = cross2(tIn, AB) / den;
  if (s <= 0 || u <= 0 || Math.abs(s - u) > Math.max(2, 0.06 * Math.max(s, u))) return null;
  const d = (s + u) / 2;
  const r = d / Math.tan(turn / 2);
  const h = (4 / 3) * Math.tan(turn / 4) * r;
  const tol = Math.max(2, 0.12 * h);
  if (Math.abs(len(sub(ctrl[0], A)) - h) > tol || Math.abs(len(sub(ctrl[1], B)) - h) > tol) return null;
  const at = { x: A.x + tIn.x * s, y: A.y + tIn.y * s };
  const inside = Math.PI - turn; // the corner's own angle
  return { at, dir: unit({ x: tOut.x - tIn.x, y: tOut.y - tIn.y }), k: 1 / (1 / Math.sin(inside / 2) - 1), r: Math.round(r) };
}

/** Segment indices (after node j) that are rounded corners. */
function cornerSegments(m: Nodes): number[] {
  const n = m.nodes.length;
  const arcs = m.ctrl.map((_, j) => arcAt(m, j) !== null);
  return arcs.flatMap((isArc, j) => {
    if (!isArc) return [];
    if (m.nodes[j].roundStart) return [j]; // marked by rounding: a corner whatever is beside it
    const prev = m.closed ? (j - 1 + n) % n : j - 1;
    const next = m.closed ? (j + 1) % n : j + 1;
    const drawnBefore = prev >= 0 && arcs[prev] && !m.nodes[j].cornerJoin;
    const drawnAfter = next < arcs.length && arcs[next] && !m.nodes[(j + 1) % n].cornerJoin;
    return drawnBefore || drawnAfter ? [] : [j];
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
  const j = nearest(cornerSegments(m).map((s) => ({ s, ...arcAt(m, s)! })), at)?.s;
  if (j === undefined) return null;
  const arc = arcAt(m, j)!;
  const V: OutlinePoint = { x: arc.at.x, y: arc.at.y, type: "line", smooth: false };
  // The sides' handles stay where they are: they already point along the tangents to the corner. An end shared
  // with another rounded corner stays too, as the end of that one.
  const nodes: OutlinePoint[] = [];
  const ctrl: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    const node = m.nodes[i];
    const isEnd = i === j || i === (j + 1) % n;
    if (isEnd && node.cornerJoin) {
      const { cornerJoin: _, ...end } = node;
      if (i === j) {
        // This end started the arc being put back, so it loses that mark; it still ends the corner before it.
        delete end.roundStart;
        nodes.push(end, V);
        ctrl.push([], []);
      } else {
        nodes.push(end);
        ctrl.push(m.ctrl[i]);
      }
    } else if (i === j) {
      nodes.push(V);
      ctrl.push([]);
    } else if (!isEnd) {
      nodes.push(node);
      if (i < m.ctrl.length) ctrl.push(m.ctrl[i]);
    }
    // An end that goes hands its side on to the corner point.
  }
  if (!m.nodes[(j + 1) % n].cornerJoin) ctrl[nodes.indexOf(V)] = m.ctrl[(j + 1) % n];
  return { ...c, ...fromNodes({ nodes, ctrl, closed: m.closed, index: [] }) };
}

type Target = { ci: number; x: number; y: number };

/** The rounded corner whose old corner point is closest to `at`, if it is close enough to be that one. */
function nearest<T extends { at: Pt; r: number }>(arcs: T[], at: Pt): T | undefined {
  let best: T | undefined;
  let bestD = Infinity;
  for (const arc of arcs) {
    const d = len(sub(arc.at, at));
    // Between curves the arc's tangents meet away from the old corner, further the bigger the radius.
    if (d < bestD && d <= Math.max(3, 0.6 * arc.r)) [best, bestD] = [arc, d];
  }
  return best;
}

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
    const lc = nearest(live.filter((l) => l.ci === t.ci), t);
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

// -- Live ink traps: an ink trap stays one you can re-cut ------------------------------------------------------
//
// The deepest point of an ink trap carries a mark with its size and depth (`trap`, kept in the font). It sits between two straight
// lines that come from the ends cut into the sides; where the sides run on past those ends they meet at the old
// corner, which gives the trap's size (how far along the sides it opens) and depth (how far in it goes).

/** An ink trap: the side ends `a` and `c`, its deepest point `d` (point indices), the old corner, size and depth. */
export interface LiveTrap {
  ci: number;
  a: number;
  d: number;
  c: number;
  at: Pt;
  size: number;
  depth: number;
}

/** The ink trap whose deepest point is node j, if it still has the shape of one. */
function trapAt(m: Nodes, j: number): Omit<LiveTrap, "ci" | "a" | "d" | "c"> | null {
  const n = m.nodes.length;
  const D = m.nodes[j];
  if (!D.trap || n < 5 || (!m.closed && (j < 2 || j > n - 3))) return null;
  const ia = (j - 1 + n) % n;
  const ic = (j + 1) % n;
  if (m.ctrl[ia]?.length || m.ctrl[j]?.length) return null; // both sides of the notch are straight
  const A = m.nodes[ia];
  const C = m.nodes[ic];
  const ip = (ia - 1 + n) % n;
  const before = m.ctrl[ip].length ? m.ctrl[ip][m.ctrl[ip].length - 1] : m.nodes[ip];
  const after = m.ctrl[ic].length ? m.ctrl[ic][0] : m.nodes[(ic + 1) % n];
  const tIn = unit(sub(A, before));
  const tOut = unit(sub(after, C));
  if (!len(tIn) || !len(tOut)) return null;
  const meet = tangentMeet(A, tIn, C, tOut);
  if (!meet) return null;
  const at = { x: A.x + tIn.x * meet[0], y: A.y + tIn.y * meet[0] };
  // The notch goes into the shape: the deepest point lies beyond the old corner, on the material's side.
  const depth = len(sub(D, at));
  if (depth < 0.5 || cross2(tIn, tOut) <= 0) return null;
  const into = unit(sub(tIn, tOut)); // along the bisector, into the material
  if (dot2(sub(D, at), into) < 0.7 * depth) return null; // moved off (or out of the shape): an ordinary point now
  // Points sit on whole units, so measuring gives back the size and depth only roughly: while they still fit, the
  // ones the trap was cut with are the answer; a trap edited by hand shows what it measures now.
  const size = (meet[0] + meet[1]) / 2;
  const [s0, d0] = D.trap;
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(2, 0.1 * b);
  return near(size, s0) && near(depth, d0) ? { at, size: s0, depth: d0 } : { at, size: Math.round(size), depth: Math.round(depth) };
}

/** The ink traps in the contours; with `sel`, only those with a point selected. */
export function liveTraps(contours: Contour[], sel?: Set<PointKey>): LiveTrap[] {
  const out: LiveTrap[] = [];
  contours.forEach((c, ci) => {
    if (c.points.some((p) => p.type === "qcurve")) return;
    const m = toNodes(c);
    if (!m) return;
    const n = m.nodes.length;
    m.nodes.forEach((node, j) => {
      if (!node.trap) return;
      const t = trapAt(m, j);
      if (!t) return;
      const [a, d, cc] = [m.index[(j - 1 + n) % n], m.index[j], m.index[(j + 1) % n]];
      if (sel && ![a, d, cc].some((pi) => sel.has(`${ci}:${pi}` as PointKey))) return;
      out.push({ ci, a, d, c: cc, ...t });
    });
  });
  return out;
}

/** Put the corner back: the trap's three points become one corner point where the sides meet. */
function untrap(c: Contour, at: Pt): Contour | null {
  const m = toNodes(c);
  if (!m) return null;
  const n = m.nodes.length;
  let j = -1;
  let best = Infinity;
  m.nodes.forEach((node, i) => {
    const t = node.trap ? trapAt(m, i) : null;
    const dist = t ? len(sub(t.at, at)) : Infinity;
    if (dist < best && dist <= 3) [j, best] = [i, dist];
  });
  if (j < 0) return null;
  const t = trapAt(m, j)!;
  const ia = (j - 1 + n) % n;
  const ic = (j + 1) % n;
  const V: OutlinePoint = { x: t.at.x, y: t.at.y, type: "line", smooth: false };
  const nodes: OutlinePoint[] = [];
  const ctrl: Pt[][] = [];
  for (let i = 0; i < n; i++) {
    if (i === ia || i === ic) continue;
    if (i === j) {
      nodes.push(V);
      if (ic < m.ctrl.length) ctrl.push(m.ctrl[ic]); // the side after the trap now leaves from the corner
      continue;
    }
    nodes.push(m.nodes[i]);
    if (i < m.ctrl.length) ctrl.push(m.ctrl[i]); // the side before the trap's end now runs to the corner
  }
  // With node 0 inside the trap, the contour starts somewhere new; toNodes/fromNodes only need a consistent order.
  return { ...c, ...fromNodes({ nodes, ctrl, closed: m.closed, index: [] }) };
}

/**
 * Cut (or re-cut) ink traps at the selected corners: selected ink traps are put back to their corner first and cut
 * again at `size` and `depth`. Returns the contours, the selection that keeps the traps picked, and how many changed.
 */
export function setInkTraps(contours: Contour[], sel: Set<PointKey>, size: number, depth: number) {
  const targets: Target[] = [];
  const live = liveTraps(contours, sel);
  const inTrap = new Set(live.flatMap((t) => [t.a, t.d, t.c].map((pi) => `${t.ci}:${pi}`)));
  const base = contours.slice();
  for (const t of live) {
    const back = untrap(base[t.ci], t.at);
    if (!back) continue;
    base[t.ci] = back;
    targets.push({ ci: t.ci, x: Math.round(t.at.x), y: Math.round(t.at.y) });
  }
  for (const k of sel) {
    if (inTrap.has(k)) continue;
    const [ci, pi] = parseKey(k);
    const p = contours[ci]?.points[pi];
    if (p && isOn(p) && !p.smooth) targets.push({ ci, x: p.x, y: p.y });
  }
  const keys = new Set<PointKey>();
  for (const t of targets) {
    const pi = base[t.ci].points.findIndex((p) => isOn(p) && !p.smooth && Math.abs(p.x - t.x) <= 1 && Math.abs(p.y - t.y) <= 1);
    if (pi >= 0) keys.add(`${t.ci}:${pi}` as PointKey);
  }
  const r = inkTraps(base, keys, size, depth);
  // Keep the new traps picked, so their size and depth show and can be changed again.
  const out = new Set<PointKey>();
  const traps = liveTraps(r.contours);
  for (const t of targets) {
    const hit = traps.find((x) => x.ci === t.ci && len(sub(x.at, t)) <= 3);
    if (hit) for (const pi of [hit.a, hit.d, hit.c]) out.add(`${hit.ci}:${pi}` as PointKey);
  }
  return { contours: r.changed ? r.contours : contours, sel: out, changed: r.changed, recut: live.length };
}
