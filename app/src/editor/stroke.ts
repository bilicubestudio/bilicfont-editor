// Stroke on open paths: the pen the editor bar sets, shown as a live preview and turned into outlines by Expand.
import type { Contour } from "../engine.ts";

export type StrokeCap = "butt" | "round" | "square";
export type StrokeNib = "round" | "flat" | "oval";
export interface StrokeStyle {
  /** Font units: the pen's width (for a flat or oval nib, its long side). */
  width: number;
  cap: StrokeCap;
  join: "round" | "miter" | "bevel";
  nib: StrokeNib;
  /** Degrees, for flat and oval nibs. */
  angle: number;
  /** The nib's thickness as a share of its width, 0–1, for flat and oval nibs. */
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

/** Indices of the paths a stroke applies to: open paths (two points or more) and closed stroke skeletons. */
export const openPaths = (contours: Contour[]): number[] =>
  contours.flatMap((c, i) => ((!c.closed && c.points.length > 1) || isSkeleton(c) ? [i] : []));

/** Shift+X: the picked closed contours swap roles, outline to skeleton or back (all go the way the first goes). */
export function toggleSkeletons(contours: Contour[], picked: number[]): Contour[] | null {
  const closed = picked.filter((ci) => contours[ci]?.closed);
  if (!closed.length) return null;
  return setSkeletons(contours, closed, !isSkeleton(contours[closed[0]]));
}

/** Make the picked closed contours stroke skeletons (`make`) or filled shapes; null when none of them is closed. */
export function setSkeletons(contours: Contour[], picked: number[], make: boolean): Contour[] | null {
  const closed = picked.filter((ci) => contours[ci]?.closed);
  if (!closed.length) return null;
  return contours.map((c, ci) => {
    if (!closed.includes(ci)) return c;
    const { stroke: _, ...rest } = c;
    return make ? { ...rest, stroke: true } : rest;
  });
}

/** What the picked closed contours are: all "stroke", all "shape", "mixed", or null when none is closed. */
export function skeletonState(contours: Contour[], picked: number[]): "shape" | "stroke" | "mixed" | null {
  const closed = picked.filter((ci) => contours[ci]?.closed);
  if (!closed.length) return null;
  const n = closed.filter((ci) => isSkeleton(contours[ci])).length;
  return n === 0 ? "shape" : n === closed.length ? "stroke" : "mixed";
}
