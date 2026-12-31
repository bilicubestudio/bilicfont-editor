// Stroke on open paths: the pen the editor bar sets, shown as a live preview and turned into outlines by Expand.
import type { Contour } from "../engine.ts";

export type StrokeCap = "butt" | "round" | "square";
/** round: a circle; flat: a broad pen; rounded: the broad pen with round ends (smooth edges); oval: an ellipse. */
export type StrokeNib = "round" | "flat" | "rounded" | "oval";
export interface StrokeStyle {
  /** Font units: the pen's width (for a flat, rounded or oval nib, its long side). */
  width: number;
  cap: StrokeCap;
  join: "round" | "miter" | "bevel";
  nib: StrokeNib;
  /** Degrees, for flat, rounded and oval nibs. */
  angle: number;
  /** The nib's thickness as a share of its width, 0–1, for flat, rounded and oval nibs. */
  ratio: number;
  /** Show the stroke on open paths while drawing. */
  preview: boolean;
}

export const DEFAULT_STROKE: StrokeStyle = { width: 80, cap: "round", join: "round", nib: "round", angle: 30, ratio: 0.2, preview: true };
const KEY = "bilic.stroke";

export function loadStroke(): StrokeStyle {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved && typeof saved === "object" ? { ...DEFAULT_STROKE, ...saved } : DEFAULT_STROKE;
  } catch {
    return DEFAULT_STROKE;
  }
}

export function saveStroke(s: StrokeStyle) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** A closed contour that is a stroke skeleton: stroked like an open path, never filled. */
export const isSkeleton = (c: Contour): boolean => c.closed && c.stroke === true;

/** A contour that fills: closed and not a stroke skeleton. */
export const fills = (c: Contour): boolean => c.closed && c.stroke !== true;

/** An open path drawn in Shape mode: a plain line, not stroked. */
export const isPlain = (c: Contour): boolean => !c.closed && c.stroke === false;

/** Whether a contour is stroked: an open path that isn't plain, or a closed stroke skeleton. */
export const isStroked = (c: Contour): boolean => (c.closed ? c.stroke === true : c.stroke !== false);

/** Indices of the paths a stroke applies to: open paths (two points or more, not plain) and closed stroke skeletons. */
export const openPaths = (contours: Contour[]): number[] =>
  contours.flatMap((c, i) => ((!c.closed && c.points.length > 1 && !isPlain(c)) || isSkeleton(c) ? [i] : []));

/** Shift+X: the picked contours swap roles, shape to stroke or back (all go the way the first goes). */
export function toggleSkeletons(contours: Contour[], picked: number[]): Contour[] | null {
  const real = picked.filter((ci) => contours[ci]);
  if (!real.length) return null;
  return setSkeletons(contours, real, !isStroked(contours[real[0]]));
}

/**
 * Make the picked contours strokes (`make`) or shapes: a closed one becomes a stroke skeleton or a filled shape, an
 * open one a stroked path or a plain line. Null when none is picked.
 */
export function setSkeletons(contours: Contour[], picked: number[], make: boolean): Contour[] | null {
  if (!picked.some((ci) => contours[ci])) return null;
  return contours.map((c, ci) => {
    if (!picked.includes(ci)) return c;
    const { stroke: _, ...rest } = c;
    if (c.closed) return make ? { ...rest, stroke: true } : rest;
    return make ? rest : { ...rest, stroke: false };
  });
}

/** Whether the picked contours are shapes, strokes or a mix; null when none is picked. */
export function skeletonState(contours: Contour[], picked: number[]): "shape" | "stroke" | "mixed" | null {
  const real = picked.filter((ci) => contours[ci]);
  if (!real.length) return null;
  const n = real.filter((ci) => isStroked(contours[ci])).length;
  return n === 0 ? "shape" : n === real.length ? "stroke" : "mixed";
}
