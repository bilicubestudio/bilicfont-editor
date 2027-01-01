// QA marks in the glyph editor (M19.5), worked out from the outline the editor holds: points at extrema and curves
// that turn level without a point there, inflections, lines and handles that are almost level or upright, point
// numbers, and the numbers shown for the point under the pointer. Cubic and quadratic (TrueType) outlines alike.
import type { Contour, OutlinePoint } from "../engine";

export type Pt = { x: number; y: number };

export type QaKey = "extrema" | "inflections" | "almostLevel" | "pointNumbers" | "componentNames" | "dragOutline" | "pointInfo";
export type QaFlags = Record<QaKey, boolean>;
/** The outline before a drag shows from the start; the other marks are asked for. */
export const QA_DEFAULTS: QaFlags = {
  extrema: false, inflections: false, almostLevel: false, pointNumbers: false, componentNames: false, dragOutline: true, pointInfo: false,
};

/** The stored QA flags, with anything missing or odd taken from the defaults. */
export function readQa(raw: string | null): QaFlags {
  let stored: Record<string, unknown> = {};
  try {
    const v = raw ? JSON.parse(raw) : {};
    if (v && typeof v === "object" && !Array.isArray(v)) stored = v;
  } catch {
    // keep the defaults
  }
  const out = { ...QA_DEFAULTS };
  for (const k of Object.keys(QA_DEFAULTS) as QaKey[]) if (typeof stored[k] === "boolean") out[k] = stored[k] as boolean;
  return out;
}


/** One drawn piece of a contour, with where its ends sit in the contour's point list (-1: an implied point). */
export type Segment =
  | { kind: "line"; ci: number; a: Pt; b: Pt; ia: number; ib: number }
  | { kind: "cubic"; ci: number; a: Pt; c1: Pt; c2: Pt; b: Pt; ia: number; ib: number }
  | { kind: "quad"; ci: number; a: Pt; c: Pt; b: Pt; ia: number; ib: number };

const on = (p: OutlinePoint) => p.type !== undefined;

/** The segments of one contour, in order; quadratic runs of handles are split at their implied midpoints. */
export function segments(c: Contour, ci = 0): Segment[] {
  const pts = c.points;
  const n = pts.length;
  if (n < 2) return [];
  let start = pts.findIndex(on);
  const seq: { p: Pt; i: number; on: boolean; type?: string }[] = [];
  if (start < 0) {
    // every point off the curve (a quadratic loop): start on the midpoint of the first two
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    seq.push({ p: mid, i: -1, on: true });
    for (let k = 1; k <= n; k++) seq.push({ p: pts[k % n], i: k % n, on: false });
    seq.push({ p: mid, i: -1, on: true, type: "qcurve" });
    start = 0;
  } else {
    const order = c.closed ? [...Array(n).keys()].map((k) => (start + k) % n).concat(start) : [...Array(n).keys()];
    for (const i of order) seq.push({ p: pts[i], i, on: on(pts[i]), type: pts[i].type });
  }
  const out: Segment[] = [];
  let a = seq[0];
  let pending: typeof seq = [];
  for (const q of seq.slice(1)) {
    if (!q.on) {
      pending.push(q);
      continue;
    }
    if (!pending.length) {
      if (a.p.x !== q.p.x || a.p.y !== q.p.y) out.push({ kind: "line", ci, a: a.p, b: q.p, ia: a.i, ib: q.i });
    } else if (q.type === "curve" && pending.length === 2) {
      out.push({ kind: "cubic", ci, a: a.p, c1: pending[0].p, c2: pending[1].p, b: q.p, ia: a.i, ib: q.i });
    } else {
      let from = a;
      pending.forEach((h, k) => {
        const last = k === pending.length - 1;
        const to = last ? q : { p: { x: (h.p.x + pending[k + 1].p.x) / 2, y: (h.p.y + pending[k + 1].p.y) / 2 }, i: -1, on: true };
        out.push({ kind: "quad", ci, a: from.p, c: h.p, b: to.p, ia: from.i, ib: to.i });
        from = to;
      });
    }
    a = q;
    pending = [];
  }
  return out;
}

export function at(s: Segment, t: number): Pt {
  const u = 1 - t;
  if (s.kind === "line") return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
  if (s.kind === "quad")
    return { x: u * u * s.a.x + 2 * u * t * s.c.x + t * t * s.b.x, y: u * u * s.a.y + 2 * u * t * s.c.y + t * t * s.b.y };
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: a * s.a.x + b * s.c1.x + c * s.c2.x + d * s.b.x, y: a * s.a.y + b * s.c1.y + c * s.c2.y + d * s.b.y };
}

/** Roots of a·t² + b·t + c in (lo, hi). */
function roots(a: number, b: number, c: number, lo: number, hi: number): number[] {
  const out: number[] = [];
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) out.push(-c / b);
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const r = Math.sqrt(disc);
      out.push((-b + r) / (2 * a), (-b - r) / (2 * a));
    }
  }
  return out.filter((t) => t > lo && t < hi);
}

/** Where a curve's direction is level or upright inside the segment: t values, each with its axis. */
function turns(s: Segment): { t: number; axis: "x" | "y" }[] {
  const out: { t: number; axis: "x" | "y" }[] = [];
  for (const axis of ["x", "y"] as const) {
    let ts: number[] = [];
    if (s.kind === "quad") {
      const den = s.a[axis] - 2 * s.c[axis] + s.b[axis];
      if (Math.abs(den) > 1e-12) ts = [(s.a[axis] - s.c[axis]) / den].filter((t) => t > 0 && t < 1);
    } else if (s.kind === "cubic") {
      const [p0, p1, p2, p3] = [s.a[axis], s.c1[axis], s.c2[axis], s.b[axis]];
      ts = roots(-p0 + 3 * p1 - 3 * p2 + p3, 2 * (p0 - 2 * p1 + p2), p1 - p0, 0, 1);
    }
    for (const t of ts) out.push({ t, axis });
  }
  return out;
}

/** Curves that reach their furthest left, right, top or bottom between points: where a point belongs (FontForge and
 * the OpenType spec want one there). Ends closer than `slack` units to a point are not counted. */
export function missingExtrema(contours: Contour[], slack = 1): (Pt & { ci: number; axis: "x" | "y" })[] {
  const out: (Pt & { ci: number; axis: "x" | "y" })[] = [];
  contours.forEach((c, ci) => {
    for (const s of segments(c, ci)) {
      for (const { t, axis } of turns(s)) {
        const p = at(s, t);
        // not right at an end point, and bulging past both ends on that axis by half a unit or more
        if (Math.hypot(p.x - s.a.x, p.y - s.a.y) < slack || Math.hypot(p.x - s.b.x, p.y - s.b.y) < slack) continue;
        const da = p[axis] - s.a[axis];
        const db = p[axis] - s.b[axis];
        if (!((da >= 0.5 && db >= 0.5) || (da <= -0.5 && db <= -0.5))) continue;
        out.push({ ...p, ci, axis });
      }
    }
  });
  return out;
}

/** On-curve points that sit at an extremum: the outline on both sides lies on the same side of them, on x or y. */
export function pointsAtExtrema(contours: Contour[]): { ci: number; pi: number }[] {
  const out: { ci: number; pi: number }[] = [];
  contours.forEach((c, ci) => {
    if (!c.closed) return;
    const segs = segments(c, ci);
    if (segs.length < 2) return;
    segs.forEach((s, k) => {
      if (s.ib < 0) return;
      const next = segs[(k + 1) % segs.length];
      const p = s.b;
      const before = at(s, 0.97);
      const after = at(next, 0.03);
      for (const axis of ["x", "y"] as const) {
        const d1 = before[axis] - p[axis];
        const d2 = after[axis] - p[axis];
        const e = 1e-6;
        if ((Math.abs(d1) < e && Math.abs(d2) < e) || d1 * d2 < -e * e) continue;
        if ((d1 >= -e && d2 >= -e) || (d1 <= e && d2 <= e)) {
          out.push({ ci, pi: s.ib });
          break;
        }
      }
    });
  });
  return out;
}

/** Where cubic curves change the way they bend. Quadratic pieces cannot inflect. */
export function inflections(contours: Contour[]): (Pt & { ci: number })[] {
  const out: (Pt & { ci: number })[] = [];
  contours.forEach((c, ci) => {
    for (const s of segments(c, ci)) {
      if (s.kind !== "cubic") continue;
      const d1 = { x: 3 * (s.c1.x - s.a.x), y: 3 * (s.c1.y - s.a.y) };
      const d2 = { x: 3 * (s.c2.x - s.c1.x), y: 3 * (s.c2.y - s.c1.y) };
      const d3 = { x: 3 * (s.b.x - s.c2.x), y: 3 * (s.b.y - s.c2.y) };
      const cross = (t: number) => {
        const u = 1 - t;
        const v = { x: u * u * d1.x + 2 * t * u * d2.x + t * t * d3.x, y: u * u * d1.y + 2 * t * u * d2.y + t * t * d3.y };
        const w = { x: 2 * (u * (d2.x - d1.x) + t * (d3.x - d2.x)), y: 2 * (u * (d2.y - d1.y) + t * (d3.y - d2.y)) };
        return v.x * w.y - v.y * w.x;
      };
      const [f0, f1, f2] = [cross(0), cross(0.5), cross(1)];
      for (const t of roots(2 * f0 - 4 * f1 + 2 * f2, -3 * f0 + 4 * f1 - f2, f0, 0.02, 0.98)) {
        if (cross(t - 0.01) * cross(t + 0.01) < 0) out.push({ ...at(s, t), ci });
      }
    }
  });
  return out;
}

/** How far off level or upright a direction is, in degrees (0 when exactly so), and which of the two it is near. */
export function offLevel(dx: number, dy: number): { deg: number; near: "horizontal" | "vertical" } | null {
  if (!dx && !dy) return null;
  const a = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI; // 0..90
  return a <= 45 ? { deg: a, near: "horizontal" } : { deg: 90 - a, near: "vertical" };
}

/** Lines, and handles of curves, that lean a little off level or upright: between a hair and `maxDeg`. */
export function almostLevel(contours: Contour[], maxDeg = 3): { ci: number; a: Pt; b: Pt; handle: boolean }[] {
  const out: { ci: number; a: Pt; b: Pt; handle: boolean }[] = [];
  const bad = (a: Pt, b: Pt) => {
    const o = offLevel(b.x - a.x, b.y - a.y);
    if (!o || o.deg > maxDeg) return false;
    // exactly level or upright, or off by less than a hundredth of a unit over the length, is fine
    const off = o.near === "horizontal" ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x);
    return off >= 0.01;
  };
  contours.forEach((c, ci) => {
    for (const s of segments(c, ci)) {
      if (s.kind === "line") {
        if (bad(s.a, s.b)) out.push({ ci, a: s.a, b: s.b, handle: false });
      } else if (s.kind === "cubic") {
        if (bad(s.a, s.c1)) out.push({ ci, a: s.a, b: s.c1, handle: true });
        if (bad(s.b, s.c2)) out.push({ ci, a: s.b, b: s.c2, handle: true });
      } else if (s.ia >= 0 || s.ib >= 0) {
        if (s.ia >= 0 && bad(s.a, s.c)) out.push({ ci, a: s.a, b: s.c, handle: true });
        if (s.ib >= 0 && bad(s.b, s.c)) out.push({ ci, a: s.b, b: s.c, handle: true });
      }
    }
  });
  return out;
}

/** Every point numbered through the glyph, contour after contour, handles included (TrueType's numbering). */
export function pointNumbers(contours: Contour[]): { ci: number; pi: number; n: number; x: number; y: number; on: boolean }[] {
  const out: { ci: number; pi: number; n: number; x: number; y: number; on: boolean }[] = [];
  let n = 0;
  contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => out.push({ ci, pi, n: n++, x: p.x, y: p.y, on: on(p) })),
  );
  return out;
}

const fmt = (v: number) => String(Math.round(v * 10) / 10);
const deg = (dx: number, dy: number) => {
  let a = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (a < 0) a += 360;
  return `${fmt(a)}°`;
};

/** The lines shown beside a point: where it is and, for an anchor, its handles' length and angle; for a handle, how
 * far and which way it points from its anchor. */
export function pointInfo(contours: Contour[], ci: number, pi: number): string[] {
  const c = contours[ci];
  const p = c?.points[pi];
  if (!p) return [];
  const n = c.points.length;
  const near = (d: number) => {
    const j = c.closed ? (pi + d + n) % n : pi + d;
    return j >= 0 && j < n && j !== pi ? c.points[j] : null;
  };
  const lines = [`${fmt(p.x)}, ${fmt(p.y)}`];
  if (on(p)) {
    for (const [label, d] of [["in", -1], ["out", 1]] as const) {
      const h = near(d);
      if (h && !on(h)) lines.push(`${label} ${fmt(Math.hypot(h.x - p.x, h.y - p.y))} at ${deg(h.x - p.x, h.y - p.y)}`);
    }
  } else {
    const anchor = [near(-1), near(1)].find((q) => q && on(q));
    if (anchor) lines.push(`${fmt(Math.hypot(p.x - anchor.x, p.y - anchor.y))} at ${deg(p.x - anchor.x, p.y - anchor.y)} from its point`);
  }
  return lines;
}
