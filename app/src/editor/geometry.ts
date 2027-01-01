// Pure outline operations for the glyph editor. Coordinates are font units (y up).
// Contours use the engine's JSON format: on-curve points carry `type`, off-curve points don't.

import type { Contour, OutlinePoint } from "../engine";

export type PointKey = string; // `${contour}:${point}`
export const key = (ci: number, pi: number): PointKey => `${ci}:${pi}`;
export const parseKey = (k: PointKey): [number, number] => k.split(":").map(Number) as [number, number];

export const isOn = (p: OutlinePoint) => p.type !== undefined;

export function clone(contours: Contour[]): Contour[] {
  // Spread the contour so marks such as a stroke skeleton's survive every edit.
  return contours.map((c) => ({ ...c, points: c.points.map((p) => ({ ...p })) }));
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

/** Put one point at (x, y): an on-curve point takes its handles along; a handle keeps a smooth point smooth. */
export function setPointPosition(contours: Contour[], ci: number, pi: number, x: number, y: number): Contour[] {
  const p = contours[ci]?.points[pi];
  if (!p) return contours;
  if (isOn(p)) return moveSelection(contours, new Set([key(ci, pi)]), x - p.x, y - p.y);
  return dragHandle(contours, ci, pi, x, y, false);
}

/** Mark an on-curve point as a corner, so its handles move independently from now on. */
export function makeCorner(contours: Contour[], ci: number, pi: number): Contour[] {
  const next = clone(contours);
  next[ci].points[pi].smooth = false;
  return next;
}

/**
 * Convert the selected on-curve points. "corner" pulls their handles into the point, so it is sharp; a segment
 * left with no handle out of either end becomes a straight line. "smooth" gives each point handles in line with
 * the chord between its neighbours, a third of the way to each (an existing handle keeps its length); straight
 * segments next to it become curves. Quadratic contours are left alone.
 */
export function convertPoints(contours: Contour[], sel: Set<PointKey>, to: "corner" | "smooth"): Contour[] {
  const picked = new Map<number, Set<number>>();
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const p = contours[ci]?.points[pi];
    if (!p || !isOn(p)) continue;
    if (!picked.has(ci)) picked.set(ci, new Set());
    picked.get(ci)!.add(pi);
  }
  if (!picked.size) return contours;
  const next = contours.slice();
  const same = (a: Pt, b: Pt) => a.x === b.x && a.y === b.y;
  for (const [ci, indices] of picked) {
    const c = contours[ci];
    if (c.points.some((p) => p.type === "qcurve")) continue;
    const nodes = toNodes(c);
    const n = nodes.length;
    const hasIn = (k: number) => c.closed || k > 0;
    const hasOut = (k: number) => c.closed || k < n - 1;
    const touched = new Set<number>(); // segments (by end node) next to a converted point
    nodes.forEach((nd, k) => {
      if (!indices.has(nd.index)) return;
      const on = nd.on;
      const prevK = (k - 1 + n) % n;
      const nextK = (k + 1) % n;
      if (hasIn(k)) touched.add(k);
      if (hasOut(k)) touched.add(nextK);
      if (to === "corner") {
        if (hasIn(k) && nd.handles.length === 2) nd.handles[1] = { x: on.x, y: on.y };
        if (hasOut(k) && nodes[nextK].handles.length === 2) nodes[nextK].handles[0] = { x: on.x, y: on.y };
        on.smooth = false;
        return;
      }
      const prev = hasIn(k) ? nodes[prevK].on : null;
      const after = hasOut(k) ? nodes[nextK].on : null;
      const dir = prev && after ? unitDir(prev, after) : after ? unitDir(on, after) : prev ? unitDir(prev, on) : null;
      if (!dir) return;
      if (prev) {
        const span = Math.hypot(on.x - prev.x, on.y - prev.y) / 3;
        if (nd.handles.length === 2) {
          const len = Math.hypot(nd.handles[1].x - on.x, nd.handles[1].y - on.y) || span;
          nd.handles[1] = { x: round(on.x - dir.x * len), y: round(on.y - dir.y * len) };
        } else {
          nd.handles = [lerpRound(prev, on, 1 / 3), { x: round(on.x - dir.x * span), y: round(on.y - dir.y * span) }];
          on.type = "curve";
        }
      }
      if (after) {
        const span = Math.hypot(after.x - on.x, after.y - on.y) / 3;
        const nx = nodes[nextK];
        if (nx.handles.length === 2) {
          const len = Math.hypot(nx.handles[0].x - on.x, nx.handles[0].y - on.y) || span;
          nx.handles[0] = { x: round(on.x + dir.x * len), y: round(on.y + dir.y * len) };
        } else {
          nx.handles = [{ x: round(on.x + dir.x * span), y: round(on.y + dir.y * span) }, lerpRound(after, on, 1 / 3)];
          nx.on.type = "curve";
        }
      }
      on.smooth = true;
    });
    if (to === "corner") {
      for (const k of touched) {
        const nd = nodes[k];
        const from = nodes[(k - 1 + n) % n].on;
        // Handles pulled in, or lying on the chord (as Smooth made them on a straight segment): a straight line.
        if (nd.handles.length === 2 && nd.handles.every((h) => same(h, from) || same(h, nd.on) || offChord(h, from, nd.on) <= 1)) {
          nd.handles = [];
          nd.on.type = "line";
        }
      }
    }
    next[ci] = { ...c, ...fromNodes(c.closed, nodes) };
  }
  return next;
}

/** How far h is from the segment a-b, in font units. */
function offChord(h: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(h.x - a.x, h.y - a.y);
  const t = Math.max(0, Math.min(1, ((h.x - a.x) * dx + (h.y - a.y) * dy) / len2));
  return Math.hypot(h.x - (a.x + t * dx), h.y - (a.y + t * dy));
}

const lerpRound = (a: Pt, b: Pt, t: number): Pt => ({ x: round(a.x + (b.x - a.x) * t), y: round(a.y + (b.y - a.y) * t) });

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
  return { ...c, points: pts };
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
    const fixed = normalize({ ...c, points: c.points.filter((_, i) => !set.has(i)) });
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

/** Anything a contour can be traced onto: a canvas context or a Path2D. */
export type PathSink = Pick<CanvasRenderingContext2D, "moveTo" | "lineTo" | "bezierCurveTo" | "quadraticCurveTo" | "closePath">;

/** Trace one contour onto a canvas path; `tx` maps font units to canvas pixels. */
export function traceContour(ctx: PathSink, c: Contour, tx: (x: number, y: number) => [number, number]) {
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

/**
 * While dragging after placing a point: shape the curve into it and its outgoing handle. With `independent`
 * (Alt, or dragging out of the last point) only the outgoing handle moves and the point becomes a corner.
 */
export function penDrag(
  contours: Contour[], pen: PenState, hx: number, hy: number, independent = false,
): { contours: Contour[]; pen: PenState } {
  const next = clone(contours);
  const c = next[pen.contour];
  if (!c) return { contours, pen };
  const li = c.points.length - 1;
  const p = c.points[li];
  hx = round(hx);
  hy = round(hy);
  if (independent) {
    p.smooth = false;
    return { contours: next, pen: { contour: pen.contour, out: { x: hx, y: hy } } };
  }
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

/** A click on the last point while drawing: drop its outgoing handle, so it is a corner and the next segment is straight. */
export function penCorner(contours: Contour[], pen: PenState): { contours: Contour[]; pen: PenState } {
  const c = contours[pen.contour];
  const last = c?.points[c.points.length - 1];
  if (!last) return { contours, pen };
  if (!last.smooth) return { contours, pen: { contour: pen.contour, out: null } };
  const next = clone(contours);
  next[pen.contour].points[c.points.length - 1].smooth = false;
  return { contours: next, pen: { contour: pen.contour, out: null } };
}

/**
 * Dragging while closing a contour on its first point: shape that point's handles, as when placing a point. The
 * closing segment gets the mirrored incoming handle and the first segment the outgoing one (h); with
 * `independent` (Alt) only the incoming handle moves and the point stays a corner. Works from the contour as it
 * was just closed, so call it with that each time the mouse moves.
 */
export function penCloseDrag(contours: Contour[], ci: number, hx: number, hy: number, independent = false): Contour[] {
  const next = clone(contours);
  const c = next[ci];
  if (!c?.closed || c.points.length < 2) return contours;
  const p0 = c.points[0];
  hx = round(hx);
  hy = round(hy);
  const mirror = { x: round(2 * p0.x - hx), y: round(2 * p0.y - hy) };
  if (p0.type === "line") {
    let li = c.points.length - 1;
    while (li > 0 && !isOn(c.points[li])) li--;
    const last = c.points[li];
    c.points.push({ x: round(last.x + (p0.x - last.x) / 3), y: round(last.y + (p0.y - last.y) / 3) }, mirror);
    p0.type = "curve";
  } else {
    c.points[c.points.length - 1] = mirror;
  }
  if (!independent) {
    const second = c.points[1];
    if (isOn(second)) {
      // The first segment was straight: it becomes a curve with the dragged handle leaving the first point.
      c.points.splice(1, 0, { x: hx, y: hy }, { x: round(second.x + (p0.x - second.x) / 3), y: round(second.y + (p0.y - second.y) / 3) });
      second.type = "curve";
    } else {
      c.points[1] = { x: hx, y: hy };
    }
  }
  p0.smooth = !independent;
  return next;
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

// -- whole contours (Selection tool) -------------------------------------------

/** Contour indices that have at least one selected point. */
export function selectedContours(sel: Set<PointKey>): Set<number> {
  return new Set([...sel].map((k) => parseKey(k)[0]));
}

/** Every point key of the given contours. */
/**
 * Make first: each closed contour with a picked on-curve point starts at that point (its first picked one), as
 * FontForge's Point → Make First. Null when nothing changes.
 */
export function makeFirst(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  let changed = false;
  const next = contours.map((c, ci) => {
    if (!c.closed) return c;
    const at = c.points.findIndex((p, pi) => isOn(p) && sel.has(key(ci, pi)));
    if (at <= 0) return c;
    changed = true;
    return { ...c, points: [...c.points.slice(at), ...c.points.slice(0, at)] };
  });
  return changed ? next : null;
}

export type AverageAxis = "both" | "horizontal" | "vertical";

/**
 * Average points: the picked anchors move to their mean position, carrying their handles. "horizontal" lines them up
 * on one y (a horizontal row), "vertical" on one x (a vertical column), "both" stacks them on one spot. With no anchor
 * picked, picked handles are averaged instead. Returns null when fewer than two points are picked.
 */
export function averagePoints(contours: Contour[], sel: Set<PointKey>, axis: AverageAxis): Contour[] | null {
  const picked = [...sel].filter((k) => {
    const [ci, pi] = parseKey(k);
    return !!contours[ci]?.points[pi];
  });
  const anchors = picked.filter((k) => {
    const [ci, pi] = parseKey(k);
    return isOn(contours[ci].points[pi]);
  });
  const use = anchors.length ? anchors : picked;
  if (use.length < 2) return null;
  const pts = use.map((k) => {
    const [ci, pi] = parseKey(k);
    return contours[ci].points[pi];
  });
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  let next = contours;
  for (const [i, k] of use.entries()) {
    const p = pts[i];
    const dx = axis === "horizontal" ? 0 : Math.round(mx) - p.x;
    const dy = axis === "vertical" ? 0 : Math.round(my) - p.y;
    if (dx || dy) next = moveSelection(next, new Set([k]), dx, dy);
  }
  return next;
}

export function contourKeys(contours: Contour[], indices: Iterable<number>): Set<PointKey> {
  const out = new Set<PointKey>();
  for (const ci of indices) contours[ci]?.points.forEach((_, pi) => out.add(key(ci, pi)));
  return out;
}

/** Append copies of the given contours; returns the new contours and the indices of the copies. */
export function duplicateContours(contours: Contour[], indices: Iterable<number>): { contours: Contour[]; copies: number[] } {
  const next = clone(contours);
  const copies: number[] = [];
  const added: Contour[] = [];
  for (const ci of [...indices].sort((a, b) => a - b)) {
    const c = contours[ci];
    if (!c) continue;
    added.push({ ...c, points: c.points.map((p) => ({ ...p })) });
  }
  // A copied group is a new group of its own, as in Illustrator.
  for (const c of regroupCopies(contours, added)) {
    next.push(c);
    copies.push(next.length - 1);
  }
  return { contours: next, copies };
}

// -- groups (Element > Group) ----------------------------------------------------

/** The contours in the same group as contour `ci` (just `ci` when it is in none). */
export function groupMembers(contours: Contour[], ci: number): number[] {
  const g = contours[ci]?.group;
  if (!g) return [ci];
  return contours.flatMap((c, i) => (c.group === g ? [i] : []));
}

/** `picked` with every group any of them is in, whole: what the Selection tool picks with a click. */
export function withGroups(contours: Contour[], picked: Iterable<number>): number[] {
  const out = new Set<number>();
  for (const ci of picked) groupMembers(contours, ci).forEach((i) => out.add(i));
  return [...out].sort((a, b) => a - b);
}

/** A group name not yet used in `contours`: Group1, Group2, … */
export function freshGroupName(contours: Contour[], taken: Iterable<string> = []): string {
  const used = new Set([...contours.map((c) => c.group).filter((g): g is string => !!g), ...taken]);
  let n = 1;
  while (used.has(`Group${n}`)) n++;
  return `Group${n}`;
}

/** Copies about to join `existing`: each group among them gets a new name, so a copy is a new group. */
export function regroupCopies(existing: Contour[], copies: Contour[]): Contour[] {
  const names = new Map<string, string>();
  const taken: string[] = [];
  return copies.map((c) => {
    if (!c.group) return c;
    let name = names.get(c.group);
    if (!name) {
      name = freshGroupName(existing, taken);
      names.set(c.group, name);
      taken.push(name);
    }
    return { ...c, group: name };
  });
}

/** The picked contours made one group (groups among them are merged into it); null with fewer than two contours. */
export function groupContours(contours: Contour[], picked: Iterable<number>): { contours: Contour[]; name: string } | null {
  const chosen = new Set(withGroups(contours, picked));
  if (chosen.size < 2) return null;
  const name = freshGroupName(contours);
  return { contours: contours.map((c, i) => (chosen.has(i) ? { ...c, group: name } : c)), name };
}

/** Every group any picked contour is in, taken apart; null when none of them is in a group. */
export function ungroupContours(contours: Contour[], picked: Iterable<number>): Contour[] | null {
  const groups = new Set([...picked].map((i) => contours[i]?.group).filter((g): g is string => !!g));
  if (!groups.size) return null;
  return contours.map((c) => {
    if (!c.group || !groups.has(c.group)) return c;
    const { group: _dropped, ...rest } = c;
    return rest;
  });
}

// -- constraints ---------------------------------------------------------------

/** Snap (x, y) so the line from (ox, oy) runs at a multiple of 45 degrees, keeping its projected length. */
export function constrain45(ox: number, oy: number, x: number, y: number): { x: number; y: number } {
  const dx = x - ox;
  const dy = y - oy;
  const step = Math.PI / 4;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  const len = dx * Math.cos(a) + dy * Math.sin(a);
  return { x: ox + Math.cos(a) * len, y: oy + Math.sin(a) * len };
}

// -- shapes (Rectangle and Ellipse tools) ---------------------------------------

/** Box from a drag: Shift makes it square, Alt grows it from the start point as the center. */
export function shapeBox(sx: number, sy: number, ex: number, ey: number, square: boolean, fromCenter: boolean): [number, number, number, number] {
  let w = ex - sx;
  let h = ey - sy;
  if (square) {
    const s = Math.max(Math.abs(w), Math.abs(h));
    w = Math.sign(w || 1) * s;
    h = Math.sign(h || 1) * s;
  }
  const [x0, y0, x1, y1] = fromCenter ? [sx - w, sy - h, sx + w, sy + h] : [sx, sy, sx + w, sy + h];
  return [round(Math.min(x0, x1)), round(Math.min(y0, y1)), round(Math.max(x0, x1)), round(Math.max(y0, y1))];
}

/** Closed clockwise rectangle, starting at the bottom-left corner. */
export function rectangleContour(x0: number, y0: number, x1: number, y1: number): Contour {
  const corner = (x: number, y: number): OutlinePoint => ({ x, y, type: "line", smooth: false });
  return { closed: true, points: [corner(x0, y0), corner(x0, y1), corner(x1, y1), corner(x1, y0)] };
}

const KAPPA = 0.5523; // handle length of a circular quarter arc, as a share of the radius

/** Closed clockwise ellipse with its four on-curve points on the extrema, starting at the left. */
export function ellipseContour(x0: number, y0: number, x1: number, y1: number): Contour {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = (x1 - x0) / 2;
  const ry = (y1 - y0) / 2;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  const on = (x: number, y: number): OutlinePoint => ({ x: round(x), y: round(y), type: "curve", smooth: true });
  const off = (x: number, y: number): OutlinePoint => ({ x: round(x), y: round(y) });
  // Clockwise with y up: left -> top -> right -> bottom. Each on-curve point follows the two handles leading into it;
  // the handles into the first point close the contour at the end of the list.
  return {
    closed: true,
    points: [
      on(cx - rx, cy),
      off(cx - rx, cy + ky), off(cx - kx, cy + ry), on(cx, cy + ry),
      off(cx + kx, cy + ry), off(cx + rx, cy + ky), on(cx + rx, cy),
      off(cx + rx, cy - ky), off(cx + kx, cy - ry), on(cx, cy - ry),
      off(cx - kx, cy - ry), off(cx - rx, cy - ky),
    ],
  };
}

// -- nodes: a contour as on-curve points with the handles leading into each -------

export interface Node {
  on: OutlinePoint;
  handles: OutlinePoint[]; // off-curve points of the segment that ends at `on` (none for a line or an open start)
  index: number; // index of `on` in the original point list
}

export function toNodes(c: Contour): Node[] {
  const n = c.points.length;
  const first = c.points.findIndex(isOn);
  if (first < 0) return [];
  const nodes: Node[] = [];
  let pending: OutlinePoint[] = [];
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    if (!c.closed && i < first) break;
    const p = c.points[i];
    if (!isOn(p)) pending.push({ ...p });
    else {
      nodes.push({ on: { ...p }, handles: pending, index: i });
      pending = [];
    }
  }
  if (c.closed && nodes.length) nodes[0].handles = pending; // handles at the end of the list lead back to the start
  return nodes;
}

export function fromNodes(closed: boolean, nodes: Node[]): Contour {
  const points: OutlinePoint[] = [];
  nodes.forEach((nd, k) => {
    if (k > 0) points.push(...nd.handles);
    points.push(nd.on);
  });
  if (closed && nodes.length) points.push(...nodes[0].handles);
  return { closed, points };
}

type Pt = { x: number; y: number };
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function cubicAt(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

/** Point on the segment ending at node k (k > 0, or any k on a closed contour). Lines and cubics only. */
export function segmentAt(nodes: Node[], k: number, t: number): Pt {
  const a = nodes[(k - 1 + nodes.length) % nodes.length].on;
  const b = nodes[k];
  return b.handles.length === 2 ? cubicAt(a, b.handles[0], b.handles[1], b.on, t) : lerp(a, b.on, t);
}

const segmentKeys = (c: Contour, nodes: Node[]) => nodes.map((_, k) => k).filter((k) => c.closed || k > 0);

/** Closest point of a contour's line and cubic segments to (x, y), in font units. */
export function nearestOnContour(c: Contour, x: number, y: number): { node: number; t: number; dist: number } | null {
  if (c.points.some((p) => p.type === "qcurve")) return null;
  const nodes = toNodes(c);
  let best: { node: number; t: number; dist: number } | null = null;
  for (const k of segmentKeys(c, nodes)) {
    let bt = 0;
    let bd = Infinity;
    for (let i = 0; i <= 48; i++) {
      const q = segmentAt(nodes, k, i / 48);
      const d = Math.hypot(q.x - x, q.y - y);
      if (d < bd) [bd, bt] = [d, i / 48];
    }
    // Refine around the best sample.
    for (let step = 1 / 96; step > 1e-4; step /= 2) {
      for (const t of [bt - step, bt + step]) {
        if (t < 0 || t > 1) continue;
        const q = segmentAt(nodes, k, t);
        const d = Math.hypot(q.x - x, q.y - y);
        if (d < bd) [bd, bt] = [d, t];
      }
    }
    if (!best || bd < best.dist) best = { node: k, t: bt, dist: bd };
  }
  return best;
}

/**
 * Bend the segment ending at `node` so its point at parameter t moves by (dx, dy), the way the Anchor Point
 * tool reshapes a segment: a line becomes a curve, and the two handles share the move by where it was grabbed
 * (near one end, mostly that end's handle). The end points stay put.
 */
export function bendSegment(contours: Contour[], ci: number, node: number, t: number, dx: number, dy: number): Contour[] {
  const next = clone(contours);
  const c = next[ci];
  const nodes = toNodes(c);
  const a = nodes[(node - 1 + nodes.length) % nodes.length].on;
  const b = nodes[node];
  if (b.handles.length !== 2) {
    if (b.handles.length) return contours; // a quadratic segment: leave it
    const h1 = lerp(a, b.on, 1 / 3), h2 = lerp(a, b.on, 2 / 3);
    b.handles = [{ x: h1.x, y: h1.y }, { x: h2.x, y: h2.y }];
    b.on.type = "curve";
  }
  const s = Math.min(0.95, Math.max(0.05, t));
  const u = 1 - s;
  // How much of the move the second handle takes: none near the start, all of it near the end.
  const w = s <= 1 / 6 ? 0 : s <= 0.5 ? (((6 * s - 1) / 2) ** 3) / 2 : s <= 5 / 6 ? (1 - ((6 * u - 1) / 2) ** 3) / 2 + 0.5 : 1;
  const k1 = (1 - w) / (3 * s * u * u), k2 = w / (3 * s * s * u);
  const [p1, p2] = b.handles;
  b.handles = [
    { ...p1, x: round(p1.x + dx * k1), y: round(p1.y + dy * k1) },
    { ...p2, x: round(p2.x + dx * k2), y: round(p2.y + dy * k2) },
  ];
  next[ci] = { ...c, ...fromNodes(c.closed, nodes) };
  return next;
}

/** Point indices of the segment ending at `node`: its two end points and the handles between them. */
export function segmentPoints(c: Contour, node: number): number[] {
  const nodes = toNodes(c);
  if (!nodes.length) return [];
  const from = nodes[(node - 1 + nodes.length) % nodes.length].index;
  const to = nodes[node].index;
  const n = c.points.length;
  const out = [from];
  for (let i = from; i !== to; ) {
    i = (i + 1) % n;
    out.push(i);
  }
  return out;
}

/** Add an on-curve point on the segment ending at `node`, at parameter t, without changing the shape. */
export function addAnchor(contours: Contour[], ci: number, node: number, t: number): { contours: Contour[]; point: number } {
  const next = clone(contours);
  const c = next[ci];
  const nodes = toNodes(c);
  const prev = nodes[(node - 1 + nodes.length) % nodes.length].on;
  const b = nodes[node];
  let inserted: Node;
  if (b.handles.length === 2) {
    // De Casteljau split.
    const [p1, p2] = b.handles;
    const a1 = lerp(prev, p1, t), m = lerp(p1, p2, t), b2 = lerp(p2, b.on, t);
    const a2 = lerp(a1, m, t), b1 = lerp(m, b2, t), mid = lerp(a2, b1, t);
    const r = (p: Pt): OutlinePoint => ({ x: round(p.x), y: round(p.y) });
    inserted = { on: { x: round(mid.x), y: round(mid.y), type: "curve", smooth: true }, handles: [r(a1), r(a2)], index: -1 };
    b.handles = [r(b1), r(b2)];
  } else {
    const mid = lerp(prev, b.on, t);
    inserted = { on: { x: round(mid.x), y: round(mid.y), type: "line", smooth: false }, handles: [], index: -1 };
  }
  nodes.splice(node, 0, inserted);
  next[ci] = { ...c, ...fromNodes(c.closed, nodes) };
  const point = next[ci].points.indexOf(nodes[node].on);
  return { contours: next, point };
}

/**
 * Handles for one cubic from p0 to p3 that follows `samples` (ordered from p0 to p3), keeping the tangent
 * directions d1 (out of p0) and d2 (out of p3): the two handle lengths by least squares, parameterised by arc length.
 */
export function fitHandles(samples: Pt[], p0: Pt, p3: Pt, d1: Pt, d2: Pt): OutlinePoint[] {
  const lens = [0];
  for (let i = 1; i < samples.length; i++) lens.push(lens[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y));
  const total = lens[lens.length - 1] || 1;
  const ts = lens.map((l) => l / total);
  const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  let a = chord / 3, b = chord / 3;
  // Least squares for the handle lengths, then move each sample's parameter to its nearest curve point and repeat.
  for (let iter = 0; iter < 8; iter++) {
    let s11 = 0, s12 = 0, s22 = 0, r1 = 0, r2 = 0;
    samples.forEach((q, i) => {
      const t = ts[i];
      const u = 1 - t;
      const A1 = 3 * u * u * t, A2 = 3 * u * t * t;
      const bx = (u * u * u + A1) * p0.x + (A2 + t * t * t) * p3.x;
      const by = (u * u * u + A1) * p0.y + (A2 + t * t * t) * p3.y;
      const ex = q.x - bx, ey = q.y - by;
      const v1x = A1 * d1.x, v1y = A1 * d1.y, v2x = A2 * d2.x, v2y = A2 * d2.y;
      s11 += v1x * v1x + v1y * v1y; s12 += v1x * v2x + v1y * v2y; s22 += v2x * v2x + v2y * v2y;
      r1 += v1x * ex + v1y * ey; r2 += v2x * ex + v2y * ey;
    });
    const det = s11 * s22 - s12 * s12;
    a = det ? (r1 * s22 - r2 * s12) / det : chord / 3;
    b = det ? (s11 * r2 - s12 * r1) / det : chord / 3;
    if (!(a > 0) || !(b > 0)) {
      a = b = chord / 3;
      break;
    }
    const p1 = { x: p0.x + d1.x * a, y: p0.y + d1.y * a };
    const p2 = { x: p3.x + d2.x * b, y: p3.y + d2.y * b };
    samples.forEach((q, i) => {
      if (i === 0 || i === samples.length - 1) return;
      const t = ts[i], u = 1 - t;
      const B = cubicAt(p0, p1, p2, p3, t);
      // First and second derivatives of the cubic.
      const D1 = {
        x: 3 * (u * u * (p1.x - p0.x) + 2 * u * t * (p2.x - p1.x) + t * t * (p3.x - p2.x)),
        y: 3 * (u * u * (p1.y - p0.y) + 2 * u * t * (p2.y - p1.y) + t * t * (p3.y - p2.y)),
      };
      const D2 = {
        x: 6 * (u * (p2.x - 2 * p1.x + p0.x) + t * (p3.x - 2 * p2.x + p1.x)),
        y: 6 * (u * (p2.y - 2 * p1.y + p0.y) + t * (p3.y - 2 * p2.y + p1.y)),
      };
      const dx = B.x - q.x, dy = B.y - q.y;
      const num = dx * D1.x + dy * D1.y;
      const den = D1.x * D1.x + D1.y * D1.y + dx * D2.x + dy * D2.y;
      if (Math.abs(den) > 1e-12) ts[i] = Math.max(0, Math.min(1, t - num / den));
    });
  }
  return [
    { x: round(p0.x + d1.x * a), y: round(p0.y + d1.y * a) },
    { x: round(p3.x + d2.x * b), y: round(p3.y + d2.y * b) },
  ];
}

/** Remove the on-curve point at `pi` and refit the neighbouring segments so the shape stays close. */
export function removeAnchorKeepShape(contours: Contour[], ci: number, pi: number): Contour[] {
  const c = contours[ci];
  const nodes = toNodes(c);
  const k = nodes.findIndex((nd) => nd.index === pi);
  const open = !c.closed;
  if (k < 0 || c.points.some((p) => p.type === "qcurve") || nodes.length <= (open ? 2 : 3) || (open && (k === 0 || k === nodes.length - 1))) {
    return deleteSelection(contours, new Set([key(ci, pi)]));
  }
  const n = nodes.length;
  const kp = (k - 1 + n) % n;
  const kn = (k + 1) % n;
  const p0 = nodes[kp].on;
  const p3 = nodes[kn].on;
  const mid = nodes[k];
  const nextNode = nodes[kn];
  const straight = mid.handles.length < 2 && nextNode.handles.length < 2;
  let handles: OutlinePoint[] = [];
  if (!straight) {
    // Sample the two segments being merged.
    const samples: Pt[] = [];
    for (const seg of [k, kn]) for (let i = 0; i <= 16; i++) if (!(seg === kn && i === 0)) samples.push(segmentAt(nodes, seg, i / 16));
    // Keep the outer tangents.
    const d1 = unitDir(p0, mid.handles.length === 2 ? mid.handles[0] : mid.on) ?? { x: 1, y: 0 };
    const d2 = unitDir(p3, nextNode.handles.length === 2 ? nextNode.handles[1] : mid.on) ?? { x: 1, y: 0 };
    handles = fitHandles(samples, p0, p3, d1, d2);
  }
  nextNode.handles = handles;
  nextNode.on = { ...nextNode.on, type: handles.length ? "curve" : "line" };
  nodes.splice(k, 1);
  const next = clone(contours);
  next[ci] = { ...c, ...fromNodes(c.closed, nodes) };
  return next;
}

/** Anchor Point tool, click: make a point a corner by pulling its handles back onto it. */
export function retractHandles(contours: Contour[], ci: number, pi: number): Contour[] {
  const c = contours[ci];
  const nodes = toNodes(c);
  const k = nodes.findIndex((nd) => nd.index === pi);
  if (k < 0 || c.points.some((p) => p.type === "qcurve")) return contours;
  const n = nodes.length;
  const me = nodes[k];
  const after = c.closed || k + 1 < n ? nodes[(k + 1) % n] : null;
  if (me.handles.length === 2) me.handles[1] = { x: me.on.x, y: me.on.y };
  if (after && after.handles.length === 2) after.handles[0] = { x: me.on.x, y: me.on.y };
  // A segment whose handles both sit on their anchors is a straight line.
  nodes.forEach((nd, j) => {
    if (nd.handles.length !== 2) return;
    const prev = nodes[(j - 1 + n) % n].on;
    const [h1, h2] = nd.handles;
    if (h1.x === prev.x && h1.y === prev.y && h2.x === nd.on.x && h2.y === nd.on.y) {
      nd.handles = [];
      nd.on = { ...nd.on, type: "line" };
    }
  });
  me.on = { ...me.on, smooth: false };
  const next = clone(contours);
  next[ci] = { ...c, ...fromNodes(c.closed, nodes) };
  return next;
}

/** Anchor Point tool, drag: pull symmetric smooth handles out of a point, toward (hx, hy). */
export function pullHandles(contours: Contour[], ci: number, pi: number, hx: number, hy: number): Contour[] {
  const c = contours[ci];
  const nodes = toNodes(c);
  const k = nodes.findIndex((nd) => nd.index === pi);
  if (k < 0 || c.points.some((p) => p.type === "qcurve")) return contours;
  const n = nodes.length;
  const me = nodes[k];
  const before = c.closed || k > 0 ? nodes[(k - 1 + n) % n] : null;
  const after = c.closed || k + 1 < n ? nodes[(k + 1) % n] : null;
  const out = { x: round(hx), y: round(hy) };
  const inn = { x: round(2 * me.on.x - hx), y: round(2 * me.on.y - hy) };
  if (before) {
    if (me.handles.length !== 2) me.handles = [{ x: round(before.on.x + (me.on.x - before.on.x) / 3), y: round(before.on.y + (me.on.y - before.on.y) / 3) }, inn];
    else me.handles[1] = inn;
    me.on = { ...me.on, type: "curve" };
  }
  if (after) {
    if (after.handles.length !== 2) after.handles = [out, { x: round(after.on.x + (me.on.x - after.on.x) / 3), y: round(after.on.y + (me.on.y - after.on.y) / 3) }];
    else after.handles[0] = out;
    after.on = { ...after.on, type: "curve" };
  }
  me.on = { ...me.on, smooth: !!(before && after) };
  const next = clone(contours);
  next[ci] = { ...c, ...fromNodes(c.closed, nodes) };
  return next;
}

/** Join: close an open contour whose two end points are selected, or connect the ends of two open contours. */
/** Remove the selected anchor points, keeping the outline's shape as near as the remaining segments allow. */
export function removeAnchors(contours: Contour[], sel: Set<PointKey>): Contour[] {
  // By position, not index: each removal renumbers the points after it.
  const targets = [...sel]
    .map(parseKey)
    .filter(([ci, pi]) => contours[ci]?.points[pi] && isOn(contours[ci].points[pi]))
    .map(([ci, pi]) => ({ ci, x: contours[ci].points[pi].x, y: contours[ci].points[pi].y }))
    .sort((a, b) => b.ci - a.ci);
  let cur = contours;
  for (const t of targets) {
    const c = cur[t.ci];
    const pi = c ? c.points.findIndex((p) => isOn(p) && p.x === t.x && p.y === t.y) : -1;
    if (pi >= 0) cur = removeAnchorKeepShape(cur, t.ci, pi);
  }
  return cur;
}

/**
 * Cut contours at the selected anchor points: a closed contour opens there (one cut) or falls into pieces, an
 * open one splits in two at an inner point. Each cut point becomes two end points in the same place. Returns
 * the new outline and the keys of those end points, or null when no selected point can be cut.
 */
export function cutAtAnchors(contours: Contour[], sel: Set<PointKey>): { contours: Contour[]; ends: PointKey[] } | null {
  const byContour = new Map<number, Set<number>>();
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const c = contours[ci];
    const p = c?.points[pi];
    if (!p || !isOn(p) || (!c.closed && (pi === 0 || pi === c.points.length - 1))) continue;
    if (!byContour.has(ci)) byContour.set(ci, new Set());
    byContour.get(ci)!.add(pi);
  }
  if (!byContour.size) return null;
  const out: Contour[] = [];
  const ends: PointKey[] = [];
  const end = (p: OutlinePoint, first: boolean): OutlinePoint => ({ x: p.x, y: p.y, type: first ? "move" : p.type, smooth: false });
  const segType = (handles: OutlinePoint[]): OutlinePoint["type"] => (handles.length === 2 ? "curve" : handles.length === 1 ? "qcurve" : "line");
  contours.forEach((c, ci) => {
    const cuts = byContour.get(ci);
    if (!cuts) return void out.push(c);
    const nodes = toNodes(c);
    const n = nodes.length;
    const at = nodes.map((nd, k) => (cuts.has(nd.index) ? k : -1)).filter((k) => k >= 0);
    // Walk the nodes from each cut to the next; a closed contour wraps back round to its first cut.
    const stops = c.closed ? [...at, at[0] + n] : [0, ...at, n - 1];
    for (let s = 0; s + 1 < stops.length; s++) {
      const [from, to] = [stops[s], stops[s + 1]];
      const points: OutlinePoint[] = [end(nodes[from % n].on, true)];
      for (let k = from + 1; k <= to; k++) {
        const nd = nodes[k % n];
        points.push(...nd.handles.map((h) => ({ x: h.x, y: h.y })));
        points.push(k === to ? { ...end(nd.on, false), type: segType(nd.handles) } : { ...nd.on, type: segType(nd.handles) });
      }
      const ci2 = out.length;
      if (cuts.has(nodes[from % n].index)) ends.push(key(ci2, 0));
      if (cuts.has(nodes[to % n].index)) ends.push(key(ci2, points.length - 1));
      // A filled shape cut open stays a plain path (shape, not stroke); a stroke skeleton or stroked path stays stroked.
      const stroke = c.closed ? (c.stroke === true ? undefined : false) : c.stroke;
      out.push(stroke === undefined ? { closed: false, points } : { closed: false, points, stroke });
    }
  });
  return { contours: out, ends };
}

/**
 * Scissors: cut the outline at (x, y). On an anchor it cuts there; on a segment a point is added first (the shape
 * keeps its form) and the cut is made at it. A closed contour opens; an open one splits in two. `tol` is the reach in
 * font units. Returns null when nothing is near enough, or the spot is an end of an open path.
 */
export function scissorsAt(contours: Contour[], x: number, y: number, tol: number): { contours: Contour[]; ends: PointKey[] } | null {
  let anchor: [number, number] | null = null;
  let best = tol;
  contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      const d = Math.hypot(p.x - x, p.y - y);
      if (isOn(p) && d <= best) [anchor, best] = [[ci, pi], d];
    }),
  );
  if (anchor) return cutAtAnchors(contours, new Set([key(anchor[0], anchor[1])]));
  let found: { ci: number; node: number; t: number; dist: number } | null = null;
  contours.forEach((c, ci) => {
    const near = nearestOnContour(c, x, y);
    if (near && near.dist <= tol && (!found || near.dist < found.dist)) found = { ci, ...near };
  });
  if (!found) return null;
  const { ci, node, t: at } = found;
  const added = addAnchor(contours, ci, node, at);
  return cutAtAnchors(added.contours, new Set([key(ci, added.point)]));
}

/**
 * Delete / Backspace on anchors: each selected anchor goes with both segments beside it, so a closed contour opens
 * there (its ends at the two neighbours) and an open one splits or gets shorter. Pieces left with no segment go,
 * so a contour selected whole goes too. A contour where only handles are selected loses just those handles. For
 * removing an anchor and keeping the path closed, see removeAnchors.
 */
export function deleteAnchors(contours: Contour[], sel: Set<PointKey>): Contour[] {
  const anchors = new Map<number, Set<number>>();
  const handles = new Set<PointKey>();
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const p = contours[ci]?.points[pi];
    if (!p) continue;
    if (!isOn(p)) {
      handles.add(k);
      continue;
    }
    if (!anchors.has(ci)) anchors.set(ci, new Set());
    anchors.get(ci)!.add(pi);
  }
  const out: Contour[] = [];
  contours.forEach((c, ci) => {
    const gone = anchors.get(ci);
    if (!gone) {
      const own = new Set([...handles].filter((k) => parseKey(k)[0] === ci).map((k) => key(0, parseKey(k)[1])));
      out.push(...(own.size ? deleteSelection([c], own) : [c]));
      return;
    }
    const nodes = toNodes(c);
    const n = nodes.length;
    const dead = nodes.map((nd) => gone.has(nd.index));
    // Segment k runs from node k to node k + 1, with the handles of the node it ends at.
    const segs = c.closed ? n : n - 1;
    const start = c.closed ? dead.indexOf(true) : 0;
    let run: OutlinePoint[] = [];
    const flush = () => {
      if (run.length > 1) {
        run[run.length - 1] = { ...run[run.length - 1], smooth: false };
        out.push({ closed: false, points: run });
      }
      run = [];
    };
    for (let s = 0; s < segs; s++) {
      const k = (start + s) % n;
      const to = (k + 1) % n;
      if (dead[k] || dead[to]) {
        flush();
        continue;
      }
      if (!run.length) run.push({ ...nodes[k].on, type: "move", smooth: false });
      const nd = nodes[to];
      run.push(...nd.handles.map((h) => ({ ...h })));
      run.push({ ...nd.on, type: nd.handles.length ? nd.on.type : "line" });
    }
    flush();
  });
  return out;
}

export function joinEnds(contours: Contour[], sel: Set<PointKey>): Contour[] | null {
  const ends = [...sel].map(parseKey).filter(([ci, pi]) => {
    const c = contours[ci];
    return c && !c.closed && (pi === 0 || pi === c.points.length - 1);
  });
  if (ends.length !== 2) return null;
  const [[ca, pa], [cb, pb]] = ends;
  const next = clone(contours);
  if (ca === cb) {
    if (pa === pb) return null;
    const c = next[ca];
    const first = c.points[0];
    const last = c.points[c.points.length - 1];
    if (first.x === last.x && first.y === last.y) c.points.pop(); // the ends meet: merge them
    first.type = "line";
    c.closed = true;
    next[ca] = clockwiseContour(c); // a new closed shape adds, as in Illustrator
    return next;
  }
  // Orient so contour A ends at its selected point and contour B starts at its selected point.
  const reverse = (c: Contour): Contour => {
    const nodes = toNodes(c).reverse();
    const out: Node[] = nodes.map((nd, k) => ({
      on: { ...nd.on, type: k === 0 ? "move" : (nodes[k - 1].handles.length === 2 ? "curve" : "line") },
      handles: k === 0 ? [] : [...nodes[k - 1].handles].reverse(),
      index: -1,
    }));
    return fromNodes(false, out);
  };
  let a = next[ca];
  let b = next[cb];
  if (pa === 0) a = reverse(a);
  if (pb !== 0) b = reverse(b);
  const joined: Contour = { closed: false, points: [...a.points, ...b.points.map((p, i) => (i === 0 ? { ...p, type: "line" as const } : p))] };
  return [...next.filter((_, i) => i !== ca && i !== cb), joined];
}

// -- transforms ------------------------------------------------------------------

/** 2×2 matrix [a, b, c, d] applied around an origin: x' = ox + a·dx + c·dy, y' = oy + b·dx + d·dy. */
export type Mat = [number, number, number, number];

/** Transform the selection; on-curve points take their handles along. */
export function transformSelection(contours: Contour[], sel: Set<PointKey>, m: Mat, ox: number, oy: number): Contour[] {
  const next = clone(contours);
  const moving = new Set<PointKey>(sel);
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const c = next[ci];
    if (c?.points[pi] && isOn(c.points[pi])) handlesOf(c, pi).forEach((h) => moving.add(key(ci, h)));
  }
  for (const k of moving) {
    const [ci, pi] = parseKey(k);
    const p = next[ci]?.points[pi];
    if (!p) continue;
    const dx = p.x - ox;
    const dy = p.y - oy;
    p.x = round(ox + m[0] * dx + m[2] * dy);
    p.y = round(oy + m[1] * dx + m[3] * dy);
  }
  // A mirror (negative determinant) reverses direction; flip whole contours back so outer stays clockwise.
  if (m[0] * m[3] - m[1] * m[2] < 0) {
    for (const ci of selectedContours(sel)) {
      const c = next[ci];
      if (c && c.closed && c.points.every((_, pi) => moving.has(key(ci, pi)))) next[ci] = reverseContour(c);
    }
  }
  return next;
}

/** The same contour drawn the other way round. */
export function reverseContour(c: Contour): Contour {
  const nodes = toNodes(c);
  if (!nodes.length) return c;
  const n = nodes.length;
  // Walking backwards, the segment into node j comes from node j+1, with that node's handles reversed.
  const order = c.closed ? [0, ...Array.from({ length: n - 1 }, (_, i) => n - 1 - i)] : Array.from({ length: n }, (_, i) => n - 1 - i);
  const out: Node[] = order.map((j, k) => {
    const from = c.closed ? nodes[(j + 1) % n] : nodes[j + 1];
    const handles = from && (c.closed || k > 0) ? [...from.handles].reverse() : [];
    const type = !c.closed && k === 0 ? "move" : from && from.handles.length === 2 ? "curve" : from?.handles.length ? from.on.type : "line";
    return { on: { ...nodes[j].on, type: type as OutlinePoint["type"] }, handles, index: -1 };
  });
  return { ...c, ...fromNodes(c.closed, out) };
}

/** The last move or transform, kept so Repeat transform (Ctrl+D) can do it again. */
export interface RepeatTransform {
  /** Linear part, applied around (ox, oy); then the selection moves by (dx, dy). */
  m: Mat;
  ox: number;
  oy: number;
  dx: number;
  dy: number;
  /** The transform made copies of the picked contours: repeating copies the copies again (step and repeat). */
  copy: boolean;
}

export const IDENTITY: Mat = [1, 0, 0, 1];

/**
 * Do the transform again on the selection. A copying transform duplicates the picked contours first and transforms
 * the duplicates, which become the new selection. Returns null with nothing picked.
 */
export function repeatTransform(contours: Contour[], sel: Set<PointKey>, t: RepeatTransform): { contours: Contour[]; sel: Set<PointKey> } | null {
  if (!sel.size) return null;
  let next = contours;
  let keys = sel;
  if (t.copy) {
    const d = duplicateContours(contours, selectedContours(sel));
    if (!d.copies.length) return null;
    next = d.contours;
    keys = contourKeys(next, d.copies);
  }
  const linear = t.m.some((v, i) => v !== IDENTITY[i]);
  if (linear) next = transformSelection(next, keys, t.m, t.ox, t.oy);
  if (t.dx || t.dy) next = moveSelection(next, keys, t.dx, t.dy);
  return { contours: next, sel: keys };
}

/** How far a move shifted the selection: the offset of its first picked point. */
export function moveOffset(before: Contour[], after: Contour[], sel: Set<PointKey>): { dx: number; dy: number } {
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    const a = before[ci]?.points[pi];
    const b = after[ci]?.points[pi];
    if (a && b) return { dx: b.x - a.x, dy: b.y - a.y };
  }
  return { dx: 0, dy: 0 };
}

export const rotation = (deg: number): Mat => {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r)];
};
export const scaling = (sx: number, sy: number): Mat => [sx, 0, 0, sy];
/** Mirror across a line through the origin at `deg` degrees (0 = horizontal axis, 90 = vertical axis). */
export const reflection = (deg: number): Mat => {
  const r = (2 * deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r), Math.sin(r), -Math.cos(r)];
};

/** Extents of the drawn outline: curve extrema count, handles do not. */
export function outlineBounds(contours: Contour[]): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: Pt) => {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  };
  for (const c of contours) {
    const nodes = toNodes(c);
    nodes.forEach((nd, k) => {
      add(nd.on);
      if (!nd.handles.length || (!c.closed && k === 0)) return;
      if (nd.handles.length !== 2) {
        nd.handles.forEach(add); // quadratic: the handles bound the curve, close enough for a box
        return;
      }
      const p0 = nodes[(k - 1 + nodes.length) % nodes.length].on;
      const [p1, p2] = nd.handles;
      for (const t of [...cubicExtrema(p0.x, p1.x, p2.x, nd.on.x), ...cubicExtrema(p0.y, p1.y, p2.y, nd.on.y)]) {
        add(cubicAt(p0, p1, p2, nd.on, t));
      }
    });
  }
  return x0 === Infinity ? null : [x0, y0, x1, y1];
}

/** Parameters in (0, 1) where one coordinate of a cubic turns around. */
function cubicExtrema(a: number, b: number, c: number, d: number): number[] {
  // The derivative divided by 3: qa·t² + qb·t + qc.
  const qa = -a + 3 * b - 3 * c + d;
  const qb = 2 * (a - 2 * b + c);
  const qc = b - a;
  const inside = (t: number) => t > 0 && t < 1;
  if (Math.abs(qa) < 1e-12) return Math.abs(qb) < 1e-12 ? [] : [-qc / qb].filter(inside);
  const disc = qb * qb - 4 * qa * qc;
  if (disc < 0) return [];
  const r = Math.sqrt(disc);
  return [(-qb + r) / (2 * qa), (-qb - r) / (2 * qa)].filter(inside);
}

/** Bounds of a selection: whole contours by their outline, loose points with their handles. */
export function selectionBounds(contours: Contour[], sel: Set<PointKey>): [number, number, number, number] | null {
  const byContour = new Map<number, number[]>();
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    if (contours[ci]?.points[pi]) byContour.set(ci, [...(byContour.get(ci) ?? []), pi]);
  }
  const whole: Contour[] = [];
  const loose: OutlinePoint[] = [];
  for (const [ci, picked] of byContour) {
    const c = contours[ci];
    if (picked.length === c.points.length) {
      whole.push(c);
      continue;
    }
    for (const pi of picked) {
      loose.push(c.points[pi]);
      if (isOn(c.points[pi])) handlesOf(c, pi).forEach((h) => loose.push(c.points[h]));
    }
  }
  return bounds([...(whole.length ? outlineBoxContours(whole) : []), { closed: false, points: loose }]);
}

/** An outline's bounds as a two-point contour, so bounds() can merge it with loose points. */
function outlineBoxContours(contours: Contour[]): Contour[] {
  const b = outlineBounds(contours);
  return b ? [{ closed: false, points: [{ x: b[0], y: b[1] }, { x: b[2], y: b[3] }] }] : [];
}

/** Ramer–Douglas–Peucker: keep only the points that bend the line by more than `tol`. */
export function simplifyPolyline<T extends Pt>(pts: T[], tol: number): T[] {
  if (pts.length < 3) return pts.slice();
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  let far = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d = len < 1e-9 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len;
    if (d > far) [far, at] = [d, i];
  }
  if (far <= tol) return [a, b];
  return [...simplifyPolyline(pts.slice(0, at + 1), tol).slice(0, -1), ...simplifyPolyline(pts.slice(at), tol)];
}

// -- Point Reduce Brush ---------------------------------------------------------------

const ptKey = (p: Pt) => `${p.x},${p.y}`;
const CORNER_DEG = 25; // the outline turning more than this, measured REACH units either side, is a corner, which stays
const STACKED = 1.5; // font units; a point this close to its neighbour is a duplicate
const FLAT_SIDE = 4; // font units; a straight side at least this long, level or upright, keeps the curve ends on it
const REACH = 6; // font units; long enough to see past tiny rounded handles, short enough that curves don't read as corners

function unitDir(from: Pt, to: Pt): Pt | null {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  return d < 1e-9 ? null : { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
}

/** Whether node k may go: not an open end, not a corner, not an extremum. */
/**
 * The outline's direction coming into and leaving node k, read from points `reach` font units away along the
 * outline rather than from the handles: drawn and traced outlines often have handles only a unit or two long,
 * rounded to whole units, whose directions say little about the shape.
 */
function directionsAt(c: Contour, nodes: Node[], k: number, reach: number): [Pt, Pt] | null {
  const n = nodes.length;
  const at = nodes[k].on;
  const walk = (step: -1 | 1): Pt | null => {
    let far: Pt | null = null;
    for (let s = 0; s < n - 1; s++) {
      // Segment ending at node j, walked away from `at`.
      const j = step < 0 ? (k - s + n) % n : (k + 1 + s) % n;
      if (!c.closed && (step < 0 ? j === 0 : j === 0 || j > n - 1)) break;
      for (let i = 1; i <= 16; i++) {
        const p = segmentAt(nodes, j, step < 0 ? 1 - i / 16 : i / 16);
        far = p;
        if (Math.hypot(p.x - at.x, p.y - at.y) >= reach) return p;
      }
      if (!c.closed && (step < 0 ? j - 1 === 0 : j === n - 1)) break;
    }
    return far;
  };
  const back = walk(-1);
  const ahead = walk(1);
  const inDir = back && unitDir(back, at);
  const outDir = ahead && unitDir(at, ahead);
  return inDir && outDir ? [inDir, outDir] : null;
}

function reducible(
  c: Contour,
  nodes: Node[],
  k: number,
  extreme: (p: Pt) => boolean,
  originalDirs: (p: Pt) => [Pt, Pt] | null,
): boolean {
  const n = nodes.length;
  if (c.closed ? n <= 3 : n <= 2 || k === 0 || k === n - 1) return false;
  const nd = nodes[k];
  const next = nodes[(k + 1) % n];
  const prev = nodes[(k - 1 + n) % n];
  // A point on top of its neighbour, or within a unit or so of it, adds nothing.
  const stacked = (a: Node) => Math.hypot(nd.on.x - a.on.x, nd.on.y - a.on.y) < STACKED;
  if (stacked(prev) || stacked(next)) return true;
  // Whether it is a corner is read off the original outline: curves merged on the way can bend sharply at a point
  // the drawing never had a corner at.
  const dirs = originalDirs(nd.on) ?? directionsAt(c, nodes, k, REACH);
  if (!dirs) return false;
  const [inDir, outDir] = dirs;
  const turn = (Math.acos(Math.max(-1, Math.min(1, inDir.x * outDir.x + inDir.y * outDir.y))) * 180) / Math.PI;
  if (turn > CORNER_DEG) return false;
  const curved = nd.handles.length === 2 || next.handles.length === 2;
  // An extremum stays: the anchor nearest where the outline turns back in x or y. Points beside it, on a stretch
  // that is nearly upright or level but still runs one way, can go.
  if (curved && extreme(nd.on)) return false;
  // So does a curve's end on a level or upright straight side: a flat extremum. A side a unit or two long is no side.
  const level = (a: Node, b: Node) =>
    !b.handles.length &&
    Math.hypot(a.on.x - b.on.x, a.on.y - b.on.y) >= FLAT_SIDE &&
    (Math.abs(a.on.x - b.on.x) < 0.5 || Math.abs(a.on.y - b.on.y) < 0.5);
  return !(curved && (level(prev, nd) || level(nd, next)));
}

/**
 * Where an outline (as a polyline) turns back in x or in y: its local extremes. A run of points at the same x or y
 * counts once, at its middle.
 */
function extremesOf(poly: Pt[], closed: boolean): { at: Pt; axis: "x" | "y"; reach: number }[] {
  const out: { at: Pt; axis: "x" | "y"; reach: number }[] = [];
  const m = closed ? poly.length - 1 : poly.length; // a closed polyline repeats its first point at the end
  if (m < 3) return out;
  for (const axis of ["x", "y"] as const) {
    // Walk twice round a closed outline so a turn across the start is seen; record each turn once.
    const steps = closed ? 2 * m : m - 1;
    let lastSign = 0;
    let flatFrom = -1;
    const seen = new Set<number>();
    for (let i = 0; i < steps; i++) {
      const a = poly[i % m];
      const b = poly[(i + 1) % m];
      const d = b[axis] - a[axis];
      const sign = Math.abs(d) < 1e-6 ? 0 : Math.sign(d);
      if (sign === 0) {
        if (flatFrom < 0) flatFrom = i;
        continue;
      }
      if (lastSign && sign !== lastSign) {
        const from = flatFrom >= 0 ? flatFrom : i;
        const mid = Math.round((from + i) / 2) % m;
        if (!seen.has(mid)) {
          seen.add(mid);
          // How far the flat run reaches either side of its middle.
          const ends = [poly[from % m], poly[i % m]];
          const reach = Math.max(...ends.map((e) => Math.hypot(e.x - poly[mid].x, e.y - poly[mid].y)));
          out.push({ at: poly[mid], axis, reach });
        }
      }
      lastSign = sign;
      flatFrom = -1;
    }
  }
  return out;
}

/** The outline as a polyline, with the polyline index of every on-curve point. */
function flattenNodes(c: Contour, steps = 16): { poly: Pt[]; at: Map<string, number> } {
  const nodes = toNodes(c);
  const poly: Pt[] = [nodes[0].on];
  const at = new Map([[ptKey(nodes[0].on), 0]]);
  const segs = c.closed ? [...nodes.keys()].slice(1).concat(0) : [...nodes.keys()].slice(1);
  for (const k of segs) {
    for (let i = 1; i <= steps; i++) poly.push(segmentAt(nodes, k, i / steps));
    if (!at.has(ptKey(nodes[k].on)) || k !== 0) at.set(ptKey(nodes[k].on), poly.length - 1);
  }
  return { poly, at };
}

function distToPolyline(p: Pt, line: Pt[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return best;
}

/** The stretch of the original outline from on-curve point p0 to p3, following the drawing direction. */
function originalArc(orig: { poly: Pt[]; at: Map<string, number> }, p0: Pt, p3: Pt): Pt[] | null {
  const i0 = orig.at.get(ptKey(p0));
  let i3 = orig.at.get(ptKey(p3));
  if (i0 == null || i3 == null) return null;
  const n = orig.poly.length - 1; // a closed outline repeats its first point at the end
  if (i3 <= i0) i3 += n;
  const arc: Pt[] = [];
  for (let i = i0; i <= i3; i++) arc.push(orig.poly[i % n]);
  return arc;
}

/**
 * Point Reduce Brush: remove the brushed on-curve points that the outline does not need. Each removal refits the
 * neighbouring curve and is kept only while the outline stays within `tol` font units of the original. Corners,
 * extrema and open ends always stay.
 */
export function reducePoints(contours: Contour[], candidates: Set<PointKey>, tol: number): Contour[] {
  const byContour = new Map<number, Set<string>>();
  for (const k of candidates) {
    const [ci, pi] = parseKey(k);
    const p = contours[ci]?.points[pi];
    if (!p || !isOn(p)) continue;
    if (!byContour.has(ci)) byContour.set(ci, new Set());
    byContour.get(ci)!.add(ptKey(p));
  }
  if (!byContour.size) return contours;
  const next = contours.slice();
  for (const [ci, wanted] of byContour) {
    const orig = contours[ci];
    if (orig.points.some((p) => p.type === "qcurve")) continue;
    const original = flattenNodes(orig);
    const turns = extremesOf(original.poly, orig.closed);
    const origNodes = toNodes(orig);
    const origIndex = new Map(origNodes.map((nd, i) => [ptKey(nd.on), i]));
    const originalDirs = (p: Pt) => {
      const i = origIndex.get(ptKey(p));
      return i == null ? null : directionsAt(orig, origNodes, i, REACH);
    };
    let cur = orig;
    for (let removed = true; removed; ) {
      removed = false;
      const nodes = toNodes(cur);
      const n = nodes.length;
      // An anchor is an extremum when it stands for a turn of the original outline: of the anchors near it (on its
      // flat run, if any), one whose handles lie along the axis, as font extremes have them, the longest of those
      // first (points added beside an extreme have short ones), else the nearest.
      const along = (nd: Node, k: number, axis: "x" | "y") => {
        const hs = [...nd.handles.slice(-1), ...nodes[(k + 1) % n].handles.slice(0, 1)];
        return hs.length > 0 && hs.every((h) => Math.abs(h[axis] - nd.on[axis]) < 0.5);
      };
      const nearestTo = turns.map((t) => {
        let best = -1;
        let bestScore = Infinity;
        nodes.forEach((nd, i) => {
          const d = Math.hypot(nd.on.x - t.at.x, nd.on.y - t.at.y);
          if (d > Math.max(3, t.reach + 1)) return;
          const hs = [...nd.handles.slice(-1), ...nodes[(i + 1) % n].handles.slice(0, 1)];
          const reachOf = Math.max(0, ...hs.map((h) => Math.hypot(h.x - nd.on.x, h.y - nd.on.y)));
          const score = (along(nd, i, t.axis) ? 0 : 1e6) - reachOf * 10 + d;
          if (score < bestScore) [best, bestScore] = [i, score];
        });
        return best;
      });
      const extremeAt = new Set(nearestTo.filter((i) => i >= 0).map((i) => ptKey(nodes[i].on)));
      const extreme = (p: Pt) => extremeAt.has(ptKey(p));
      const ok = (k: number) => wanted.has(ptKey(nodes[k].on)) && reducible(cur, nodes, k, extreme, originalDirs);
      // Try one point, then runs of two or three in a row: a small bump made of two points goes only together, as
      // taking out one of them alone bends the curve further than the pair does.
      for (let at = 0; at < n * 3 && !removed; at++) {
        const k = at % n;
        const span = 1 + Math.floor(at / n);
        if (span > (cur.closed ? n - 3 : n - 2)) break;
        let run = true;
        for (let s = 0; s < span; s++) {
          const ks = k + s;
          if ((!cur.closed && ks >= n - 1) || !ok(ks % n)) run = false;
        }
        if (!run) continue;
        const [p0, p3] = [nodes[(k - 1 + n) % n].on, nodes[(k + span) % n].on];
        let trial = cur;
        for (let s = 0; s < span; s++) {
          const q = nodes[(k + s) % n].on;
          const pi = trial.points.findIndex((p) => isOn(p) && p.x === q.x && p.y === q.y);
          if (pi < 0) break;
          trial = removeAnchorKeepShape([trial], 0, pi)[0];
        }
        const arc = originalArc(original, p0, p3);
        if (!arc) continue;
        const tn = toNodes(trial);
        const j = tn.findIndex((nd) => nd.on.x === p3.x && nd.on.y === p3.y);
        if (j < 0) continue;
        if (tn[j].handles.length === 2) {
          // Fit the merged curve to the original outline, so repeated removals don't drift.
          // Each end leaves the way its handle points; a handle only a unit or two long (left by points that were
          // here) says little, so the original outline's direction there is used instead.
          const [h1, h2] = tn[j].handles;
          const along = (from: number, to: number) => unitDir(arc[from], arc[Math.max(0, Math.min(arc.length - 1, to))]);
          const d1 = Math.hypot(h1.x - p0.x, h1.y - p0.y) < 3 ? along(0, 2) : unitDir(p0, h1);
          const d2 = Math.hypot(h2.x - p3.x, h2.y - p3.y) < 3 ? along(arc.length - 1, arc.length - 3) : unitDir(p3, h2);
          if (d1 && d2) tn[j].handles = fitHandles(arc, p0, p3, d1, d2);
        }
        const fitted = fromNodes(trial.closed, tn);
        const fresh: Pt[] = [];
        for (let i = 0; i <= 32; i++) fresh.push(segmentAt(tn, j, i / 32));
        const err = Math.max(...arc.map((p) => distToPolyline(p, fresh)), ...fresh.map((p) => distToPolyline(p, arc)));
        if (err <= tol) {
          cur = fitted;
          removed = true;
        }
      }
    }
    next[ci] = cur;
  }
  return next;
}

/** Whether point p is inside the flattened outline (even-odd ray test). */
function insideRing(ring: Pt[], p: Pt): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) hit = !hit;
  }
  return hit;
}

/** Whether segments ab and cd cross at a point inside both (touching ends don't count). */
function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const side = (p: Pt, q: Pt, r: Pt) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const [d1, d2, d3, d4] = [side(c, d, a), side(c, d, b), side(a, b, c), side(a, b, d)];
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * Whether one flattened outline lies wholly inside another: every point inside, and no edge crossing the other's
 * edges. Points alone are not enough: a bar whose four corners sit in the legs of an A still crosses its counter.
 */
export function ringInside(inner: Pt[], outer: Pt[]): boolean {
  if (inner.length < 3 || outer.length < 3 || !inner.every((p) => insideRing(outer, p))) return false;
  const box = (r: Pt[]) => r.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  const bi = box(inner);
  for (let j = 0; j < outer.length; j++) {
    const [c, d] = [outer[j], outer[(j + 1) % outer.length]];
    if (Math.max(c.x, d.x) < bi.x0 || Math.min(c.x, d.x) > bi.x1 || Math.max(c.y, d.y) < bi.y0 || Math.min(c.y, d.y) > bi.y1) continue;
    for (let i = 0; i < inner.length; i++) if (segmentsCross(inner[i], inner[(i + 1) % inner.length], c, d)) return false;
  }
  return true;
}

/**
 * The contours to fill, turned so they fill as in Illustrator (the engine's nesting.object_flips does the same on
 * export and in Pathfinder). Every shape that lies wholly inside no other is a filled object, whichever way it was
 * drawn; shapes that only overlap are two objects and both fill. A contour inside others belongs to the outermost of
 * them and keeps its way relative to it: drawn the other way it is a hole (the counter of an O), the same way it stays
 * filled (a shape laid over another, a crossbar over an A). Filled nonzero; only the editor's view changes.
 */
export function fillOriented(contours: Contour[]): Contour[] {
  const area = (r: Pt[]) => r.reduce((a, p, i) => a + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0) / 2;
  const rings = contours.map((c) => flattenOutline(c, 8));
  const ok = (r: Pt[]) => r.length >= 3;
  const inside = rings.map((r, i) => (ok(r) ? rings.flatMap((o, j) => (j !== i && ok(o) && ringInside(r, o) ? [j] : [])) : []));
  return contours.map((c, ci) => {
    if (!ok(rings[ci])) return c;
    const holders = inside[ci];
    let root = ci;
    if (holders.length) {
      const roots = holders.filter((j) => !inside[j].length);
      root = (roots.length ? roots : holders).reduce((a, b) => (Math.abs(area(rings[b])) > Math.abs(area(rings[a])) ? b : a));
    }
    // clockwise (negative area with y up) is how an object runs; a root drawn the other way turns with all inside it
    return area(rings[root]) > 0 ? reverseContour(c) : c;
  });
}

/**
 * `next` with every shape that was a filled object drawn counter-clockwise in `before` turned clockwise, with what is
 * inside it, so the fill `before` showed stays. Without it a shape drawn the other way looks filled on its own but
 * becomes a hole once moved inside another (or a shape moved into it does), which Illustrator never does. A contour
 * with only some of its points picked is left as it is, so the picked points stay the same; `next` must have the same
 * contours as `before`.
 */
export function keepFill(before: Contour[], next: Contour[], sel: Set<PointKey>): Contour[] {
  if (before.length !== next.length) return next;
  const shown = fillOriented(before);
  let out: Contour[] | null = null;
  next.forEach((c, ci) => {
    const b = before[ci];
    if (shown[ci] === b || !b.closed || !c.closed || b.stroke === true || c.points.length !== b.points.length) return;
    const picked = c.points.filter((_, pi) => sel.has(key(ci, pi))).length;
    if (picked && picked !== c.points.length) return;
    out ??= [...next];
    out[ci] = reverseContour(c);
  });
  return out ?? next;
}

/**
 * A closed contour turned clockwise (y up), the way every new shape is drawn: laid over another shape it adds to it,
 * as in Illustrator, instead of cutting a hole. Open paths come back as they are.
 */
export function clockwiseContour(c: Contour): Contour {
  if (!c.closed) return c;
  const r = flattenOutline(c, 8);
  if (r.length < 3) return c;
  const a = r.reduce((s, p, i) => s + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0);
  return a > 0 ? reverseContour(c) : c;
}

/**
 * A contour with its counters: the closed contours wholly inside it that run the other way, and so cut holes in it
 * (the inside of an O, the two of a B). A shape inside a counter runs the same way as the outline, so it stays out,
 * as do open paths and shapes that only overlap. A contour that is itself a counter comes alone.
 */
export function withCounters(contours: Contour[], ci: number): number[] {
  const c = contours[ci];
  if (!c?.closed || c.stroke === true) return [ci];
  const area = (r: Pt[]) => r.reduce((a, p, i) => a + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0) / 2;
  // Stroke skeletons are not shapes: they have no counters and are no counter of anything.
  const rings = contours.map((o) => (o.closed && o.stroke !== true && o.points.length >= 3 ? flattenOutline(o, 8) : null));
  const own = rings[ci]!;
  const sign = Math.sign(area(own));
  // Wholly inside `outer` and running the other way: a counter of it.
  const counterOf = (inner: number, outer: number) => {
    const [ri, ro] = [rings[inner], rings[outer]];
    return !!ri && !!ro && Math.sign(area(ri)) !== Math.sign(area(ro)) && ringInside(ri, ro);
  };
  if (contours.some((_, oi) => oi !== ci && counterOf(ci, oi))) return [ci];
  const out = [ci];
  contours.forEach((_, oi) => {
    if (oi !== ci && sign && counterOf(oi, ci)) out.push(oi);
  });
  return out;
}

// -- Measure ------------------------------------------------------------------------------

/** A contour flattened into a polyline (closed contours end where they start); handles every curve type. */
export function flattenOutline(c: Contour, steps = 32): Pt[] {
  const out: Pt[] = [];
  let at: Pt = { x: 0, y: 0 };
  let start: Pt | null = null;
  const push = (p: Pt) => {
    out.push(p);
    at = p;
  };
  traceContour(
    {
      moveTo: (x, y) => {
        start = { x, y };
        push(start);
      },
      lineTo: (x, y) => push({ x, y }),
      bezierCurveTo: (x1, y1, x2, y2, x, y) => {
        const p0 = at;
        for (let i = 1; i <= steps; i++) push(cubicAt(p0, { x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }, i / steps));
      },
      quadraticCurveTo: (x1, y1, x, y) => {
        const p0 = at;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, u = 1 - t;
          push({ x: u * u * p0.x + 2 * u * t * x1 + t * t * x, y: u * u * p0.y + 2 * u * t * y1 + t * t * y });
        }
      },
      closePath: () => {
        if (start && (at.x !== start.x || at.y !== start.y)) push(start);
      },
    },
    c,
    (x, y) => [x, y],
  );
  return out;
}

/** Where the line from a to b crosses the outline, ordered from a; t is the position along the line (0..1). */
export function lineCrossings(contours: Contour[], a: Pt, b: Pt): { t: number; x: number; y: number }[] {
  const hits: { t: number; x: number; y: number }[] = [];
  const rx = b.x - a.x, ry = b.y - a.y;
  for (const c of contours) {
    const poly = flattenOutline(c);
    for (let i = 1; i < poly.length; i++) {
      const p = poly[i - 1], q = poly[i];
      const sx = q.x - p.x, sy = q.y - p.y;
      const den = rx * sy - ry * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((p.x - a.x) * sy - (p.y - a.y) * sx) / den;
      const u = ((p.x - a.x) * ry - (p.y - a.y) * rx) / den;
      // Half-open on the outline edge so a crossing exactly at a polyline vertex counts once.
      if (t < 0 || t > 1 || u < 0 || u >= 1) continue;
      hits.push({ t, x: a.x + rx * t, y: a.y + ry * t });
    }
  }
  hits.sort((h, k) => h.t - k.t);
  // Merge near-duplicates (a line through a corner touches two edges).
  return hits.filter((h, i) => i === 0 || Math.hypot(h.x - hits[i - 1].x, h.y - hits[i - 1].y) > 1e-6);
}
