// Snapping: pull a dragged point onto guides, metric lines, sidebearings and the other points of the glyph.
import type { Contour, Guide } from "../engine.ts";
import { isOn, key, type PointKey } from "./geometry.ts";

/** Positions to snap to, per axis, in font units. */
export interface SnapTargets {
  xs: number[];
  ys: number[];
}

export interface Snapped {
  x: number;
  y: number;
  /** The target each axis snapped to, or null; for drawing the snap line. */
  snapX: number | null;
  snapY: number | null;
}

/** Each axis of `p` moves to the nearest target within `tolPx` screen pixels. */
export function snapPoint(p: { x: number; y: number }, targets: SnapTargets, tolPx: number, scale: number): Snapped {
  const tol = tolPx / scale;
  const nearest = (v: number, list: number[]): number | null => {
    let best: number | null = null;
    for (const t of list) if (Math.abs(t - v) <= tol && (best == null || Math.abs(t - v) < Math.abs(best - v))) best = t;
    return best;
  };
  const snapX = nearest(p.x, targets.xs);
  const snapY = nearest(p.y, targets.ys);
  return { x: snapX ?? p.x, y: snapY ?? p.y, snapX, snapY };
}

/**
 * Each axis that didn't snap to a target goes to the nearest grid line, `step` font units apart; targets win
 * because they are what the designer is aiming at. Grid lines aren't drawn as snap lines.
 */
export function snapToGrid(s: Snapped, step: number): Snapped {
  if (!(step > 0)) return s;
  const g = (v: number) => {
    const r = Math.round(v / step) * step;
    return Object.is(r, -0) ? 0 : r;
  };
  return { ...s, x: s.snapX == null ? g(s.x) : s.x, y: s.snapY == null ? g(s.y) : s.y };
}

/** A move limited to the nearest multiple of 45°, keeping its length along that direction (Shift while moving). */
export function constrainMove(dx: number, dy: number): { dx: number; dy: number } {
  if (!dx && !dy) return { dx, dy };
  const step = Math.PI / 4;
  const a = Math.round(Math.atan2(dy, dx) / step) * step;
  const len = dx * Math.cos(a) + dy * Math.sin(a);
  const c = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
  return { dx: c(Math.cos(a) * len), dy: c(Math.sin(a) * len) };
}

/**
 * Everything a point may snap to: horizontal and vertical guides (angled ones are left out), the metric lines,
 * both sidebearings, and the on-curve points that are not being moved.
 */
export function snapTargets(o: {
  contours: Contour[];
  moving: Set<PointKey>;
  guides: Guide[];
  metrics: number[];
  width: number;
}): SnapTargets {
  const xs = new Set<number>([0, o.width]);
  const ys = new Set<number>(o.metrics);
  for (const g of o.guides) {
    if (g.angle === 90) xs.add(g.x);
    else if (g.angle === 0) ys.add(g.y);
  }
  o.contours.forEach((c, ci) =>
    c.points.forEach((p, pi) => {
      if (!isOn(p) || o.moving.has(key(ci, pi))) return;
      xs.add(p.x);
      ys.add(p.y);
    }),
  );
  return { xs: [...xs], ys: [...ys] };
}
