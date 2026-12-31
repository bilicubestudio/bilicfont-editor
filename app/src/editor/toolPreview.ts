// The preview cards that open when the pointer rests on a tool in the glyph editor's tool rail: what each tool does in
// a sentence or two, when a card opens, and where it goes so it stays inside the window.
import type { ToolId } from "./keymap";

/** How long the pointer rests on a tool before its card opens. */
export const PREVIEW_DELAY_MS = 650;
/** After a card closes, the next tool's card opens at once if the pointer reaches it within this time. */
export const PREVIEW_GRACE_MS = 400;
/** Card size in CSS pixels; the stylesheet uses the same width. */
export const PREVIEW_CARD = { width: 248, height: 214 };
/** Room kept between the card and the window edge, and between the card and the tool it belongs to. */
const MARGIN = 8;
const GAP = 8;

/** One or two short sentences per tool, for its preview card. */
export const TOOL_PREVIEW_TEXT: Record<ToolId, string> = {
  selection: "Select and move whole contours. Hold Alt as you drag to duplicate them.",
  direct: "Select and move single points, handles and segments to reshape a path.",
  pen: "Draw paths point by point: click for a corner, drag for a curve.",
  addAnchor: "Click a segment to add a point there without changing the shape.",
  deleteAnchor: "Click a point to remove it; the curve is refitted around the gap.",
  anchorPoint: "Turn corners into smooth points and back, or drag a segment to bend it.",
  pointReduce: "Brush over a path to remove the points its shape doesn't need. Corners and extrema stay.",
  smooth: "Brush along a path to even out bumps and small corners.",
  pencil: "Draw freehand. The stroke becomes smooth curves; sharp turns stay corners.",
  brush: "Paint a filled shape at the brush size. Overlapping shapes join it.",
  width: "Drag across an open path to set its stroke width at that spot.",
  shapeBuilder: "Drag across overlapping shapes to join their areas. Hold Alt to delete areas instead.",
  rectangle: "Drag to draw a rectangle. Shift makes a square, Alt draws from the center.",
  ellipse: "Drag to draw an ellipse. Shift makes a circle, Alt draws from the center.",
  knife: "Drag across shapes to cut them apart along the line you draw.",
  scissors: "Click a path to cut it there: a closed shape opens, an open path splits in two.",
  eraser: "Drag over a shape to erase that part of it.",
  freeTransform: "Drag the handles to scale, rotate or skew the selection.",
  rotate: "Set a reference point, then drag to turn the selection around it.",
  reflect: "Set a reference point, then drag to mirror the selection across an axis through it.",
  scale: "Set a reference point, then drag to scale the selection from it.",
  measure: "Drag to read distance and angle. Every crossing with the outline is marked, so a stem reads its thickness.",
  hand: "Drag to move the view. Hold Space to pan in any tool.",
  zoom: "Click to zoom in, Alt+click to zoom out.",
};

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where a preview card of `card` size goes for a tool button at `anchor`, inside a `view` of the window's size:
 * to the right of the button, its top level with the button's, moved up to stay in the window; on the left of the
 * button when the right side has no room; and never past the window's top or left edge.
 */
export function placePreviewCard(
  anchor: Rect,
  card: { width: number; height: number } = PREVIEW_CARD,
  view: { width: number; height: number },
): { x: number; y: number } {
  let x = anchor.right + GAP;
  if (x + card.width > view.width - MARGIN) {
    const left = anchor.left - GAP - card.width;
    x = left >= MARGIN ? left : view.width - MARGIN - card.width;
  }
  const y = Math.min(anchor.top, view.height - MARGIN - card.height);
  return { x: Math.max(MARGIN, Math.round(x)), y: Math.max(MARGIN, Math.round(y)) };
}
