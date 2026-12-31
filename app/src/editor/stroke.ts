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

/** Indices of the open paths that a stroke applies to (two points or more). */
export const openPaths = (contours: Contour[]): number[] =>
  contours.flatMap((c, i) => (!c.closed && c.points.length > 1 ? [i] : []));
