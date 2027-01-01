// The glyph editor's tool rail, and the icon buttons of its Pathfinder and Align panels.
import {
  Circle, CircleMinus, CirclePlus, FlipHorizontal2, Hand, MousePointer2, PenTool, RotateCw, Scale3d,
  Scaling, Spline, SplinePointer, Square, SquaresExclude, SquaresIntersect, SquaresSubtract, SquaresUnite, ZoomIn,
  Slice, Scissors, Waves, Ruler, Brush, Eraser, Pencil, Paintbrush, Combine, UnfoldHorizontal,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  type LucideIcon,
} from "lucide-react";
import type { PathOp } from "../../engine";
import type { AlignEdge } from "../../editor/align";
import type { Tool } from "./shared";

/** Toolbar order and labels; the keys come from the keymap. */
export const TOOLS: { id: Tool; group: string; name: string; hint: string; Icon: LucideIcon }[] = [
  { id: "selection", group: "select", name: "Selection", hint: "select and move whole contours; Alt+drag duplicates", Icon: MousePointer2 },
  { id: "direct", group: "select", name: "Direct Selection", hint: "select and move points and handles", Icon: SplinePointer },
  { id: "pen", group: "pen", name: "Pen", hint: "click for corners, drag for curves", Icon: PenTool },
  { id: "addAnchor", group: "pen", name: "Add Anchor Point", hint: "click a segment to add a point without changing the shape", Icon: CirclePlus },
  { id: "deleteAnchor", group: "pen", name: "Delete Anchor Point", hint: "click a point to remove it; the curve is refitted", Icon: CircleMinus },
  { id: "anchorPoint", group: "pen", name: "Anchor Point", hint: "click a point for a corner, drag for smooth handles; drag a handle to move it alone; drag a segment to bend it", Icon: Spline },
  { id: "pointReduce", group: "pen", name: "Point Reduce Brush", hint: "brush over points to remove the ones the shape doesn't need; corners and extrema stay. [ and ] change the size; set the tolerance above", Icon: Brush },
  { id: "smooth", group: "pen", name: "Smooth", hint: "brush along a path to even out its curves: bumps and small corners round off and spare points go. Brush again for more; [ and ] change the size, set the smoothness above", Icon: Waves },
  { id: "pencil", group: "pen", name: "Pencil", hint: "draw freehand; the stroke becomes smooth curves, sharp turns stay corners. End near the start to close it; start or end on the end of an open path to carry it on", Icon: Pencil },
  { id: "brush", group: "pen", name: "Brush", hint: "paint a filled shape at the brush size; overlapping shapes join it (hold Alt as you let go to keep it apart). [ and ] change the size", Icon: Paintbrush },
  { id: "width", group: "pen", name: "Width", hint: "drag across an open path to set the stroke width there; between width points it changes evenly. Alt+click a width point to remove it", Icon: UnfoldHorizontal },
  { id: "shapeBuilder", group: "shape", name: "Shape Builder", hint: "drag across the areas of overlapping shapes to join them; hold Alt to delete areas. Works on the selected shapes, or all of them", Icon: Combine },
  { id: "rectangle", group: "shape", name: "Rectangle", hint: "drag; Shift for a square, Alt from the center", Icon: Square },
  { id: "ellipse", group: "shape", name: "Ellipse", hint: "drag; Shift for a circle, Alt from the center", Icon: Circle },
  { id: "knife", group: "cut", name: "Knife", hint: "drag across shapes to cut them; Alt for a straight cut, Alt+Shift snaps to 45°", Icon: Slice },
  { id: "scissors", group: "cut", name: "Scissors", hint: "click a path to cut it there: a closed shape opens, an open path splits in two", Icon: Scissors },
  { id: "eraser", group: "cut", name: "Eraser", hint: "drag over a shape to erase that part; [ and ] change the size, Shift for a straight line", Icon: Eraser },
  { id: "freeTransform", group: "transform", name: "Free Transform", hint: "drag a handle to scale, outside a corner to rotate, Ctrl+edge to skew; Shift keeps proportions, Alt from the center", Icon: Scaling },
  { id: "rotate", group: "transform", name: "Rotate", hint: "click to put the reference point (or drag its marker), drag to rotate around it, Alt+drag rotates a copy, Alt+click for an exact angle; Shift snaps to 45°", Icon: RotateCw },
  { id: "reflect", group: "transform", name: "Reflect", hint: "click to put the reference point (or drag its marker), drag to mirror across an axis through it, Alt+drag mirrors a copy, Alt+click to pick the axis; Shift snaps to 45°", Icon: FlipHorizontal2 },
  { id: "scale", group: "transform", name: "Scale", hint: "click to put the reference point (or drag its marker), drag to scale from it, Alt+click for exact percentages; Shift keeps proportions", Icon: Scale3d },
  { id: "measure", group: "view", name: "Measure", hint: "drag to read distance and angle; every crossing with the outline is marked, so a line across a stem reads its thickness. Shift snaps to 45°", Icon: Ruler },
  { id: "hand", group: "view", name: "Hand", hint: "drag to pan; hold Space in any tool", Icon: Hand },
  { id: "zoom", group: "view", name: "Zoom", hint: "click to zoom in, Alt+click to zoom out", Icon: ZoomIn },
];

/**
 * How the rail groups the tools: each slot is one button showing the last tool used from it, the others in a flyout.
 * `group` puts a separator between kinds of slots. Every tool in TOOLS is in exactly one slot.
 */
export const TOOL_SLOTS: { id: string; group: string; tools: Tool[] }[] = [
  { id: "selection", group: "select", tools: ["selection"] },
  { id: "direct", group: "select", tools: ["direct"] },
  { id: "pen", group: "draw", tools: ["pen", "addAnchor", "deleteAnchor", "anchorPoint"] },
  { id: "pencil", group: "draw", tools: ["pencil", "smooth", "pointReduce"] },
  { id: "brush", group: "draw", tools: ["brush"] },
  { id: "width", group: "draw", tools: ["width"] },
  { id: "shape", group: "shape", tools: ["rectangle", "ellipse"] },
  { id: "shapeBuilder", group: "shape", tools: ["shapeBuilder"] },
  { id: "cut", group: "cut", tools: ["eraser", "scissors", "knife"] },
  { id: "rotate", group: "transform", tools: ["rotate", "reflect"] },
  { id: "scale", group: "transform", tools: ["scale"] },
  { id: "freeTransform", group: "transform", tools: ["freeTransform"] },
  { id: "measure", group: "view", tools: ["measure"] },
  { id: "hand", group: "view", tools: ["hand"] },
  { id: "zoom", group: "view", tools: ["zoom"] },
];

export const PATHFINDER_ICONS: Partial<Record<PathOp, LucideIcon>> = {
  unite: SquaresUnite,
  minusFront: SquaresSubtract,
  intersect: SquaresIntersect,
  exclude: SquaresExclude,
};

export const ALIGN_BUTTONS: { edge: AlignEdge; name: string; Icon: LucideIcon }[] = [
  { edge: "left", name: "Align left", Icon: AlignStartVertical },
  { edge: "hcenter", name: "Align centers horizontally", Icon: AlignCenterVertical },
  { edge: "right", name: "Align right", Icon: AlignEndVertical },
  { edge: "top", name: "Align top", Icon: AlignStartHorizontal },
  { edge: "vcenter", name: "Align centers vertically", Icon: AlignCenterHorizontal },
  { edge: "bottom", name: "Align bottom", Icon: AlignEndHorizontal },
];
