// Order and direction of contours (M18.3), the same rules as the engine's contour_order.py: bring contours to the
// front or back, turn them clockwise or counter-clockwise, canonical start point and canonical contour order.
import type { Contour } from "../engine";
import { flattenOutline, isOn, key, parseKey, reverseContour, type PointKey } from "./geometry.ts";

export type Order = "first" | "earlier" | "later" | "last";

/** The new order (old indices) of n contours when the picked ones move to the front or back, or one step. */
export function reorder(n: number, picked: Set<number>, to: Order): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  if (to === "first") return [...order.filter((i) => picked.has(i)), ...order.filter((i) => !picked.has(i))];
  if (to === "last") return [...order.filter((i) => !picked.has(i)), ...order.filter((i) => picked.has(i))];
  const seq = to === "earlier" ? order : order.reverse();
  for (let i = 1; i < n; i++) {
    if (picked.has(seq[i]) && !picked.has(seq[i - 1])) [seq[i - 1], seq[i]] = [seq[i], seq[i - 1]];
  }
  return to === "earlier" ? seq : seq.reverse();
}

/** The selection after a reorder: each point key follows its contour. */
export function remapSelection(sel: Set<PointKey>, order: number[]): Set<PointKey> {
  const to = new Map(order.map((old, now) => [old, now]));
  return new Set([...sel].map((k) => {
    const [ci, pi] = parseKey(k);
    return key(to.get(ci) ?? ci, pi);
  }));
}

/** Index of the leftmost on-curve point (the lowest on a tie), or -1. */
export function leftmost(c: Contour): number {
  let best = -1;
  c.points.forEach((p, i) => {
    if (!isOn(p)) return;
    const b = c.points[best];
    if (best < 0 || p.x < b.x || (p.x === b.x && p.y < b.y)) best = i;
  });
  return best;
}

export function canonicalStart(c: Contour): Contour {
  if (!c.closed) return c;
  const at = leftmost(c);
  return at <= 0 ? c : { ...c, points: [...c.points.slice(at), ...c.points.slice(0, at)] };
}

/** Old indices of the contours, left to right by their leftmost point; ties keep their order. */
export function canonicalOrder(contours: Contour[]): number[] {
  const k = (c: Contour) => {
    const at = leftmost(c);
    return at < 0 ? [Infinity, Infinity] : [c.points[at].x, c.points[at].y];
  };
  return contours.map((c, i) => ({ i, k: k(c) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i).map((e) => e.i);
}

/** Whether a closed contour runs clockwise (y up); null when it has no area. */
export function isClockwise(c: Contour): boolean | null {
  const r = flattenOutline(c, 8);
  const a = r.reduce((s, p, i) => s + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0);
  return a === 0 ? null : a < 0;
}

/** Turn the picked closed contours clockwise or counter-clockwise. Null when none changes. */
export function setDirection(contours: Contour[], picked: Set<number>, clockwise: boolean): Contour[] | null {
  let changed = false;
  const next = contours.map((c, ci) => {
    if (!picked.has(ci) || !c.closed || c.points.length < 3) return c;
    const cw = isClockwise(c);
    if (cw === null || cw === clockwise) return c;
    changed = true;
    return reverseContour(c);
  });
  return changed ? next : null;
}
