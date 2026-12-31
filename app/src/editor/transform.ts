// Math behind the Free Transform box and the Rotate, Reflect and Scale tools.
// Everything works in font units (y up) and returns a matrix with the origin it applies around,
// ready for transformSelection().
import { reflection, rotation, scaling, type Mat } from "./geometry.ts";

/** [xMin, yMin, xMax, yMax] in font units. */
export type Box = [number, number, number, number];
/** Compass names of the eight box handles; "n" is the top edge (largest y). */
export type BoxHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export type Transform = { m: Mat; ox: number; oy: number };
type Pt = { x: number; y: number };

export const BOX_HANDLES: BoxHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** Where a handle sits, in font units. */
export function handlePoint([x0, y0, x1, y1]: Box, h: BoxHandle): Pt {
  const x = h.includes("w") ? x0 : h.includes("e") ? x1 : (x0 + x1) / 2;
  const y = h.includes("s") ? y0 : h.includes("n") ? y1 : (y0 + y1) / 2;
  return { x, y };
}

const OPPOSITE: Record<BoxHandle, BoxHandle> = { nw: "se", n: "s", ne: "sw", e: "w", se: "nw", s: "n", sw: "ne", w: "e" };

export const boxCenter = ([x0, y0, x1, y1]: Box): Pt => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });

/**
 * Where a reference point put or dragged to `p` lands: the nearest of the box's corners, edge middles and centre, or
 * of `points` (the outline's anchors), within `tol` font units; otherwise `p` rounded to whole units.
 */
export function snapReference(p: Pt, box: Box | null, points: Pt[], tol: number): Pt {
  const marks: Pt[] = box ? [boxCenter(box), ...(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as BoxHandle[]).map((h) => handlePoint(box, h))] : [];
  let best: Pt | null = null;
  let bestD = tol;
  for (const q of [...marks, ...points]) {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bestD) [best, bestD] = [q, d];
  }
  return best ? { x: best.x, y: best.y } : { x: Math.round(p.x), y: Math.round(p.y) };
}

/** Scale by dragging a handle to `to`: from the opposite handle, or from the center with Alt. */
export function scaleFromHandle(box: Box, h: BoxHandle, to: Pt, opts: { proportional: boolean; fromCenter: boolean }): Transform {
  const origin = opts.fromCenter ? boxCenter(box) : handlePoint(box, OPPOSITE[h]);
  const grab = handlePoint(box, h);
  const factor = (to: number, from: number, o: number) => (from === o ? 1 : (to - o) / (from - o));
  const movesX = h.includes("w") || h.includes("e");
  const movesY = h.includes("n") || h.includes("s");
  let sx = movesX ? factor(to.x, grab.x, origin.x) : 1;
  let sy = movesY ? factor(to.y, grab.y, origin.y) : 1;
  if (opts.proportional) {
    // A corner follows the axis dragged further; an edge scales both axes alike.
    const s = movesX && movesY ? (Math.abs(sx) > Math.abs(sy) ? sx : sy) : movesX ? sx : sy;
    sx = Math.sign(sx || 1) * Math.abs(s);
    sy = Math.sign(sy || 1) * Math.abs(s);
  }
  return { m: scaling(sx, sy), ox: origin.x, oy: origin.y };
}

/** Skew by dragging an edge handle along its edge (Ctrl+drag in Free Transform). */
export function skewFromHandle(box: Box, h: BoxHandle, from: Pt, to: Pt): Transform | null {
  const origin = handlePoint(box, OPPOSITE[h]);
  const grab = handlePoint(box, h);
  if (h === "n" || h === "s") {
    const span = grab.y - origin.y;
    return span ? { m: [1, 0, (to.x - from.x) / span, 1], ox: origin.x, oy: origin.y } : null;
  }
  if (h === "e" || h === "w") {
    const span = grab.x - origin.x;
    return span ? { m: [1, (to.y - from.y) / span, 0, 1], ox: origin.x, oy: origin.y } : null;
  }
  return null;
}

export const snapAngle = (deg: number, step = 45) => Math.round(deg / step) * step;

const angleOf = (o: Pt, p: Pt) => (Math.atan2(p.y - o.y, p.x - o.x) * 180) / Math.PI;

/** Rotate around `origin` by the angle swept from `from` to `to`; Shift snaps to 45°. */
export function rotateAround(origin: Pt, from: Pt, to: Pt, snap: boolean): Transform & { deg: number } {
  let deg = angleOf(origin, to) - angleOf(origin, from);
  if (snap) deg = snapAngle(deg);
  return { m: rotation(deg), ox: origin.x, oy: origin.y, deg };
}

/** Scale around `origin` as `from` is dragged to `to`; uniform keeps the proportions. */
export function scaleAround(origin: Pt, from: Pt, to: Pt, uniform: boolean): Transform {
  const factor = (t: number, f: number, o: number) => (Math.abs(f - o) < 1e-9 ? 1 : (t - o) / (f - o));
  let sx = factor(to.x, from.x, origin.x);
  let sy = factor(to.y, from.y, origin.y);
  if (uniform) {
    const d0 = Math.hypot(from.x - origin.x, from.y - origin.y);
    const s = d0 ? Math.hypot(to.x - origin.x, to.y - origin.y) / d0 : 1;
    sx = sy = s;
  }
  return { m: scaling(sx, sy), ox: origin.x, oy: origin.y };
}

/** Mirror across the line from `origin` through `toward`; Shift snaps the axis to 45°. */
export function reflectAround(origin: Pt, toward: Pt, snap: boolean): Transform & { deg: number } {
  let deg = angleOf(origin, toward);
  if (snap) deg = snapAngle(deg);
  return { m: reflection(deg), ox: origin.x, oy: origin.y, deg };
}

export type BoxCorner = "nw" | "ne" | "se" | "sw";
/** Rotate names the corner it is beside, for the cursor to curve round. */
export type BoxHit = { kind: "handle"; handle: BoxHandle } | { kind: "rotate"; corner: BoxCorner } | { kind: "inside" };

/**
 * What a pointer at (sx, sy) grabs on the transform box, in screen pixels.
 * `screen` maps font units to the screen; `tol` is the grab radius of a handle.
 * Just outside a corner rotates, as in Illustrator.
 */
export function hitTransformBox(box: Box, screen: (p: Pt) => Pt, sx: number, sy: number, tol: number): BoxHit | null {
  for (const h of BOX_HANDLES) {
    const p = screen(handlePoint(box, h));
    if (Math.hypot(p.x - sx, p.y - sy) <= tol) return { kind: "handle", handle: h };
  }
  const a = screen({ x: box[0], y: box[3] });
  const b = screen({ x: box[2], y: box[1] });
  const [l, r, t, btm] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
  if (sx >= l && sx <= r && sy >= t && sy <= btm) return { kind: "inside" };
  for (const h of ["nw", "ne", "se", "sw"] as BoxCorner[]) {
    const p = screen(handlePoint(box, h));
    if (Math.hypot(p.x - sx, p.y - sy) <= tol * 4) {
      // Named by where it sits on screen (y points down there), so the cursor faces the right way however the box is.
      const c = screen(boxCenter(box));
      return { kind: "rotate", corner: `${p.y < c.y ? "n" : "s"}${p.x < c.x ? "w" : "e"}` as BoxCorner };
    }
  }
  return null;
}

/** CSS cursor for a box handle. */
export function handleCursor(h: BoxHandle): string {
  return h === "n" || h === "s" ? "ns-resize" : h === "e" || h === "w" ? "ew-resize" : h === "ne" || h === "sw" ? "nesw-resize" : "nwse-resize";
}

/** The text beside the cursor while scaling (W and H in percent, one figure when they match) or rotating (degrees). */
export function transformReadout(op: "scale" | "rotate", m: [number, number, number, number]): string {
  if (op === "rotate") {
    const deg = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
    return `${Math.round(deg * 10) / 10}°`;
  }
  const [w, h] = [Math.round(m[0] * 1000) / 10, Math.round(m[3] * 1000) / 10];
  return w === h ? `${w}%` : `W ${w}%  H ${h}%`;
}
