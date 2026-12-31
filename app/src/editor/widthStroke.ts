// Width tool: a stroke whose width changes along an open path. Widths sit on anchor points (`w`, in font units,
// kept by the engine in the point's name); between them the width changes smoothly with distance along the path,
// and an end without one takes the stroke width from the editor bar.
import type { Contour, OutlinePoint } from "../engine.ts";
import { fitPencil } from "./pencil.ts";

type Pt = { x: number; y: number };
type Sample = { p: Pt; d: Pt; s: number };
type Cap = "butt" | "round" | "square";
/**
 * The pen's shape, as on the editor bar: round (a circle as wide as the stroke), or a broad pen (flat, rounded:
 * the broad pen with round ends, oval) the stroke's width long and `ratio` of it thick, held at `angle` degrees.
 * Width points scale the whole pen.
 */
export type WidthPen = { nib: "round" | "flat" | "rounded" | "oval"; angle: number; ratio: number };
const ROUND_PEN: WidthPen = { nib: "round", angle: 0, ratio: 1 };

const isOn = (p: OutlinePoint) => p.type !== undefined;

/** An open path with a width set on at least one of its anchors. */
export function profiled(c: Contour): boolean {
  return !c.closed && c.points.length > 1 && c.points.some((p) => isOn(p) && (p.w ?? 0) > 0) && !c.points.some((p) => p.type === "qcurve");
}

const norm = (v: Pt): Pt => {
  const l = Math.hypot(v.x, v.y);
  return l > 1e-9 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};

/** The path as segments of samples, each with its direction and distance along the path. */
function sampleSegments(c: Contour): { segs: Sample[][]; anchorS: number[]; anchors: OutlinePoint[] } {
  const anchors: OutlinePoint[] = [];
  const segs: Sample[][] = [];
  const anchorS: number[] = [];
  let s = 0;
  let from: OutlinePoint | null = null;
  let handles: Pt[] = [];
  for (const p of c.points) {
    if (!isOn(p)) {
      handles.push(p);
      continue;
    }
    if (from) {
      const pts: Pt[] = handles.length === 2 ? [from, handles[0], handles[1], p] : [from, p];
      const steps = pts.length === 4 ? 32 : 16;
      const seg: Sample[] = [];
      let prev: Pt | null = null;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const at = pts.length === 4 ? cubic(pts, t) : { x: from.x + (p.x - from.x) * t, y: from.y + (p.y - from.y) * t };
        let d = pts.length === 4 ? cubicD(pts, t) : { x: p.x - from.x, y: p.y - from.y };
        if (Math.hypot(d.x, d.y) < 1e-6) d = { x: p.x - from.x, y: p.y - from.y };
        if (prev) s += Math.hypot(at.x - prev.x, at.y - prev.y);
        seg.push({ p: at, d: norm(d), s });
        prev = at;
      }
      segs.push(seg);
    }
    anchors.push(p);
    anchorS.push(s);
    from = p;
    handles = [];
  }
  return { segs, anchorS, anchors };
}

function cubic(p: Pt[], t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p[0].x + 3 * u * u * t * p[1].x + 3 * u * t * t * p[2].x + t * t * t * p[3].x,
    y: u * u * u * p[0].y + 3 * u * u * t * p[1].y + 3 * u * t * t * p[2].y + t * t * t * p[3].y,
  };
}
function cubicD(p: Pt[], t: number): Pt {
  const u = 1 - t;
  return {
    x: 3 * u * u * (p[1].x - p[0].x) + 6 * u * t * (p[2].x - p[1].x) + 3 * t * t * (p[3].x - p[2].x),
    y: 3 * u * u * (p[1].y - p[0].y) + 6 * u * t * (p[2].y - p[1].y) + 3 * t * t * (p[3].y - p[2].y),
  };
}

/** The width at every anchor: its own, or evened out between the nearest set ones (the ends default to `base`). */
export function anchorWidths(c: Contour, base: number): number[] {
  const { anchorS, anchors } = sampleSegments(c);
  const stops = anchors.map((a, i) => ({ s: anchorS[i], w: a.w && a.w > 0 ? a.w : i === 0 || i === anchors.length - 1 ? base : NaN }));
  return stops.map((st, i) => {
    if (!Number.isNaN(st.w)) return st.w;
    let a = i - 1;
    while (Number.isNaN(stops[a].w)) a--;
    let b = i + 1;
    while (Number.isNaN(stops[b].w)) b++;
    const span = stops[b].s - stops[a].s;
    return span > 0 ? stops[a].w + ((st.s - stops[a].s) / span) * (stops[b].w - stops[a].w) : stops[a].w;
  });
}

/** The width along the path, at distance `s`: eased between width points, so the edge has no kink at one. */
function halfWidth(anchorS: number[], ws: number[], s: number): number {
  let k = 0;
  while (k < anchorS.length - 2 && s > anchorS[k + 1]) k++;
  const span = anchorS[k + 1] - anchorS[k];
  const u = span > 0 ? Math.min(1, Math.max(0, (s - anchorS[k]) / span)) : 0;
  const t = u * u * (3 - 2 * u);
  return (ws[k] + (ws[k + 1] - ws[k]) * t) / 2;
}

/**
 * The pen at one place: a polygon within a quarter unit of the circle, drawn just around it (not inside), so the
 * cross-strokes' ends always fall inside it and the pieces meet cleanly. Its corners are turned off the axes (by
 * `phase` of a step), so its edges don't run along a straight stroke's sides.
 */
function disc(c: Pt, r: number, phase = 0.3819): Pt[] {
  const n = Math.min(64, Math.max(16, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.25 / Math.max(r, 0.25))))));
  const R = r / Math.cos(Math.PI / n);
  return Array.from({ length: n }, (_, k) => ({ x: c.x + Math.cos((2 * Math.PI * (k + phase)) / n) * R, y: c.y + Math.sin((2 * Math.PI * (k + phase)) / n) * R }));
}

/**
 * A broad pen at one place, `w` long: a convex polygon counterclockwise. `phase` (0–1) turns it and swells it by a
 * hair (under a fifth of a percent), so the pieces' edges never lie exactly along each other.
 */
function nibAt(c: Pt, w: number, pen: WidthPen, phase: number): Pt[] {
  const swell = 1 + phase * 2e-3;
  const hl = (w / 2) * swell;
  const ht = Math.max(0.25, (w * Math.max(0.01, Math.min(1, pen.ratio))) / 2) * swell;
  const a = (pen.angle * Math.PI) / 180 + phase * 2e-3;
  const [ca, sa] = [Math.cos(a), Math.sin(a)];
  let local: Pt[];
  if (pen.nib === "flat") {
    local = [{ x: -hl, y: -ht }, { x: hl, y: -ht }, { x: hl, y: ht }, { x: -hl, y: ht }];
  } else {
    // Steps within a quarter unit of the true curve, drawn just around it (as `disc`).
    const r = pen.nib === "rounded" ? ht : Math.max(hl, ht);
    const n = Math.min(64, Math.max(16, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.25 / Math.max(r, 0.25))))));
    const grow = 1 / Math.cos(Math.PI / n);
    if (pen.nib === "oval") {
      local = Array.from({ length: n }, (_, k) => {
        const t = (2 * Math.PI * (k + 0.5)) / n;
        return { x: Math.cos(t) * hl * grow, y: Math.sin(t) * ht * grow };
      });
    } else {
      // Two half circles of the pen's thickness, at its two ends.
      const reach = Math.max(0, hl - ht);
      const half = Math.ceil(n / 2);
      local = [];
      for (const side of [1, -1]) {
        for (let k = 0; k <= half; k++) {
          const t = -Math.PI / 2 + (Math.PI * k) / half + (side < 0 ? Math.PI : 0);
          local.push({ x: side * reach + Math.cos(t) * ht * grow, y: Math.sin(t) * ht * grow });
        }
      }
    }
  }
  return local.map((q) => ({ x: c.x + q.x * ca - q.y * sa, y: c.y + q.x * sa + q.y * ca }));
}

/** Convex hull, counterclockwise (y up), without collinear points. */
function hull(pts: Pt[]): Pt[] {
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const turn = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && turn(lower[lower.length - 2], lower[lower.length - 1], q) <= 1e-9) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (const q of p.reverse()) {
    while (upper.length >= 2 && turn(upper[upper.length - 2], upper[upper.length - 1], q) <= 1e-9) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/**
 * The pieces the pen sweeps, each a convex polygon counterclockwise: between neighbouring samples the hull of the
 * two cross-strokes, a disc where the path turns a corner, and the caps. Where the path bends tighter than the pen
 * or the width changes fast, the cross-strokes miss part of the pen, so there the piece is the hull of the two
 * pens themselves: exactly what a round pen sweeps.
 */
type Core = { c: Pt; r: number };

function sweepPieces(c: Contour, base: number, cap: Cap, pen: WidthPen = ROUND_PEN): { pieces: Pt[][]; cores: Core[][] } | null {
  if (!profiled(c)) return null;
  const { segs, anchorS } = sampleSegments(c);
  if (!segs.length) return null;
  const ws = anchorWidths(c, base);
  if (pen.nib !== "round") return broadPieces(segs, anchorS, ws, pen, cap);
  const across = (sm: Sample): [Pt, Pt] => {
    const r = halfWidth(anchorS, ws, sm.s);
    return [{ x: sm.p.x - sm.d.y * r, y: sm.p.y + sm.d.x * r }, { x: sm.p.x + sm.d.y * r, y: sm.p.y - sm.d.x * r }];
  };
  const pieces: Pt[][] = [];
  // The pen circles inside each piece (none for a plain cross-stroke piece): a quick test for being inside it.
  const cores: Core[][] = [];
  const add = (poly: Pt[], core: Core[]) => {
    if (poly.length < 3) return;
    pieces.push(poly);
    cores.push(core);
  };
  const total = segs[segs.length - 1][segs[segs.length - 1].length - 1].s;
  segs.forEach((seg, k) => {
    for (let i = 1; i < seg.length; i++) {
      const [a, b] = [seg[i - 1], seg[i]];
      const ra = halfWidth(anchorS, ws, a.s);
      const rb = halfWidth(anchorS, ws, b.s);
      const ds = Math.max(1e-9, b.s - a.s);
      const bend = Math.acos(Math.max(-1, Math.min(1, a.d.x * b.d.x + a.d.y * b.d.y))) / ds; // 1 / radius of the path
      // A butt end cuts the pen off square, so the whole pen is not swept right at it.
      const nearButt = cap === "butt" && (a.s < ra || b.s > total - rb);
      // Where the path bends or the width changes, the cross-strokes fall short of the pen: sweep the pen itself.
      const whole = !nearButt && (bend * Math.max(ra, rb) > 0.1 || Math.abs(rb - ra) / ds > 0.05);
      // Each piece turns its pens a little differently, so no two pieces share an edge or run along each other.
      const phase = (pieces.length * 0.618034) % 1;
      if (whole) add(hull([...disc(a.p, ra, phase), ...disc(b.p, rb, phase)]), [{ c: a.p, r: ra }, { c: b.p, r: rb }]);
      else add(hull([...across(a), ...across(b)]), []);
    }
    // A corner between this segment and the next: round, as a round pen would draw it.
    const next = segs[k + 1];
    const end = seg[seg.length - 1];
    if (next && end.d.x * next[0].d.x + end.d.y * next[0].d.y < 0.9999) {
      const r = halfWidth(anchorS, ws, end.s);
      add(disc(end.p, r), [{ c: end.p, r }]);
    }
  });
  const first = segs[0][0];
  const lastSeg = segs[segs.length - 1];
  const last = lastSeg[lastSeg.length - 1];
  for (const [sm, out] of [[first, -1], [last, 1]] as const) {
    const r = halfWidth(anchorS, ws, sm.s);
    if (cap === "round") add(disc(sm.p, r), [{ c: sm.p, r }]);
    else if (cap === "square") {
      const [a, b] = across(sm);
      const d = { x: sm.d.x * r * out, y: sm.d.y * r * out };
      add(hull([a, b, { x: a.x + d.x, y: a.y + d.y }, { x: b.x + d.x, y: b.y + d.y }]), []);
    }
  }
  return { pieces, cores };
}

/** How far a broad pen `w` long reaches along a path going along `d`, either way. */
function alongHalf(w: number, pen: WidthPen, d: Pt): number {
  return Math.max(...nibAt({ x: 0, y: 0 }, w, pen, 0).map((p) => Math.abs(d.x * p.x + d.y * p.y)));
}

/** Half the width a broad pen `w` long covers across a path going along `d`. */
function acrossHalf(w: number, pen: WidthPen, d: Pt): number {
  const pts = nibAt({ x: 0, y: 0 }, w, pen, 0);
  return Math.max(...pts.map((p) => Math.abs(-d.y * p.x + d.x * p.y)));
}

/**
 * The end shapes a broad pen turns into near an end, by cap, around the end's place `c`, `r` the half width the pen
 * covers there and `d` the path's direction: their support point (the farthest point) in direction `u`. Round: a
 * circle; square: a square, sides along the path; butt: a line straight across.
 */
function endSupport(cap: Cap, c: Pt, r: number, dir: Pt, u: Pt, grow: number, phase: number): Pt {
  if (cap === "round") return { x: c.x + u.x * r * grow, y: c.y + u.y * r * grow };
  // Turned and swollen by a hair (as `nibAt`), so the pieces' straight sides never lie exactly along each other.
  const a = phase * 2e-3;
  const d = { x: dir.x * Math.cos(a) - dir.y * Math.sin(a), y: dir.x * Math.sin(a) + dir.y * Math.cos(a) };
  r *= 1 + phase * 2e-3;
  const n = { x: -d.y, y: d.x };
  const along = cap === "square" ? r : 0.01;
  const sd = u.x * d.x + u.y * d.y >= 0 ? along : -along;
  const sn = u.x * n.x + u.y * n.y >= 0 ? r : -r;
  return { x: c.x + d.x * sd + n.x * sn, y: c.y + d.y * sd + n.y * sn };
}

/**
 * The pen `poly` (convex, around `c`) turned part way, by `t` (0–1), into the end shape: the support points of both,
 * mixed, in a fan of directions. Every step between stays convex, so a pen that changes this way along a path still
 * sweeps a smooth shape.
 */
function towardEnd(poly: Pt[], c: Pt, cap: Cap, r: number, d: Pt, t: number, phase: number): Pt[] {
  const n = Math.min(64, Math.max(24, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.25 / Math.max(r, 0.25))))));
  const grow = 1 / Math.cos(Math.PI / n);
  return Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * (k + phase)) / n;
    const u = { x: Math.cos(a), y: Math.sin(a) };
    let best = poly[0];
    let bestD = -Infinity;
    for (const q of poly) {
      const dd = (q.x - c.x) * u.x + (q.y - c.y) * u.y;
      if (dd > bestD) [best, bestD] = [q, dd];
    }
    const e = endSupport(cap, c, r, d, u, grow, phase);
    return { x: best.x + (e.x - best.x) * t, y: best.y + (e.y - best.y) * t };
  });
}

/**
 * What a broad pen sweeps: between neighbouring samples the hull of the pen at both (the pen is convex), and the
 * pen itself at corners. Near each end the pen turns, smoothly, into the cap's shape, as wide as the pen covers
 * across the path there: a circle (round), a square (square) or a line straight across (butt). So the cap is part
 * of one sweep and meets the stroke without a seam, and no corner of the broad pen sticks out past the end.
 */
function broadPieces(segs: Sample[][], anchorS: number[], ws: number[], pen: WidthPen, cap: Cap): { pieces: Pt[][]; cores: Core[][] } {
  const pieces: Pt[][] = [];
  const cores: Core[][] = [];
  const thick = (w: number) => (w * Math.max(0.01, Math.min(1, pen.ratio))) / 2;
  const first = segs[0][0];
  const lastSeg = segs[segs.length - 1];
  const last = lastSeg[lastSeg.length - 1];
  const total = last.s;
  const w0 = 2 * halfWidth(anchorS, ws, first.s);
  const w1 = 2 * halfWidth(anchorS, ws, total);
  const r0 = acrossHalf(w0, pen, first.d);
  const r1 = acrossHalf(w1, pen, last.d);
  // How far from an end the pen is still turning into the cap: long enough that the pen further on can't reach back
  // past the end.
  const span0 = Math.max(1.5 * r0, 1.2 * alongHalf(w0, pen, first.d));
  const span1 = Math.max(1.5 * r1, 1.2 * alongHalf(w1, pen, last.d));
  const ease = (u: number) => (u >= 1 ? 0 : 1 - u * u * (3 - 2 * u));
  const inner = cap === "butt" ? 0 : 1; // the end shape's inside, as a share of r: what a core may hold
  const penAt = (sm: Sample, w: number, phase: number): { poly: Pt[]; core: Core } => {
    const poly = nibAt(sm.p, w, pen, phase);
    const [t0, t1] = [ease(sm.s / span0), ease((total - sm.s) / span1)];
    const [t, r, d] = t0 >= t1 ? [t0, r0, first.d] : [t1, r1, last.d];
    const core = { c: sm.p, r: Math.max(0, thick(w) + (r * inner - thick(w)) * t - 0.05) };
    return { poly: t > 0 ? towardEnd(poly, sm.p, cap, r, d, t, phase) : poly, core };
  };
  const add = (poly: Pt[], cs: Core[]) => {
    if (poly.length < 3) return;
    pieces.push(poly);
    cores.push(cs);
  };
  segs.forEach((seg, k) => {
    for (let i = 1; i < seg.length; i++) {
      const [a, b] = [seg[i - 1], seg[i]];
      const wa = 2 * halfWidth(anchorS, ws, a.s);
      const wb = 2 * halfWidth(anchorS, ws, b.s);
      const phase = (pieces.length * 0.618034) % 1;
      const [pa, pb] = [penAt(a, wa, phase), penAt(b, wb, phase)];
      add(hull([...pa.poly, ...pb.poly]), [pa.core, pb.core]);
    }
    const next = segs[k + 1];
    const end = seg[seg.length - 1];
    if (next && end.d.x * next[0].d.x + end.d.y * next[0].d.y < 0.9999) {
      const w = 2 * halfWidth(anchorS, ws, end.s);
      const pe = penAt(end, w, (pieces.length * 0.618034) % 1);
      add(hull(pe.poly), [pe.core]);
    }
  });
  return { pieces, cores };
}

const EPS = 1e-7;

/** Strictly inside a counterclockwise convex polygon. */
function insideConvex(poly: Pt[], p: Pt): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) <= EPS) return false;
  }
  return true;
}

type Box = [number, number, number, number];
const boxOf = (pts: Pt[]): Box => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of pts) [x0, y0, x1, y1] = [Math.min(x0, p.x), Math.min(y0, p.y), Math.max(x1, p.x), Math.max(y1, p.y)];
  return [x0, y0, x1, y1];
};

/**
 * The outline of the union of convex counterclockwise pieces: their edges, cut where they cross, keeping the bits
 * with nothing on their outer side, joined up into loops. Outer loops come out counterclockwise, holes clockwise.
 */
export function unionOutline(pieces: Pt[][], cores?: Core[][]): Pt[][] {
  // Which pieces might hold a point: a grid of their boxes.
  const boxes = pieces.map(boxOf);
  const all = boxOf(boxes.flatMap(([x0, y0, x1, y1]) => [{ x: x0, y: y0 }, { x: x1, y: y1 }]));
  const cell = Math.max(1, Math.sqrt(((all[2] - all[0]) * (all[3] - all[1])) / Math.max(1, pieces.length)));
  const grid = new Map<string, number[]>();
  boxes.forEach(([x0, y0, x1, y1], pi) => {
    for (let gx = Math.floor((x0 - all[0]) / cell); gx <= Math.floor((x1 - all[0]) / cell); gx++)
      for (let gy = Math.floor((y0 - all[1]) / cell); gy <= Math.floor((y1 - all[1]) / cell); gy++) {
        const k = `${gx},${gy}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k)!.push(pi);
      }
  });
  const covered = (p: Pt, own: number) =>
    (grid.get(`${Math.floor((p.x - all[0]) / cell)},${Math.floor((p.y - all[1]) / cell)}`) ?? []).some(
      (pi) => pi !== own && p.x > boxes[pi][0] && p.x < boxes[pi][2] && p.y > boxes[pi][1] && p.y < boxes[pi][3] && insideConvex(pieces[pi], p),
    );
  // An edge with both ends inside one pen circle (of another piece) lies inside that piece and can't be outline:
  // a cheap first cut before the crossings.
  const circles: { c: Pt; r: number; piece: number }[] = [];
  (cores ?? []).forEach((cs, pi) => cs.forEach((k) => circles.push({ ...k, piece: pi })));
  const cGrid = new Map<number, number[]>();
  const cc = Math.max(1, ...circles.map((k) => k.r));
  const cKey = (gx: number, gy: number) => gx * 131071 + gy;
  circles.forEach((k, ci) => {
    for (let gx = Math.floor((k.c.x - k.r) / cc); gx <= Math.floor((k.c.x + k.r) / cc); gx++)
      for (let gy = Math.floor((k.c.y - k.r) / cc); gy <= Math.floor((k.c.y + k.r) / cc); gy++) {
        const key = cKey(gx, gy);
        const l = cGrid.get(key);
        if (l) l.push(ci);
        else cGrid.set(key, [ci]);
      }
  });
  const buried = (a: Pt, b: Pt, own: number) =>
    (cGrid.get(cKey(Math.floor(a.x / cc), Math.floor(a.y / cc))) ?? []).some((ci) => {
      const k = circles[ci];
      const r2 = (k.r - 0.01) ** 2;
      return k.piece !== own && (a.x - k.c.x) ** 2 + (a.y - k.c.y) ** 2 < r2 && (b.x - k.c.x) ** 2 + (b.y - k.c.y) ** 2 < r2;
    });
  type Edge = { a: Pt; b: Pt; piece: number; box: Box; cuts: { t: number; p: Pt }[] };
  const edges: Edge[] = [];
  pieces.forEach((poly, pi) =>
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length];
      if (circles.length && buried(a, b, pi)) return;
      edges.push({ a, b, piece: pi, box: boxOf([a, b]), cuts: [] });
    }),
  );
  // Crossings, found with a sweep along x.
  const order = edges.map((_, i) => i).sort((i, j) => edges[i].box[0] - edges[j].box[0]);
  for (let oi = 0; oi < order.length; oi++) {
    const e = edges[order[oi]];
    for (let oj = oi + 1; oj < order.length; oj++) {
      const f = edges[order[oj]];
      if (f.box[0] > e.box[2]) break;
      if (f.piece === e.piece || f.box[1] > e.box[3] || f.box[3] < e.box[1]) continue;
      const r = { x: e.b.x - e.a.x, y: e.b.y - e.a.y };
      const q = { x: f.b.x - f.a.x, y: f.b.y - f.a.y };
      const den = r.x * q.y - r.y * q.x;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((f.a.x - e.a.x) * q.y - (f.a.y - e.a.y) * q.x) / den;
      const u = ((f.a.x - e.a.x) * r.y - (f.a.y - e.a.y) * r.x) / den;
      if (t <= 1e-9 || t >= 1 - 1e-9 || u <= 1e-9 || u >= 1 - 1e-9) continue;
      const p = { x: e.a.x + r.x * t, y: e.a.y + r.y * t };
      e.cuts.push({ t, p });
      f.cuts.push({ t: u, p });
    }
  }
  // The bits of edge on the outline: just outside them (to the right, going round counterclockwise) is empty.
  const kept: { a: Pt; b: Pt }[] = [];
  for (const e of edges) {
    const pts = [e.a, ...e.cuts.sort((x, y) => x.t - y.t).map((c) => c.p), e.b];
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-9) continue;
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const off = Math.min(1e-3, len / 4);
      const right = { x: m.x + ((b.y - a.y) / len) * off, y: m.y - ((b.x - a.x) / len) * off };
      const left = { x: m.x - ((b.y - a.y) / len) * off, y: m.y + ((b.x - a.x) / len) * off };
      if (!covered(right, e.piece) && !covered(right, -1) && (insideConvex(pieces[e.piece], left) || covered(left, e.piece))) kept.push({ a, b });
    }
  }
  // Join the bits end to start. Neighbouring pieces can share an edge running the same way (two pens side by
  // side share the stretch of circle between them): it is one bit of outline, kept once.
  const keyOf = (p: Pt) => `${Math.round(p.x * 1e5)},${Math.round(p.y * 1e5)}`;
  const seen = new Set<string>();
  const unique = kept.filter((e) => {
    const k = `${keyOf(e.a)}>${keyOf(e.b)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  kept.length = 0;
  kept.push(...unique);
  const from = new Map<string, number[]>();
  kept.forEach((e, i) => {
    const k = keyOf(e.a);
    if (!from.has(k)) from.set(k, []);
    from.get(k)!.push(i);
  });
  // Where three edges cross at nearly one point, the crossings come out a hair apart: an end with no exact
  // successor takes the nearest start within SNAP. Where several pens' edges touch almost tangentially (the tips of
  // long thin pens, nested), a crossing can drop a sliver of outline a few tenths long: half a unit bridges it.
  const SNAP = 0.5;
  const cellOf = (p: Pt) => [Math.floor(p.x / SNAP), Math.floor(p.y / SNAP)];
  const near = new Map<string, number[]>();
  kept.forEach((e, i) => {
    const [cx, cy] = cellOf(e.a);
    const k = `${cx},${cy}`;
    if (!near.has(k)) near.set(k, []);
    near.get(k)!.push(i);
  });
  const used = new Set<number>();
  const successor = (p: Pt, start: number): number | undefined => {
    const exact = (from.get(keyOf(p)) ?? []).find((j) => !used.has(j) || j === start);
    if (exact !== undefined) return exact;
    const [cx, cy] = cellOf(p);
    let best: number | undefined;
    let bestD = SNAP;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const j of near.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (used.has(j) && j !== start) continue;
          const d = Math.hypot(kept[j].a.x - p.x, kept[j].a.y - p.y);
          if (d < bestD) [best, bestD] = [j, d];
        }
    return best;
  };
  const loops: Pt[][] = [];
  for (let start = 0; start < kept.length; start++) {
    if (used.has(start)) continue;
    const loop: Pt[] = [];
    let i = start;
    while (!used.has(i)) {
      used.add(i);
      loop.push(kept[i].a);
      const next = successor(kept[i].b, start);
      if (next === undefined || next === start) break;
      i = next;
    }
    if (loop.length >= 3) loops.push(simplifyRing(loop));
  }
  // Slivers a few rounding errors wide are no part of the shape.
  const area = (l: Pt[]) => l.reduce((a, p, i) => a + p.x * l[(i + 1) % l.length].y - l[(i + 1) % l.length].x * p.y, 0) / 2;
  return loops.filter((l) => l.length >= 3 && Math.abs(area(l)) > 0.5);
}

/** Drop points that sit on a straight line between their neighbours. */
function simplifyRing(loop: Pt[]): Pt[] {
  const out: Pt[] = [];
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const a = loop[(i - 1 + n) % n];
    const p = loop[i];
    const b = loop[(i + 1) % n];
    const cross = (p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x);
    if (Math.abs(cross) > 1e-6 * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))) out.push(p);
  }
  return out;
}

/**
 * The stroke's outline as polygons (font units): the edge of everything the pen sweeps, so a curve tighter than
 * the pen gives a clean shape instead of folds. Outer loops run clockwise (y up) and holes counterclockwise, as in
 * the rest of the font; null for a path that can't be stroked.
 */
export function widthPolygons(c: Contour, base: number, cap: Cap, pen?: WidthPen): Pt[][] | null {
  const swept = sweepPieces(c, base, cap, pen);
  if (!swept) return null;
  let loops = unionOutline(swept.pieces, swept.cores);
  // A broad pen can leave pockets between strokes far narrower than the pen is thick: no counter, so filled.
  if (pen && pen.nib !== "round") {
    const t = base * Math.max(0.01, Math.min(1, pen.ratio));
    const area = (l: Pt[]) => l.reduce((a, p, i) => a + p.x * l[(i + 1) % l.length].y - l[(i + 1) % l.length].x * p.y, 0) / 2;
    loops = loops.filter((l) => area(l) > 0 || -area(l) >= t * t);
  }
  return loops.map((l) => l.reverse());
}

/** The polygons as contours of straight lines, for the live preview. */
export function widthPreview(c: Contour, base: number, cap: Cap, pen?: WidthPen): Contour[] {
  return (widthPolygons(c, base, cap, pen) ?? []).map((poly) => ({ closed: true, points: poly.map((p) => ({ x: p.x, y: p.y, type: "line" as const })) }));
}

/** The stroke as smooth closed outlines (curves fitted to the polygons). */
export function widthOutlines(c: Contour, base: number, cap: Cap, pen?: WidthPen): Contour[] {
  return (widthPolygons(c, base, cap, pen) ?? []).flatMap((poly) => {
    if (poly.length < 3) return [];
    // The fit works on a dense stroke: fill long straight edges in so they read as such and the ring closes.
    const dense: Pt[] = [];
    [...poly, poly[0]].forEach((p, i, all) => {
      if (i) {
        const q = all[i - 1];
        const steps = Math.floor(Math.hypot(p.x - q.x, p.y - q.y) / 4);
        for (let k = 1; k < steps; k++) dense.push({ x: q.x + ((p.x - q.x) * k) / steps, y: q.y + ((p.y - q.y) * k) / steps });
      }
      dense.push(p);
    });
    const fit = fitPencil(dense, 1.5, 1);
    return fit ? [fit] : [];
  });
}

/** What the Width tool shows at each anchor: where, across which direction, how wide, and whether it was set. */
export function widthMarks(c: Contour, base: number): { at: Pt; n: Pt; w: number; own: boolean; index: number }[] {
  const { segs, anchors } = sampleSegments(c);
  if (!segs.length) return [];
  const ws = anchorWidths(c, base);
  const indices = c.points.flatMap((p, i) => (isOn(p) ? [i] : []));
  return anchors.map((a, k) => {
    const dIn = k > 0 ? segs[k - 1][segs[k - 1].length - 1].d : null;
    const dOut = k < segs.length ? segs[k][0].d : null;
    const d = norm(dIn && dOut ? { x: dIn.x + dOut.x, y: dIn.y + dOut.y } : (dIn ?? dOut)!);
    return { at: { x: a.x, y: a.y }, n: { x: -d.y, y: d.x }, w: ws[k], own: (a.w ?? 0) > 0, index: indices[k] };
  });
}
