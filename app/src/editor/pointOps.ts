// Point and segment operations of M18.4, as FontForge's Point menu has them: HV curve, tangent, make line, make arc,
// center between control points, insert a point at t, x or y, step through points, select open contours.
// Cubic and quadratic (TrueType) contours both; a quadratic segment with several control points in a row (implied
// points) is only made straight, not split or bent.
import type { Contour, OutlinePoint } from "../engine";
import { addAnchor, clone, fromNodes, handlesOf, isOn, key, parseKey, segmentAt, toNodes, type PointKey } from "./geometry.ts";

type Pt = { x: number; y: number };
const round = Math.round;
const isQuadratic = (c: Contour) => c.points.some((p) => p.type === "qcurve");

/** Segments whose two end points are both picked, as [contour, node] (the segment ends at that node). */
export function pickedSegments(contours: Contour[], sel: Set<PointKey>): [number, number][] {
  const out: [number, number][] = [];
  contours.forEach((c, ci) => {
    const nodes = toNodes(c);
    nodes.forEach((nd, k) => {
      if (!c.closed && k === 0) return;
      if (nodes.length < 2) return;
      const prev = nodes[(k - 1 + nodes.length) % nodes.length];
      if (sel.has(key(ci, prev.index)) && sel.has(key(ci, nd.index))) out.push([ci, k]);
    });
  });
  return out;
}

/** Picked on-curve points, as [contour, point index]. */
function pickedAnchors(contours: Contour[], sel: Set<PointKey>): [number, number][] {
  return [...sel].map(parseKey).filter(([ci, pi]) => {
    const c = contours[ci];
    return c && c.points[pi] && isOn(c.points[pi]);
  });
}

/** Rebuild contours after editing their nodes. */
function withNodes(contours: Contour[], edits: Map<number, (nodes: ReturnType<typeof toNodes>) => boolean>): Contour[] | null {
  let changed = false;
  const next = contours.map((c, ci) => {
    const edit = edits.get(ci);
    if (!edit) return c;
    const nodes = toNodes(c);
    if (!edit(nodes)) return c;
    changed = true;
    return { ...c, ...fromNodes(c.closed, nodes) };
  });
  return changed ? next : null;
}

function bySegments(contours: Contour[], sel: Set<PointKey>, edit: (nodes: ReturnType<typeof toNodes>, k: number, c: Contour) => boolean) {
  const segs = pickedSegments(contours, sel);
  const edits = new Map<number, (nodes: ReturnType<typeof toNodes>) => boolean>();
  for (const ci of new Set(segs.map(([c]) => c))) {
    // Last segment first: an edit that adds nodes then leaves the earlier node numbers as they were.
    const ks = segs.filter(([c]) => c === ci).map(([, k]) => k).sort((a, b) => b - a);
    edits.set(ci, (nodes) => ks.map((k) => edit(nodes, k, contours[ci])).some(Boolean));
  }
  return withNodes(contours, edits);
}

/** Make line: the picked segments lose their handles and become straight. */
export function makeLine(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  return bySegments(contours, sel, (nodes, k) => {
    const b = nodes[k];
    if (!b.handles.length) return false;
    b.handles = [];
    b.on.type = "line";
    return true;
  });
}

const norm = (v: Pt): Pt | null => {
  const d = Math.hypot(v.x, v.y);
  return d < 1e-9 ? null : { x: v.x / d, y: v.y / d };
};

/** The direction a contour arrives at node k's start point from the segment before (null at an open start). */
function incoming(nodes: ReturnType<typeof toNodes>, k: number, closed: boolean): Pt | null {
  const j = (k - 1 + nodes.length) % nodes.length;
  if (!closed && j === 0) return null;
  const a = nodes[j];
  const before = a.handles.length ? a.handles[a.handles.length - 1] : nodes[(j - 1 + nodes.length) % nodes.length].on;
  return norm({ x: a.on.x - before.x, y: a.on.y - before.y });
}

/**
 * Cubic pieces of a circular arc from a to b that leaves a in direction t (unit); each piece spans at most 90°.
 * Returns the handles and end point of each piece, or null when t runs along the chord (the arc is a line).
 */
export function arcPieces(a: Pt, b: Pt, t: Pt, quadratic = false): { h1: Pt; h2: Pt; end: Pt }[] | null {
  const chord = { x: b.x - a.x, y: b.y - a.y };
  const len = Math.hypot(chord.x, chord.y);
  if (len < 1e-9) return null;
  const cross = t.x * chord.y - t.y * chord.x;
  const dot = t.x * chord.x + t.y * chord.y;
  const alpha = Math.atan2(cross, dot); // signed angle from the tangent to the chord
  if (Math.abs(Math.sin(alpha)) < 1e-6) return null;
  const sweep = 2 * alpha;
  const r = len / (2 * Math.abs(Math.sin(alpha)));
  const side = Math.sign(alpha); // +1: the centre is to the left of the tangent
  const centre = { x: a.x - t.y * r * side, y: a.y + t.x * r * side };
  const start = Math.atan2(a.y - centre.y, a.x - centre.x);
  // A quadratic piece is only close to a circle up to about 45°; a cubic one up to 90°.
  const most = quadratic ? Math.PI / 4 : Math.PI / 2;
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / most - 1e-9));
  const step = sweep / n;
  // Cubic: handles of length 4/3·tan(φ/4)·r. Quadratic: one control point where the two tangents meet, tan(φ/2)·r
  // along the first (h1 and h2 are then the same point).
  const k = quadratic ? Math.tan(Math.abs(step) / 2) * r : (4 / 3) * Math.tan(Math.abs(step) / 4) * r;
  const out: { h1: Pt; h2: Pt; end: Pt }[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = start + step * i, a1 = start + step * (i + 1);
    const p0 = { x: centre.x + r * Math.cos(a0), y: centre.y + r * Math.sin(a0) };
    const p1 = i === n - 1 ? b : { x: centre.x + r * Math.cos(a1), y: centre.y + r * Math.sin(a1) };
    const s = Math.sign(step);
    const d0 = { x: -Math.sin(a0) * s, y: Math.cos(a0) * s };
    const d1 = { x: -Math.sin(a1) * s, y: Math.cos(a1) * s };
    const h1 = { x: p0.x + d0.x * k, y: p0.y + d0.y * k };
    out.push({ h1, h2: quadratic ? h1 : { x: p1.x - d1.x * k, y: p1.y - d1.y * k }, end: p1 });
  }
  return out;
}

/**
 * Make arc: each picked segment becomes a circular arc between its end points. The arc leaves the start in the
 * direction the segment already leaves it (its first handle), or carries on from the segment before; with neither,
 * it is a half circle to the left of the way the contour runs. An arc over 90° gets points between its pieces.
 */
export function makeArc(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  return bySegments(contours, sel, (nodes, k, c) => {
    const a = nodes[(k - 1 + nodes.length) % nodes.length].on;
    const b = nodes[k];
    const chord = norm({ x: b.on.x - a.x, y: b.on.y - a.y });
    if (!chord) return false;
    const quad = isQuadratic(c);
    if (quad && b.handles.length > 1) return false; // implied points: leave this segment
    let t = b.handles.length ? norm({ x: b.handles[0].x - a.x, y: b.handles[0].y - a.y }) : null;
    t ??= incoming(nodes, k, c.closed);
    // A tangent along the chord (a straight run) or back along it gives no arc: make a half circle instead.
    if (!t || Math.abs(t.x * chord.y - t.y * chord.x) < 1e-3) t = { x: -chord.y, y: chord.x };
    const pieces = arcPieces(a, b.on, t, quad);
    if (!pieces) return false;
    const r = (p: Pt): OutlinePoint => ({ x: round(p.x), y: round(p.y) });
    const type = quad ? ("qcurve" as const) : ("curve" as const);
    const hs = (p: { h1: Pt; h2: Pt }) => (quad ? [r(p.h1)] : [r(p.h1), r(p.h2)]);
    const added = pieces.slice(0, -1).map((p, i) => ({ on: { ...r(p.end), type, smooth: true }, handles: hs(p), index: -1 - i }));
    const last = pieces[pieces.length - 1];
    b.handles = hs(last);
    b.on = { ...b.on, type };
    nodes.splice(k, 0, ...added);
    return true;
  });
}

/** Center between control points: each picked point with two handles moves to halfway between them. */
export function centerBetweenHandles(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  let changed = false;
  const next = clone(contours);
  for (const [ci, pi] of pickedAnchors(contours, sel)) {
    const c = next[ci];
    const hs = handlesOf(c, pi);
    if (hs.length !== 2) continue;
    const [h1, h2] = [c.points[hs[0]], c.points[hs[1]]];
    const p = c.points[pi];
    const x = round((h1.x + h2.x) / 2), y = round((h1.y + h2.y) / 2);
    if (p.x === x && p.y === y) continue;
    p.x = x;
    p.y = y;
    changed = true;
  }
  return changed ? next : null;
}

/**
 * HV curve: the picked points become smooth with their handles level or upright, whichever is nearer their
 * present direction; each handle keeps its length.
 */
export function hvCurve(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  let changed = false;
  const next = clone(contours);
  for (const [ci, pi] of pickedAnchors(contours, sel)) {
    const c = next[ci];
    const p = c.points[pi];
    const hs = handlesOf(c, pi).map((i) => c.points[i]);
    if (!hs.length) continue;
    // The handle before the point points back, the one after forward; their difference is the direction through p.
    const before = c.points[(pi - 1 + c.points.length) % c.points.length];
    const hin = hs.find((h) => h === before) ?? null;
    const hout = hs.find((h) => h !== hin) ?? null;
    const dir = {
      x: (hout ? hout.x - p.x : 0) - (hin ? hin.x - p.x : 0),
      y: (hout ? hout.y - p.y : 0) - (hin ? hin.y - p.y : 0),
    };
    const level = Math.abs(dir.x) >= Math.abs(dir.y);
    const sx = level ? Math.sign(dir.x) || 1 : 0, sy = level ? 0 : Math.sign(dir.y) || 1;
    for (const [h, s] of [[hout, 1], [hin, -1]] as const) {
      if (!h) continue;
      const len = Math.hypot(h.x - p.x, h.y - p.y);
      const x = round(p.x + sx * s * len), y = round(p.y + sy * s * len);
      if (h.x !== x || h.y !== y) changed = true;
      h.x = x;
      h.y = y;
    }
    if (!p.smooth && hs.length === 2) changed = true;
    p.smooth = hs.length === 2 || p.smooth;
  }
  return changed ? next : null;
}

/**
 * Tangent: at a picked point between a straight segment and a curve, the curve's handle is put in line with the
 * straight segment, so the curve carries on from the line without a kink. Keeps the handle's length.
 */
export function tangent(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  let changed = false;
  const next = clone(contours);
  for (const [ci, pi] of pickedAnchors(contours, sel)) {
    const c = next[ci];
    const n = c.points.length;
    const p = c.points[pi];
    const prev = c.closed || pi > 0 ? c.points[(pi - 1 + n) % n] : null;
    const nextP = c.closed || pi < n - 1 ? c.points[(pi + 1) % n] : null;
    if (!prev || !nextP) continue;
    const prevOn = isOn(prev), nextOn = isOn(nextP);
    if (prevOn === nextOn) continue; // needs a line on one side and a handle on the other
    const lineEnd = prevOn ? prev : nextP;
    const handle = prevOn ? nextP : prev;
    const d = norm({ x: p.x - lineEnd.x, y: p.y - lineEnd.y });
    if (!d) continue;
    const len = Math.hypot(handle.x - p.x, handle.y - p.y);
    const x = round(p.x + d.x * len), y = round(p.y + d.y * len);
    if (handle.x !== x || handle.y !== y || !p.smooth) changed = true;
    handle.x = x;
    handle.y = y;
    p.smooth = true;
  }
  return changed ? next : null;
}

export type InsertAt = { t: number } | { x: number } | { y: number };

/** Parameters (0 < t < 1) where the segment ending at node k crosses the line x = v or y = v. */
/** Point on the segment ending at node k: a line, a quadratic with one control point, or a cubic. */
function pointOn(nodes: ReturnType<typeof toNodes>, k: number, t: number): Pt {
  const b = nodes[k];
  if (b.handles.length !== 1) return segmentAt(nodes, k, t);
  const a = nodes[(k - 1 + nodes.length) % nodes.length].on, h = b.handles[0], u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * h.x + t * t * b.on.x, y: u * u * a.y + 2 * u * t * h.y + t * t * b.on.y };
}

/** Split a quadratic segment (one control point) ending at node k at t; returns the new point's key index or -1. */
function splitQuad(contours: Contour[], ci: number, k: number, t: number): { contours: Contour[]; point: number } {
  const next = clone(contours);
  const c = next[ci];
  const nodes = toNodes(c);
  const a = nodes[(k - 1 + nodes.length) % nodes.length].on, b = nodes[k], h = b.handles[0];
  const q0 = { x: a.x + (h.x - a.x) * t, y: a.y + (h.y - a.y) * t };
  const q1 = { x: h.x + (b.on.x - h.x) * t, y: h.y + (b.on.y - h.y) * t };
  const m = pointOn(nodes, k, t);
  const on: OutlinePoint = { x: round(m.x), y: round(m.y), type: "qcurve", smooth: true };
  nodes.splice(k, 0, { on, handles: [{ x: round(q0.x), y: round(q0.y) }], index: -1 });
  b.handles = [{ x: round(q1.x), y: round(q1.y) }];
  next[ci] = { ...c, ...fromNodes(c.closed, nodes) };
  return { contours: next, point: next[ci].points.indexOf(on) };
}

export function crossings(nodes: ReturnType<typeof toNodes>, k: number, axis: "x" | "y", v: number): number[] {
  const f = (t: number) => pointOn(nodes, k, t)[axis] - v;
  const out: number[] = [];
  const N = 64;
  let t0 = 0, f0 = f(0);
  for (let i = 1; i <= N; i++) {
    const t1 = i / N, f1 = f(t1);
    if (f0 === 0 && t0 > 0) out.push(t0);
    else if (f0 * f1 < 0) {
      let lo = t0, hi = t1;
      for (let j = 0; j < 40; j++) {
        const mid = (lo + hi) / 2;
        if (f(lo) * f(mid) <= 0) hi = mid;
        else lo = mid;
      }
      out.push((lo + hi) / 2);
    }
    t0 = t1;
    f0 = f1;
  }
  return out.filter((t) => t > 1e-6 && t < 1 - 1e-6);
}

/** Keys of on-curve points at these places. Each split copies the contours, so new points are found again by place. */
function keysAt(contours: Contour[], at: { ci: number; x: number; y: number }[]): PointKey[] {
  const out = new Set<PointKey>();
  for (const a of at) contours[a.ci].points.forEach((p, pi) => isOn(p) && p.x === a.x && p.y === a.y && out.add(key(a.ci, pi)));
  return [...out];
}

/**
 * Insert point at: on each picked segment, a new point at parameter t, or where the segment crosses x = v or y = v
 * (every crossing). The shape does not change. Returns the contours and the new points' keys, or null.
 */
export function insertPointAt(contours: Contour[], sel: Set<PointKey>, where: InsertAt): { contours: Contour[]; added: PointKey[] } | null {
  const segs = pickedSegments(contours, sel).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let next = contours;
  const addedOn: { ci: number; x: number; y: number }[] = [];
  for (const [ci, k] of segs) {
    const nodes = toNodes(next[ci]);
    const quad = isQuadratic(next[ci]);
    if (quad && nodes[k].handles.length > 1) continue; // implied points: leave this segment
    const ts = "t" in where ? (where.t > 0 && where.t < 1 ? [where.t] : []) : crossings(nodes, k, "x" in where ? "x" : "y", "x" in where ? where.x : where.y);
    // Split at the largest t first; the part left before it is then the same segment, reparameterised.
    let span = 1;
    for (const t of ts.sort((a, b) => b - a)) {
      const r = quad && nodes[k].handles.length === 1 ? splitQuad(next, ci, k, t / span) : addAnchor(next, ci, k, t / span);
      next = r.contours;
      const np = next[ci].points[r.point];
      addedOn.push({ ci, x: np.x, y: np.y });
      span = t;
    }
  }
  if (!addedOn.length) return null;
  return { contours: next, added: keysAt(next, addedOn) };
}

/** Next / previous point: the on-curve point after (or before) the one picked, round its contour. */
export function stepPoint(contours: Contour[], sel: Set<PointKey>, by: 1 | -1): PointKey | null {
  const picked = [...sel].map(parseKey).find(([ci, pi]) => contours[ci]?.points[pi] && isOn(contours[ci].points[pi]));
  if (!picked) {
    const ci = contours.findIndex((c) => c.points.some(isOn));
    if (ci < 0) return null;
    const ons = contours[ci].points.map((p, i) => (isOn(p) ? i : -1)).filter((i) => i >= 0);
    return key(ci, by > 0 ? ons[0] : ons[ons.length - 1]);
  }
  const [ci, pi] = picked;
  const c = contours[ci];
  const ons = c.points.map((p, i) => (isOn(p) ? i : -1)).filter((i) => i >= 0);
  const at = ons.indexOf(pi);
  let j = at + by;
  if (j < 0 || j >= ons.length) {
    if (c.closed) j = (j + ons.length) % ons.length;
    else {
      // At an open end, go on to the next contour's first (or last) point.
      for (let d = 1; d <= contours.length; d++) {
        const cj = (ci + by * d + contours.length) % contours.length;
        const o = contours[cj].points.map((p, i) => (isOn(p) ? i : -1)).filter((i) => i >= 0);
        if (o.length) return key(cj, by > 0 ? o[0] : o[o.length - 1]);
      }
      return null;
    }
  }
  return key(ci, ons[j]);
}

/** Every point of the open contours. */
export function openContourKeys(contours: Contour[]): Set<PointKey> {
  const out = new Set<PointKey>();
  contours.forEach((c, ci) => {
    if (!c.closed) c.points.forEach((_, pi) => out.add(key(ci, pi)));
  });
  return out;
}

/** A new point on the segment ending at node k at t: a cubic or line split, or a quadratic one (one control point). */
function insertOn(contours: Contour[], ci: number, k: number, t: number): { contours: Contour[]; point: number } {
  const nodes = toNodes(contours[ci]);
  return isQuadratic(contours[ci]) && nodes[k].handles.length === 1 ? splitQuad(contours, ci, k, t) : addAnchor(contours, ci, k, t);
}

/**
 * Find intersections: where two segments cross (of the picked contours, or all), both get a point there, at the
 * same spot, so the crossing is a point of each. The shape stays the same. Null when nothing crosses.
 */
export function findIntersections(contours: Contour[], picked: Set<number>): { contours: Contour[]; added: PointKey[] } | null {
  const N = 64;
  type Seg = { ci: number; k: number; pts: Pt[]; box: [number, number, number, number] };
  const segs: Seg[] = [];
  contours.forEach((c, ci) => {
    if (picked.size && !picked.has(ci)) return;
    const nodes = toNodes(c);
    const quad = isQuadratic(c);
    nodes.forEach((nd, k) => {
      if ((!c.closed && k === 0) || nodes.length < 2 || (quad && nd.handles.length > 1)) return;
      const pts = Array.from({ length: N + 1 }, (_, i) => pointOn(nodes, k, i / N));
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      segs.push({ ci, k, pts, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    });
  });
  const hits = new Map<string, { ci: number; k: number; cuts: { t: number; p: Pt }[] }>();
  const add = (s: Seg, t: number, p: Pt) => {
    const id = `${s.ci}:${s.k}`;
    const h = hits.get(id) ?? { ci: s.ci, k: s.k, cuts: [] };
    if (!h.cuts.some((c) => Math.abs(c.t - t) < 1e-3)) h.cuts.push({ t, p });
    hits.set(id, h);
  };
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const a = segs[i], b = segs[j];
      if (a.box[0] > b.box[2] || b.box[0] > a.box[2] || a.box[1] > b.box[3] || b.box[1] > a.box[3]) continue;
      for (let m = 0; m < N; m++) {
        const p1 = a.pts[m], p2 = a.pts[m + 1];
        for (let n = 0; n < N; n++) {
          const q1 = b.pts[n], q2 = b.pts[n + 1];
          const d = (p2.x - p1.x) * (q2.y - q1.y) - (p2.y - p1.y) * (q2.x - q1.x);
          if (Math.abs(d) < 1e-12) continue;
          const u = ((q1.x - p1.x) * (q2.y - q1.y) - (q1.y - p1.y) * (q2.x - q1.x)) / d;
          const v = ((q1.x - p1.x) * (p2.y - p1.y) - (q1.y - p1.y) * (p2.x - p1.x)) / d;
          if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
          const ta = (m + u) / N, tb = (n + v) / N;
          // Crossings at a segment's own ends are points already (where neighbours meet).
          if (ta < 1e-3 || ta > 1 - 1e-3 || tb < 1e-3 || tb > 1 - 1e-3) continue;
          const p = { x: p1.x + (p2.x - p1.x) * u, y: p1.y + (p2.y - p1.y) * u };
          add(a, ta, p);
          add(b, tb, p);
        }
      }
    }
  }
  if (!hits.size) return null;
  let next = contours;
  const addedOn: { ci: number; x: number; y: number }[] = [];
  const order = [...hits.values()].sort((a, b) => a.ci - b.ci || b.k - a.k);
  for (const h of order) {
    let span = 1;
    for (const cut of h.cuts.sort((a, b) => b.t - a.t)) {
      const r = insertOn(next, h.ci, h.k, cut.t / span);
      next = r.contours;
      const p = next[h.ci].points[r.point];
      p.x = round(cut.p.x);
      p.y = round(cut.p.y);
      addedOn.push({ ci: h.ci, x: p.x, y: p.y });
      span = cut.t;
    }
  }
  return { contours: next, added: keysAt(next, addedOn) };
}

/**
 * Merge to line: in each run of picked points along a contour, the first and last stay, the points between go, and
 * the two are joined by a straight line.
 */
export function mergeToLine(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  let changed = false;
  const next = contours.map((c, ci) => {
    const nodes = toNodes(c);
    const m = nodes.length;
    const s = nodes.map((nd) => sel.has(key(ci, nd.index)));
    if (m < 2 || !s.some(Boolean) || (c.closed && s.every(Boolean))) return c;
    const start = c.closed ? s.findIndex((x) => !x) : 0;
    const order = Array.from({ length: m }, (_, i) => (start + i) % m);
    const drop = new Set<number>();
    let edited = false;
    for (let i = 0; i < m; ) {
      if (!s[order[i]]) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < m && s[order[j + 1]]) j++;
      if (j > i) {
        for (let x = i + 1; x < j; x++) drop.add(order[x]);
        const last = nodes[order[j]];
        last.handles = [];
        last.on = { ...last.on, type: "line", smooth: false };
        nodes[order[i]].on = { ...nodes[order[i]].on, smooth: false };
        edited = true;
      }
      i = j + 1;
    }
    if (!edited) return c;
    changed = true;
    return { ...c, ...fromNodes(c.closed, nodes.filter((_, k) => !drop.has(k))) };
  });
  return changed ? next : null;
}
