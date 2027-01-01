// Types, sizes and small helpers shared by the glyph editor and its parts.
import type { Contour, Guide, GuideScope } from "../../engine";
import type { Cubic } from "../../editor/curves";
import type { PenState, PointKey } from "../../editor/geometry";
import type { Box, BoxHandle } from "../../editor/transform";
import type { ToolId } from "../../editor/keymap";

export type Tool = ToolId;
export interface View {
  scale: number;
  ox: number;
  oy: number;
}
export type Drag =
  // `revert` is the outline before an Alt+drag duplicate, restored when the mouse doesn't move.
  // `grab` is the on-curve point that snaps: the one under the pointer when the drag started, or the nearest selected one.
  | { kind: "move"; sx: number; sy: number; base: Contour[]; moved: boolean; revert?: Contour[]; grab?: Pt | null; solo?: string }
  // `independent` (Anchor Point tool) moves one handle without its smooth partner.
  | { kind: "handle"; ci: number; pi: number; base: Contour[]; moved: boolean; independent?: boolean }
  | { kind: "anchor"; ci: number; pi: number; base: Contour[]; moved: boolean }
  | { kind: "bend"; ci: number; node: number; t: number; at: { x: number; y: number }; base: Contour[]; moved: boolean }
  // `copy`: Alt is held while rotating or reflecting, so copies turn and the originals stay; `copies` are their keys.
  // `dialog`: Alt was held at the press, so a click without a drag opens the exact-values dialog there.
  | { kind: "transform"; op: TransformOp; handle: BoxHandle | null; box: Box; origin: Pt; from: Pt; base: Contour[]; moved: boolean; copy?: boolean; copies?: PointKey[]; dialog?: Pt }
  // The reference point of Rotate, Reflect or Scale, dragged to a new place.
  | { kind: "refPoint" }
  | { kind: "marquee"; sx: number; sy: number; ex: number; ey: number; additive: boolean }
  | { kind: "pan"; sx: number; sy: number; ox: number; oy: number }
  | { kind: "width"; base: number }
  | { kind: "pen"; sx: number; sy: number; dragging: boolean; outOnly?: boolean }
  // A corner widget dragged into its corner: the selected corners round to `r` (font units) from `base`.
  // Corner widget: `base` has the corners sharp (rounded ones put back), `targets` finds them again after.
  | { kind: "cornerRadius"; base: Contour[]; keys: Set<PointKey>; targets: { ci: number; x: number; y: number }[]; rest: Pt; dir: Pt; k: number; r0: number; r: number }
  // Width tool: the stroke width at one anchor of an open path; `orig` is the outline before (a point may be added).
  | { kind: "strokeWidth"; ci: number; pi: number; base: Contour[]; orig: Contour[]; at: Pt; w: number; moved: boolean }
  | { kind: "penClose"; sx: number; sy: number; ci: number; base: Contour[]; dragging: boolean }
  // Knife and Eraser: the path dragged so far, in font units.
  | { kind: "trail"; points: Pt[] }
  | { kind: "measure" }
  // A component or an anchor of the glyph, dragged with a selection tool; `from` is where the drag started.
  | { kind: "component"; index: number; from: Pt; moved: boolean }
  | { kind: "glyphAnchor"; index: number; from: Pt; moved: boolean }
  // A Tunni line grip: both handles of one curve segment change together.
  | { kind: "tunni"; ci: number; seg: Cubic; base: Contour[]; moved: boolean }
  // A guide being dragged: `index` -1 is a new one pulled from a ruler; `at` is where it is now.
  | { kind: "guide"; scope: GuideScope; index: number; at: Guide }
  // Point Reduce Brush: the outline before the stroke and the points brushed so far.
  | { kind: "reduce"; base: Contour[]; picked: Set<PointKey>; sx: number; sy: number }
  | { kind: "shape"; shape: "rectangle" | "ellipse"; fx: number; fy: number; ex: number; ey: number; square: boolean; center: boolean };

export type Pt = { x: number; y: number };
export type TransformOp = "scale" | "skew" | "rotate" | "reflect" | "scaleTool";
export const TRANSFORM_LABELS: Record<TransformOp, string> = { scale: "Scale", skew: "Skew", rotate: "Rotate", reflect: "Reflect", scaleTool: "Scale" };
/** Transforms that Alt turns into copies while dragging, as in drawing apps. */
export const COPYING_OPS = new Set<TransformOp>(["rotate", "reflect"]);
export const TRANSFORM_TOOLS = new Set<ToolId>(["freeTransform", "rotate", "reflect", "scale"]);
/** Tools that pick whole contours, as the Selection tool does. */
export const picksContours = (t: ToolId) => t === "selection" || TRANSFORM_TOOLS.has(t);

export const HIT = 7; // px
export const RULER = 18; // px, the rulers along the top and left of the canvas
export const RULER_STEPS = [5, 10, 20, 50, 100, 200, 500, 1000, 2000];

/** Distance in screen pixels from a screen point to a guide line. */
export function guideDistance(g: Guide, fx: number, fy: number, scale: number): number {
  const r = (g.angle * Math.PI) / 180;
  return Math.abs((fx - g.x) * Math.sin(r) - (fy - g.y) * Math.cos(r)) * scale;
}

/** The guide moved so it passes through (fx, fy), keeping its angle; whole units for straight guides. */
export function guideThrough(g: Guide, fx: number, fy: number): Guide {
  if (g.angle === 0) return { x: 0, y: Math.round(fy), angle: 0 };
  if (g.angle === 90) return { x: Math.round(fx), y: 0, angle: 90 };
  return { x: Math.round(fx), y: Math.round(fy), angle: g.angle };
}
export const ERASER_SIZES = [5, 10, 20, 30, 40, 60, 80, 120, 160, 240]; // font units
export const BRUSH_SIZES = [5, 10, 20, 30, 40, 50, 60, 80, 100, 120, 160, 200, 240]; // font units
export const REDUCE_SIZES = [8, 12, 16, 24, 32, 48, 64, 96, 128]; // screen pixels

/** The next size up or down in a list of steps. */
export function stepSize(sizes: number[], now: number, dir: 1 | -1): number {
  const i = sizes.findIndex((s) => s >= now);
  const at = i < 0 ? sizes.length - 1 : i;
  return sizes[Math.max(0, Math.min(sizes.length - 1, at + dir))];
}
export const NO_PEN: PenState = { contour: -1, out: null };

// An off-screen canvas for contour hit tests; its identity transform keeps them in CSS pixels.
let hitCanvasEl: HTMLCanvasElement | null = null;
export const hitCanvas = () => (hitCanvasEl ??= document.createElement("canvas"));

export function css(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
