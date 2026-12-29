// Pure outline operations for the glyph editor. Coordinates are font units (y up).
// Contours use the engine's JSON format: on-curve points carry `type`, off-curve points don't.

import type { Contour, OutlinePoint } from "../engine";

export type PointKey = string; // `${contour}:${point}`
export const key = (ci: number, pi: number): PointKey => `${ci}:${pi}`;
export const parseKey = (k: PointKey): [number, number] => k.split(":").map(Number) as [number, number];

export const isOn = (p: OutlinePoint) => p.type !== undefined;

export function clone(contours: Contour[]): Contour[] {
  return contours.map((c) => ({ closed: c.closed, points: c.points.map((p) => ({ ...p })) }));
}

/** Index of a neighbour, wrapping on closed contours; -1 past the ends of open ones. */
function at(c: Contour, i: number): number {
  const n = c.points.length;
  if (c.closed) return ((i % n) + n) % n;
  return i >= 0 && i < n ? i : -1;
}

/** Off-curve handles attached to the on-curve point at `pi`. */
export function handlesOf(c: Contour, pi: number): number[] {
  const out: number[] = [];
  for (const d of [-1, 1]) {
    const j = at(c, pi + d);
    if (j >= 0 && j !== pi && !isOn(c.points[j])) out.push(j);
  }
  return out;
}

/** For an off-curve point: its on-curve anchor and the handle on the other side of that anchor. */
export function anchorOf(c: Contour, hi: number): { anchor: number; opposite: number } | null {
  for (const d of [-1, 1]) {
    const a = at(c, hi + d);
    if (a >= 0 && isOn(c.points[a])) {
      const o = at(c, a + d);
      return { anchor: a, opposite: o >= 0 && o !== hi && !isOn(c.points[o]) ? o : -1 };
    }
  }
  return null;
}

const round = (v: number) => Math.round(v);

/** Move the selection; on-curve points carry their handles along. */
export function moveSelection(contours: Contour[], sel: Set<PointKey>, dx: number, dy: number): Contour[] {
  const next = clone(contours);
  const moving = new Set<PointKey>(sel);
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const c = next[ci];
    if (c && c.points[pi] && isOn(c.points[pi])) handlesOf(c, pi).forEach((h) => moving.add(key(ci, h)));
  }
  for (const k of moving) {
    const [ci, pi] = parseKey(k);
    const p = next[ci]?.points[pi];
    if (p) {
      p.x = round(p.x + dx);
      p.y = round(p.y + dy);
    }
  }
  return next;
}

/** Drag one handle to (x, y). A smooth anchor keeps the opposite handle collinear unless `breakSmooth`. */
export function dragHandle(contours: Contour[], ci: number, hi: number, x: number, y: number, breakSmooth: boolean): Contour[] {
  const next = clone(contours);
  const c = next[ci];
  const h = c.points[hi];
  h.x = round(x);
  h.y = round(y);
  const rel = anchorOf(c, hi);
  if (!rel) return next;
  const a = c.points[rel.anchor];
  if (breakSmooth) {
    a.smooth = false;
    return next;
  }
  if (a.smooth && rel.opposite >= 0) {
    const o = c.points[rel.opposite];
    const len = Math.hypot(o.x - a.x, o.y - a.y);
    const dx = a.x - h.x;
    const dy = a.y - h.y;
    const d = Math.hypot(dx, dy);
    if (d > 0) {
      o.x = round(a.x + (dx / d) * len);
      o.y = round(a.y + (dy / d) * len);
    }
  }
  return next;
}

/** Make an on-curve point smooth by aligning its two handles (keeping their lengths). */
export function makeSmooth(contours: Contour[], ci: number, pi: number): Contour[] {
  const next = clone(contours);
  const c = next[ci];
  const p = c.points[pi];
  const hs = handlesOf(c, pi);
  if (hs.length === 2) {
    const [hin, hout] = [c.points[hs[0]], c.points[hs[1]]];
    let dx = hout.x - hin.x;
    let dy = hout.y - hin.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d;
    dy /= d;
    const lin = Math.hypot(hin.x - p.x, hin.y - p.y);
    const lout = Math.hypot(hout.x - p.x, hout.y - p.y);
    hin.x = round(p.x - dx * lin);
    hin.y = round(p.y - dy * lin);
    hout.x = round(p.x + dx * lout);
    hout.y = round(p.y + dy * lout);
  }
  p.smooth = hs.length > 0;
  return next;
}

/** Fix segment types after points were removed: cubic segments need 0 or 2 handles. */
export function normalize(c: Contour): Contour | null {
  const quadratic = c.points.some((p) => p.type === "qcurve");
  let pts = c.points.map((p) => ({ ...p }));
  if (!c.closed) {
    // Open contours start and end on-curve.
    while (pts.length && !isOn(pts[0])) pts.shift();
    while (pts.length && !isOn(pts[pts.length - 1])) pts.pop();
  }
  const onCount = pts.filter(isOn).length;
  if (onCount < (quadratic ? 1 : 2) && !(quadratic && pts.length >= 2)) return null;

  const n = pts.length;
  const drop = new Set<number>();
  const onIdx = pts.map((p, i) => (isOn(p) ? i : -1)).filter((i) => i >= 0);
  onIdx.forEach((j, k) => {
    const p = pts[j];
    if (!c.closed && k === 0) {
      p.type = "move";
      p.smooth = false;
      return;
    }
    const prev = k > 0 ? onIdx[k - 1] : onIdx[onIdx.length - 1] - n;
    const run: number[] = [];
    for (let i = prev + 1; i < j; i++) run.push(((i % n) + n) % n);
    if (quadratic) {
      p.type = run.length ? "qcurve" : "line";
    } else if (run.length === 2) {
      p.type = "curve";
    } else {
      run.forEach((i) => drop.add(i));
      p.type = "line";
    }
  });
  pts = pts.filter((_, i) => !drop.has(i));
  if (!c.closed && pts.length) pts[pts.length - 1].smooth = false;
  return { closed: c.closed, points: pts };
}

/** Delete selected points; an on-curve point takes its handles with it. */
export function deleteSelection(contours: Contour[], sel: Set<PointKey>): Contour[] {
  const remove = new Map<number, Set<number>>();
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const c = contours[ci];
    if (!c?.points[pi]) continue;
    const set = remove.get(ci) ?? new Set<number>();
    set.add(pi);
    if (isOn(c.points[pi])) handlesOf(c, pi).forEach((h) => set.add(h));
    remove.set(ci, set);
  }
  const out: Contour[] = [];
  contours.forEach((c, ci) => {
    const set = remove.get(ci);
    if (!set) return out.push(c);
    const fixed = normalize({ closed: c.closed, points: c.points.filter((_, i) => !set.has(i)) });
    if (fixed) out.push(fixed);
  });
  return out;
}

export function bounds(contours: Contour[]): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of contours) for (const p of c.points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return x0 === Infinity ? null : [x0, y0, x1, y1];
}

/** Trace one contour onto a canvas path; `tx` maps font units to canvas pixels. */
export function traceContour(ctx: CanvasRenderingContext2D, c: Contour, tx: (x: number, y: number) => [number, number]) {
  let pts = c.points;
  if (!pts.length) return;
  let start = pts.findIndex(isOn);
  if (start < 0) {
    // All off-curve quadratic contour: start on the implied midpoint.
    const [a, b] = [pts[0], pts[1 % pts.length]];
    pts = [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, type: "qcurve" }, ...pts.slice(1), a];
    start = 0;
  }
  const seq = c.closed ? [...pts.slice(start), ...pts.slice(0, start), pts[start]] : pts;
  ctx.moveTo(...tx(seq[0].x, seq[0].y));
  let pending: OutlinePoint[] = [];
  for (const p of seq.slice(1)) {
    if (!isOn(p)) {
      pending.push(p);
      continue;
    }
    if (!pending.length) ctx.lineTo(...tx(p.x, p.y));
    else if (p.type === "curve" && pending.length === 2) {
      ctx.bezierCurveTo(...tx(pending[0].x, pending[0].y), ...tx(pending[1].x, pending[1].y), ...tx(p.x, p.y));
    } else {
      pending.forEach((q, i) => {
        const nx = i + 1 < pending.length ? (q.x + pending[i + 1].x) / 2 : p.x;
        const ny = i + 1 < pending.length ? (q.y + pending[i + 1].y) / 2 : p.y;
        ctx.quadraticCurveTo(...tx(q.x, q.y), ...tx(nx, ny));
      });
    }
    pending = [];
  }
  if (c.closed) ctx.closePath();
}

// -- pen tool ------------------------------------------------------------------

export interface PenState {
  contour: number; // index of the open contour being drawn, -1 when none
  out: { x: number; y: number } | null; // outgoing handle of the last point, set by dragging
}

/** Add a point at (x, y), curving into it when the previous point has an outgoing handle. */
export function penAdd(contours: Contour[], pen: PenState, x: number, y: number): { contours: Contour[]; pen: PenState } {
  const next = clone(contours);
  x = round(x);
  y = round(y);
  if (pen.contour < 0 || !next[pen.contour] || next[pen.contour].closed) {
    next.push({ closed: false, points: [{ x, y, type: "move", smooth: false }] });
    return { contours: next, pen: { contour: next.length - 1, out: null } };
  }
  const c = next[pen.contour];
  const last = c.points[c.points.length - 1];
  if (pen.out) {
    c.points.push({ x: round(pen.out.x), y: round(pen.out.y) }, { x: round(last.x + (x - last.x) * (2 / 3)), y: round(last.y + (y - last.y) * (2 / 3)) });
    c.points.push({ x, y, type: "curve", smooth: false });
  } else {
    c.points.push({ x, y, type: "line", smooth: false });
  }
  return { contours: next, pen: { contour: pen.contour, out: null } };
}

/** While dragging after placing a point: shape the curve into it and its outgoing handle. */
export function penDrag(contours: Contour[], pen: PenState, hx: number, hy: number): { contours: Contour[]; pen: PenState } {
  const next = clone(contours);
  const c = next[pen.contour];
  if (!c) return { contours, pen };
  const li = c.points.length - 1;
  const p = c.points[li];
  hx = round(hx);
  hy = round(hy);
  const inX = round(2 * p.x - hx);
  const inY = round(2 * p.y - hy);
  if (li > 0) {
    if (p.type === "line") {
      // Turn the straight segment into a curve: handle from the previous point, mirrored handle here.
      const prev = c.points[li - 1];
      c.points.splice(li, 0, { x: round(prev.x + (p.x - prev.x) / 3), y: round(prev.y + (p.y - prev.y) / 3) }, { x: inX, y: inY });
      p.type = "curve";
    } else if (p.type === "curve") {
      c.points[li - 1] = { x: inX, y: inY };
    }
    p.smooth = true;
  }
  return { contours: next, pen: { contour: pen.contour, out: { x: hx, y: hy } } };
}

/** Close the contour being drawn back onto its first point. */
export function penClose(contours: Contour[], pen: PenState): { contours: Contour[]; pen: PenState } {
  const next = clone(contours);
  const c = next[pen.contour];
  if (!c || c.points.length < 2) return { contours, pen };
  const first = c.points[0];
  const last = c.points[c.points.length - 1];
  if (pen.out) {
    c.points.push({ x: round(pen.out.x), y: round(pen.out.y) }, { x: round(first.x + (last.x - first.x) / 3), y: round(first.y + (last.y - first.y) / 3) });
    first.type = "curve";
  } else {
    first.type = "line";
  }
  first.smooth = false;
  c.closed = true;
  return { contours: next, pen: { contour: -1, out: null } };
}
