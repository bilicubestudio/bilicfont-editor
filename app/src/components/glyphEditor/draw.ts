// Paints the glyph editor's canvas: background image, grid, metrics, guides, outlines, points and handles,
// tool feedback, snapping hints and rulers. A pure function of the editor's state, called after every render.
import { sampleRatios, sampleSize, sampleSqueeze } from "./sampleFit";
import type { Contour, GlyphBackground, GlyphData, Guide, GuideScope } from "../../engine";
import type { MasterOutline } from "../../masterOverlay";
import type { StackLayer } from "./colorStack";
import type { OpenDoc } from "../../store";
import { curvatureComb, cubicSegments, tunniLine } from "../../editor/curves";
import {
  constrain45,
  ellipseContour, isOn, key, lineCrossings, outlineBounds, rectangleContour, selectedContours, selectionBounds, shapeBox,
  fillOriented, traceContour, type PenState, type PointKey,
} from "../../editor/geometry";
import { BOX_HANDLES, boxCenter, handlePoint, transformReadout } from "../../editor/transform";
import { WIDTH_HANDLE_HALF, widthHandleAt } from "../../editor/widthHandle";
import { CORNER_WIDGET_OFFSET, cornerWidgets, widgetAnchor } from "../../editor/corners";
import { widthMarks } from "../../editor/widthStroke";
import { fills, isPlain, isSkeleton } from "../../editor/stroke";
import { almostLevel, inflections, missingExtrema, pointInfo, pointNumbers, pointsAtExtrema, type QaFlags } from "../../editor/qa";
import type { PointSnap } from "../../editor/snap";

/**
 * On-canvas point markers, in CSS pixels: anchors one size (selected ones a little bigger), handles smaller; points
 * closer than POINT_GAP are drawn once.
 */
const POINT_SIZE = 6;
const PICKED_SIZE = 7;
const HANDLE_R = 3;
const POINT_GAP = 3;
import { RULER, RULER_STEPS, TRANSFORM_TOOLS, css, type Drag, type Pt, type Tool, type View } from "./shared";

type Summary = OpenDoc["summary"];

export interface DrawState {
  /** Isolation mode: the group whose shapes can be picked; the others are dimmed behind a veil. */
  isolated?: string | null;
  size: { w: number; h: number };
  view: View | null;
  tool: Tool;
  drag: Drag | null;
  cursor: Pt | null;
  contours: Contour[];
  width: number;
  sel: Set<PointKey>;
  pen: PenState;
  data: GlyphData | null;
  bg: GlyphBackground | null;
  bgImg: HTMLImageElement | null;
  gridOn: boolean;
  gridStep: number;
  shift: { dx: number; dy: number } | null;
  /** Shift held: the pen preview snaps to 45° steps like the click will. */
  shiftDown: boolean;
  snapLine: { x: number | null; y: number | null; point?: PointSnap } | null;
  ascent: Summary["ascent"];
  descent: Summary["descent"];
  unitsPerEm: Summary["unitsPerEm"];
  xHeight: Summary["xHeight"];
  capHeight: Summary["capHeight"];
  altDown: boolean;
  spaceDown: boolean;
  selComp: number | null;
  selAnchor: number | null;
  otherLayerContours: Contour[];
  /** Other masters of the family, drawn thin behind the outline, with lines to the points that interpolate. */
  masterOutlines: MasterOutline[];
  /** The layers of a colour glyph, bottom to top: the others filled in their colour behind the outline. */
  colorStack?: StackLayer[];
  /** Preview shows a colour glyph in colour: its layers in the stack's order, the open one among them. */
  colorPreview?: boolean;
  /** The glyph's character to outline faintly behind the outline as a size guide, or null for none. */
  sample?: string | null;
  measure: { a: Pt; b: Pt } | null;
  /** The linear part of the transform being dragged, for the readout beside the cursor. */
  liveTransform: [number, number, number, number] | null;
  hover: { sx: number; sy: number } | null;
  /** Direct Selection: the contour under the pointer, whose points show as on a picked one (-1: none). */
  hoverContour: number;
  /** The contour under the pointer with either selection tool (Tunni lines show on it). */
  pointerContour: number;
  eraserSize: number;
  brushSize: number;
  reduceSize: number;
  builder: { picked: number[]; regions: Contour[][] } | null;
  /** Alt was held when the Shape Builder drag started. */
  builderRemove: boolean;
  tunniOn: boolean;
  /** Off: handles are neither drawn nor picked (Handles in the editor bar). */
  handlesShown: boolean;
  /** The stroke on open paths, as outlines, drawn under them. */
  strokePreview: Contour[];
  /** The stroke width from the editor bar: what ends without a width point get. */
  strokeWidth: number;
  /** The Selection tool's bounding box with handles is shown. */
  boxOn?: boolean;
  combOn: boolean;
  combScale: number;
  /** Hints → Show hints: the glyph's stem hints as bands. */
  hintsOn: boolean;
  /** View → Show: the QA marks (M19.5). */
  qa?: QaFlags;
  /** Preview: the glyph solid in ink, metrics faint, no points, handles or other editing marks. */
  preview: boolean;
  refPoint: Pt | null;
  guides: Record<GuideScope, Guide[]>;
  regionAt: (sx: number, sy: number) => number | null;
  regionsAlong: (points: Pt[]) => number[];
}

export function drawGlyphCanvas(canvas: HTMLCanvasElement | null, s: DrawState) {
  const {
    size, view, tool, drag, cursor, contours, width, sel, pen, data, bg, bgImg, gridOn, gridStep, shift, shiftDown, snapLine, ascent, descent, unitsPerEm, xHeight, capHeight, altDown, spaceDown, selComp, selAnchor, otherLayerContours, masterOutlines, measure, hover, eraserSize, brushSize, reduceSize, builder, builderRemove, tunniOn, combOn, combScale, refPoint, guides, regionAt, regionsAlong, boxOn, liveTransform
  } = s;
  if (!canvas || !view || !size.w) return;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(size.w * dpr) || canvas.height !== Math.round(size.h * dpr)) {
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
  }
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const c = {
    canvas: css("--canvas"), ink: css("--ink"), muted: css("--muted"), faint: css("--faint"),
    hair: css("--hair"), rule: css("--rule"), select: css("--select"), fill: css("--glyph-fill"), guide: css("--guideline"), metric: css("--metric"), baseline: css("--baseline"), path: css("--path"), strokeEdge: css("--stroke-edge"), advance: css("--advance"), widthHandle: css("--width-handle"), zone: css("--zone"), chrome: css("--chrome"),
    ref: css("--reference"), danger: css("--error-ink"), hintBand: css("--hint-band"), hintEdge: css("--hint-edge"),
  };
  const { scale, ox, oy } = view;
  const X = (x: number) => ox + x * scale;
  const Y = (y: number) => oy - y * scale;
  // A colour layer's fill: its colour, or its gradient laid out in font units (null stops: the text colour).
  const layerFill = (l: StackLayer): string | CanvasGradient => {
    const p = l.paint;
    if (!p) return l.color ?? c.ink;
    const g =
      p.type === "linear"
        ? ctx.createLinearGradient(X(p.start[0]), Y(p.start[1]), X(p.end[0]), Y(p.end[1]))
        : ctx.createRadialGradient(X(p.center[0]), Y(p.center[1]), 0, X(p.center[0]), Y(p.center[1]), p.radius * scale);
    p.stops.forEach((st) => g.addColorStop(st.offset, st.color ?? c.ink));
    return g;
  };
  const tx = (x: number, y: number): [number, number] => [X(x), Y(y)];

  ctx.fillStyle = c.canvas;
  ctx.fillRect(0, 0, size.w, size.h);

  // Preview: faint metrics and advance width, and the glyph filled solid as it sets in text.
  if (s.preview) {
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.hair;
    ctx.beginPath();
    for (const v of [ascent, capHeight, xHeight, 0, -descent]) {
      if (v == null) continue;
      const y = Math.round(Y(v)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(size.w, y);
    }
    for (const x of [0, width]) {
      const sx = Math.round(X(x)) + 0.5;
      ctx.moveTo(sx, Y(ascent + unitsPerEm * 0.1));
      ctx.lineTo(sx, Y(-descent - unitsPerEm * 0.1));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    const own = () => {
      ctx.beginPath();
      (data?.componentParts ?? []).forEach((part) => part.forEach((ct) => traceContour(ctx, ct, tx)));
      s.strokePreview.forEach((ct) => traceContour(ctx, ct, tx));
      fillOriented(contours.filter(fills)).forEach((ct) => traceContour(ctx, ct, tx));
    };
    if (s.colorPreview && s.colorStack?.length) {
      // A colour glyph as it sets in colour: every layer in order, the open one from the editor's outline. The
      // colour glyph's own outline is only its plain fallback, so with its layers shown it is left out.
      s.colorStack.forEach((l) => {
        if (l.current) own();
        else {
          ctx.beginPath();
          l.contours.forEach((ct) => traceContour(ctx, ct, tx));
        }
        ctx.fillStyle = layerFill(l);
        ctx.fill("nonzero");
      });
    } else {
      own();
      ctx.fillStyle = c.ink;
      ctx.fill("nonzero");
    }
    drawRulers();
    return;
  }

  if (bg && bgImg && bgImg.height) {
    ctx.globalAlpha = bg.opacity;
    ctx.drawImage(bgImg, X(bg.x), Y(bg.y + bg.height), (bgImg.width / bgImg.height) * bg.height * scale, bg.height * scale);
    ctx.globalAlpha = 1;
  }
  // Grid: faint lines once they are at least 6 px apart; every fifth line a little stronger.
  if (gridOn && gridStep * scale >= 6) {
    const x0 = Math.ceil((0 - ox) / scale / gridStep), x1 = Math.floor((size.w - ox) / scale / gridStep);
    const y0 = Math.ceil((oy - size.h) / scale / gridStep), y1 = Math.floor(oy / scale / gridStep);
    for (const major of [false, true]) {
      ctx.strokeStyle = c.hair;
      ctx.globalAlpha = major ? 0.55 : 0.25;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = x0; i <= x1; i++) {
        if ((i % 5 === 0) !== major) continue;
        const x = Math.round(X(i * gridStep)) + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size.h);
      }
      for (let j = y0; j <= y1; j++) {
        if ((j % 5 === 0) !== major) continue;
        const y = Math.round(Y(j * gridStep)) + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(size.w, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  ctx.font = "10.5px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";
  ctx.textBaseline = "bottom";

  // Vertical metrics, top to bottom. Each has an overshoot zone on its outer side, where round letters reach past
  // the line (1.6% of the em, as in common font editors); the baseline is the strongest line.
  const metrics: [string, number | null, 1 | -1][] = [
    ["Ascender", ascent, 1], ["Cap height", capHeight, 1], ["x-height", xHeight, 1], ["Baseline", 0, -1], ["Descender", -descent, -1],
  ];
  const zone = Math.round(unitsPerEm * 0.016);
  ctx.fillStyle = c.zone;
  for (const [, v, side] of metrics) {
    if (v == null || !zone) continue;
    const a = Y(v), b = Y(v + side * zone);
    ctx.fillRect(0, Math.min(a, b), size.w, Math.abs(b - a));
  }
  // PostScript stem hints (Hints → Show hints), under the metric lines and the outline: each stem a band between its
  // two edges, horizontal stems across, vertical ones up and down. A ghost hint marks a single edge, drawn dashed:
  // width -21 is a bottom edge at start + width, width -20 a top edge at start.
  if (s.hintsOn && data?.hints && !s.preview) {
    const top = Y(ascent + unitsPerEm * 0.1), bottom = Y(-descent - unitsPerEm * 0.1);
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.hintEdge;
    for (const [start, w] of data.hints.h) {
      if (w === -20 || w === -21) {
        const y = Math.round(Y(w === -21 ? start + w : start)) + 0.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size.w, y);
        ctx.stroke();
        ctx.setLineDash([]);
        continue;
      }
      const a = Math.round(Y(start)) + 0.5, b = Math.round(Y(start + w)) + 0.5;
      ctx.fillStyle = c.hintBand;
      ctx.fillRect(0, Math.min(a, b), size.w, Math.abs(b - a));
      ctx.beginPath();
      for (const y of [a, b]) {
        ctx.moveTo(0, y);
        ctx.lineTo(size.w, y);
      }
      ctx.stroke();
    }
    for (const [start, w] of data.hints.v) {
      const a = Math.round(X(start)) + 0.5, b = Math.round(X(start + w)) + 0.5;
      ctx.fillStyle = c.hintBand;
      ctx.fillRect(Math.min(a, b), top, Math.abs(b - a), bottom - top);
      ctx.beginPath();
      for (const x of [a, b]) {
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
      }
      ctx.stroke();
    }
    // Diagonal stems: a band between the two slanted edges, each a line through its point along the unit vector.
    const reach = unitsPerEm * 3;
    for (const [lx, ly, rx, ry, ux, uy] of data.hints.d ?? []) {
      const edge = (x: number, y: number) =>
        [[X(x - ux * reach), Y(y - uy * reach)], [X(x + ux * reach), Y(y + uy * reach)]] as const;
      const [l0, l1] = edge(lx, ly), [r0, r1] = edge(rx, ry);
      ctx.fillStyle = c.hintBand;
      ctx.beginPath();
      ctx.moveTo(l0[0], l0[1]);
      ctx.lineTo(l1[0], l1[1]);
      ctx.lineTo(r1[0], r1[1]);
      ctx.lineTo(r0[0], r0[1]);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(l0[0], l0[1]);
      ctx.lineTo(l1[0], l1[1]);
      ctx.moveTo(r0[0], r0[1]);
      ctx.lineTo(r1[0], r1[1]);
      ctx.stroke();
    }
  }
  ctx.lineWidth = 1;
  let lastLabel = -Infinity;
  for (const [label, v] of metrics) {
    if (v == null) continue;
    const y = Math.round(Y(v)) + 0.5;
    ctx.strokeStyle = v === 0 ? c.baseline : c.metric;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size.w, y);
    ctx.stroke();
    // Name above the line, its value after it; a label too close to the one above goes under its line.
    const below = y - 13 < lastLabel;
    ctx.textBaseline = below ? "top" : "bottom";
    const ty = below ? y + 2 : y - 2;
    ctx.fillStyle = c.muted;
    ctx.fillText(label, RULER + 6, ty);
    ctx.fillStyle = c.faint;
    ctx.fillText(String(v), RULER + 10 + ctx.measureText(label).width, ty);
    lastLabel = below ? y + 13 : y;
  }
  ctx.textBaseline = "bottom";
  // Advance width.
  for (const x of [0, width]) {
    const sx = Math.round(X(x)) + 0.5;
    ctx.strokeStyle = drag?.kind === "width" && x === width ? c.select : c.advance;
    ctx.beginPath();
    ctx.moveTo(sx, Y(ascent + unitsPerEm * 0.1));
    ctx.lineTo(sx, Y(-descent - unitsPerEm * 0.1));
    ctx.stroke();
  }
  // Its handle: the only place the width line can be dragged from.
  {
    const h = widthHandleAt(view, width, descent, unitsPerEm);
    const s = WIDTH_HANDLE_HALF;
    const x = Math.round(h.x) + 0.5;
    const y = Math.round(h.y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s, y);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s, y);
    ctx.closePath();
    // Solid amber with a ring of the canvas colour, so it stands out on either theme; blue while dragged.
    ctx.lineWidth = 2;
    ctx.strokeStyle = c.canvas;
    ctx.stroke();
    ctx.fillStyle = drag?.kind === "width" ? c.select : c.widthHandle;
    ctx.fill();
    ctx.lineWidth = 1;
  }

  // Sample letter: the character in a system font, outlined in thin grey with no fill, so it reads as a guide and
  // never as part of the translucent shape. Sized so its capitals meet the cap height and its lowercase the x-height.
  if (s.sample && !s.preview) {
    ctx.save();
    const family = "system-ui, sans-serif";
    const size = sampleSize(s.sample, { ascent, xHeight: s.xHeight, capHeight: s.capHeight }, sampleRatios(ctx, family));
    ctx.font = `${size * scale}px ${family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.lineWidth = 1;
    ctx.lineJoin = "round";
    ctx.strokeStyle = css("--placeholder");
    const m = ctx.measureText(s.sample);
    const fit = sampleSqueeze(width * scale, m.width, m.actualBoundingBoxLeft, m.actualBoundingBoxRight);
    ctx.translate(X(width / 2), Y(0));
    ctx.scale(fit.sx, 1);
    ctx.lineWidth = 1 / Math.sqrt(fit.sx);  // narrowing thins the upright strokes: keep the outline near a hairline
    ctx.strokeText(s.sample, fit.dx, 0);
    ctx.restore();
  }

  // The colour glyph's other layers, each filled in its palette colour (the text colour when it has none), faint
  // while drawing so the layer being edited stays the clear one.
  if (s.colorStack?.length) {
    ctx.save();
    ctx.globalAlpha = s.preview ? 1 : 0.4;
    s.colorStack.forEach((l) => {
      if (l.current) return;
      ctx.beginPath();
      l.contours.forEach((ct) => traceContour(ctx, ct, tx));
      ctx.fillStyle = layerFill(l);
      ctx.fill("nonzero");
    });
    ctx.restore();
  }

  // View → Show → Outline before dragging: the outline as it was when the drag started, thin and dashed.
  const dragBase = drag && "base" in drag && Array.isArray(drag.base) && ("moved" in drag ? drag.moved : true) ? drag.base : null;
  if (s.qa?.dragOutline && dragBase && !s.preview) {
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    dragBase.forEach((ct) => traceContour(ctx, ct, tx));
    ctx.stroke();
    ctx.restore();
  }

  // Other layers (reference) and components.
  if (otherLayerContours.length) {
    ctx.beginPath();
    otherLayerContours.forEach((ct) => traceContour(ctx, ct, tx));
    ctx.strokeStyle = c.ref;
    ctx.stroke();
  }
  // Other masters: dashed, in the reference colour when they interpolate with this outline, orange when they do not;
  // a faint line from each point to where it sits in that master.
  masterOutlines.forEach((m) => {
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    m.contours.forEach((ct) => traceContour(ctx, ct, tx));
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = m.links ? c.muted : "#c26a00";
    ctx.stroke();
    ctx.restore();
    if (m.links) {
      ctx.beginPath();
      m.links.forEach(([a, b]) => {
        const [ax, ay] = tx(a.x, a.y);
        const [bx, by] = tx(b.x, b.y);
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      });
      ctx.save();
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = c.muted;
      ctx.stroke();
      ctx.restore();
    }
  });
  // Components, each on its own so one can be selected and dragged.
  (data?.componentParts ?? []).forEach((part, pi) => {
    const moving = drag?.kind === "component" && drag.index === pi && shift;
    const ptx = moving ? (x: number, y: number) => tx(x + shift.dx, y + shift.dy) : tx;
    ctx.beginPath();
    part.forEach((ct) => traceContour(ctx, ct, ptx));
    ctx.fillStyle = c.ref;
    ctx.fill("nonzero");
    if (selComp === pi) {
      ctx.strokeStyle = c.select;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  });

  // The stroke the editor bar sets, on open paths: a lighter fill, so the path itself still reads as the thing edited.
  if (s.strokePreview.length) {
    ctx.beginPath();
    s.strokePreview.forEach((ct) => traceContour(ctx, ct, tx));
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = c.fill;
    ctx.fill("nonzero");
    ctx.globalAlpha = 1;
    ctx.strokeStyle = c.strokeEdge;
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  // The outline: closed shapes are filled, and so is a plain open path (drawn in Shape mode), as if closed, while it
  // stays open. A stroked open path shows as a line over its stroke; a stroke skeleton is drawn dashed.
  ctx.beginPath();
  fillOriented(contours.filter((ct) => fills(ct) || isPlain(ct))).forEach((ct) => traceContour(ctx, ct, tx));
  ctx.fillStyle = c.fill;
  ctx.fill("nonzero");
  ctx.beginPath();
  contours.forEach((ct) => !isSkeleton(ct) && traceContour(ctx, ct, tx));
  ctx.strokeStyle = c.path;
  ctx.lineWidth = 1.25;
  ctx.stroke();
  if (contours.some(isSkeleton)) {
    ctx.beginPath();
    contours.forEach((ct) => isSkeleton(ct) && traceContour(ctx, ct, tx));
    ctx.setLineDash([6, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (s.isolated) {
    // Isolation mode, as in Illustrator: what is outside the group fades behind a veil of the canvas colour.
    const outside = contours.filter((ct) => ct.group !== s.isolated);
    ctx.beginPath();
    outside.forEach((ct) => traceContour(ctx, ct, tx));
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = c.canvas;
    ctx.fill("nonzero");
    ctx.strokeStyle = c.canvas;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }

  // Sidebearings under the descender.
  const b = outlineBounds([...contours, ...(data?.componentContours ?? [])]);
  if (b) {
    ctx.fillStyle = c.muted;
    const y = Y(-descent) + 16;
    ctx.textAlign = "left";
    ctx.fillText(`${Math.round(b[0])}`, X(0) + 4, y);
    ctx.textAlign = "right";
    ctx.fillText(`${Math.round(width - b[2])}`, X(width) - 4, y);
  }
  ctx.textAlign = "center";
  ctx.fillStyle = c.muted;
  ctx.fillText(`${width}`, X(width / 2), Y(-descent) + 16);
  ctx.textAlign = "left";

  // Pen preview.
  const active = contours[pen.contour];
  if (tool === "pen" && active && !active.closed && cursor && !drag) {
    const last = active.points[active.points.length - 1];
    const to = shiftDown ? constrain45(last.x, last.y, cursor.x, cursor.y) : cursor;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(last.x), Y(last.y));
    if (pen.out) ctx.bezierCurveTo(X(pen.out.x), Y(pen.out.y), X(to.x), Y(to.y), X(to.x), Y(to.y));
    else ctx.lineTo(X(to.x), Y(to.y));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Anchors: a small diamond with the name beside it.
  if (data?.anchors.length && (tool === "selection" || tool === "direct" || selAnchor !== null)) {
    ctx.font = "11px system-ui, sans-serif";
    data.anchors.forEach((a, ai) => {
      const moving = drag?.kind === "glyphAnchor" && drag.index === ai && shift;
      const ax = X(a.x + (moving ? shift.dx : 0));
      const ay = Y(a.y + (moving ? shift.dy : 0));
      ctx.beginPath();
      ctx.moveTo(ax, ay - 5);
      ctx.lineTo(ax + 5, ay);
      ctx.lineTo(ax, ay + 5);
      ctx.lineTo(ax - 5, ay);
      ctx.closePath();
      ctx.fillStyle = selAnchor === ai ? c.select : c.canvas;
      ctx.fill();
      ctx.strokeStyle = c.guide;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = c.guide;
      ctx.fillText(a.type === "mark" ? `_${a.name}` : a.name, ax + 8, ay - 6);
    });
    ctx.lineWidth = 1;
  }

  // Curvature comb: teeth outward from each curve, as long as its curvature; their tips joined by a line.
  if (combOn) {
    const gain = 4000 * combScale; // font units squared: a 100-unit radius gives 40-unit teeth at scale 1
    contours.forEach((ct) => {
      for (const teeth of curvatureComb(ct, gain)) {
        ctx.fillStyle = c.select;
        ctx.globalAlpha = 0.08;
        ctx.beginPath();
        teeth.forEach((t, i) => (i ? ctx.lineTo(X(t.tip.x), Y(t.tip.y)) : ctx.moveTo(X(t.tip.x), Y(t.tip.y))));
        for (let i = teeth.length - 1; i >= 0; i--) ctx.lineTo(X(teeth[i].base.x), Y(teeth[i].base.y));
        ctx.fill();
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = c.select;
        ctx.lineWidth = 1;
        ctx.beginPath();
        teeth.forEach((t) => {
          ctx.moveTo(X(t.base.x), Y(t.base.y));
          ctx.lineTo(X(t.tip.x), Y(t.tip.y));
        });
        ctx.stroke();
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        teeth.forEach((t, i) => (i ? ctx.lineTo(X(t.tip.x), Y(t.tip.y)) : ctx.moveTo(X(t.tip.x), Y(t.tip.y))));
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    });
  }

  const st = s;
  // Tunni lines: handle tip to handle tip, dashed, with a grip at the middle; faint lines to the Tunni point. They show
  // with the handles hidden too: the line itself shows where the handle tips are.
  if (tunniOn && (tool === "selection" || tool === "direct")) {
    ctx.lineWidth = 1;
    contours.forEach((ct, ci) => {
      // Like the points, only on picked contours (and the one under the pointer).
      if (ci !== st.pointerContour && !ct.points.some((_, pi) => sel.has(key(ci, pi)))) return;
      for (const s of cubicSegments(ct)) {
        const t = tunniLine(ct, s);
        if (!t) continue;
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = c.guide;
        ctx.beginPath();
        ctx.moveTo(X(t.a.x), Y(t.a.y));
        ctx.lineTo(X(t.b.x), Y(t.b.y));
        ctx.stroke();
        ctx.setLineDash([1, 3]);
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.moveTo(X(t.a.x), Y(t.a.y));
        ctx.lineTo(X(t.x.x), Y(t.x.y));
        ctx.lineTo(X(t.b.x), Y(t.b.y));
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.setLineDash([]);
        ctx.fillStyle = c.guide;
        ctx.fillRect(Math.round(X(t.mid.x)) - 2, Math.round(Y(t.mid.y)) - 2, 4, 4);
      }
    });
  }

  // Handles and points. With the selection tools, as in vector apps, only the picked contours (and with Direct
  // Selection the one under the pointer) show theirs; the rest show only their outline.
  ctx.lineWidth = 1;
  const pickTool = tool === "selection" || tool === "direct";
  contours.forEach((ct, ci) => {
    if (pickTool && ci !== s.hoverContour && !ct.points.some((_, pi) => sel.has(key(ci, pi)))) return;
    ct.points.forEach((p, pi) => {
      if (isOn(p) || !s.handlesShown) return;
      const n = ct.points.length;
      for (const d of [-1, 1]) {
        const j = ct.closed ? (pi + d + n) % n : pi + d;
        const q = ct.points[j];
        if (q && isOn(q)) {
          ctx.strokeStyle = c.faint;
          ctx.beginPath();
          ctx.moveTo(X(p.x), Y(p.y));
          ctx.lineTo(X(q.x), Y(q.y));
          ctx.stroke();
        }
      }
    });
    // Flat markers: corners square, smooth points round, in ink; selected ones blue and a little bigger; handles
    // smaller and grey. A thin ring of the canvas colour keeps an anchor apart from the outline it sits on.
    // Zoomed out, a point that would sit on top of the last one drawn is left out (unless it is selected).
    const picked = ct.points.some((_, pi) => sel.has(key(ci, pi)));
    let lastX = Infinity;
    let lastY = Infinity;
    ct.points.forEach((p, pi) => {
      if (!isOn(p) && !s.handlesShown) return;
      const selected = sel.has(key(ci, pi));
      const x = X(p.x);
      const y = Y(p.y);
      if (!selected && Math.hypot(x - lastX, y - lastY) < POINT_GAP) return;
      if (isOn(p)) [lastX, lastY] = [x, y];
      ctx.fillStyle = selected ? c.select : isOn(p) ? c.ink : c.muted;
      const size = selected ? PICKED_SIZE : POINT_SIZE;
      ctx.beginPath();
      if (!isOn(p)) ctx.arc(x, y, selected ? HANDLE_R + 1 : HANDLE_R, 0, Math.PI * 2);
      else if (p.smooth) ctx.arc(x, y, size / 2 + 0.25, 0, Math.PI * 2);
      else ctx.rect(Math.round(x) - size / 2, Math.round(y) - size / 2, size, size);
      if (isOn(p)) {
        ctx.strokeStyle = c.canvas;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineWidth = 1;
      }
      ctx.fill();
    });
    // Where a picked contour starts, and which way it runs: a small arrow beside its first point, off to one side so
    // it doesn't hide under the outline.
    const first = ct.points[0];
    const next = ct.points.find((q, i) => i > 0 && (q.x !== first?.x || q.y !== first?.y));
    if (picked && first && isOn(first) && next && ct.points.length > 1) {
      const [x, y] = [X(first.x), Y(first.y)];
      const len = Math.hypot(X(next.x) - x, Y(next.y) - y) || 1;
      const [ux, uy] = [(X(next.x) - x) / len, (Y(next.y) - y) / len];
      const [ox, oy] = [x - uy * 7, y + ux * 7];
      const [tx, ty] = [ox + ux * 8, oy + uy * 8];
      ctx.strokeStyle = sel.has(key(ci, 0)) ? c.select : c.muted;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox - ux * 2, oy - uy * 2);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(tx + ux * 3, ty + uy * 3);
      ctx.lineTo(tx - uy * 2.5, ty + ux * 2.5);
      ctx.lineTo(tx + uy * 2.5, ty - ux * 2.5);
      ctx.closePath();
      ctx.fill();
    }
  });

  if (s.qa && !s.preview) drawQa(ctx, s, s.qa, X, Y);

  // Names (Path → Name point / Name contour): a point's name beside it wherever its points show; a contour's name
  // by its first point always, so a named part can be found at a glance.
  ctx.font = "10.5px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";
  ctx.textBaseline = "middle";
  contours.forEach((ct, ci) => {
    const first = ct.points[0];
    if (ct.name && first) {
      ctx.fillStyle = c.muted;
      ctx.textAlign = "left";
      ctx.fillText(ct.name, Math.round(X(first.x)) + 8, Math.round(Y(first.y)) + 12);
    }
    if (pickTool && ci !== s.hoverContour && !ct.points.some((_, pi) => sel.has(key(ci, pi)))) return;
    ct.points.forEach((p, pi) => {
      if (!p.name || (!isOn(p) && !s.handlesShown)) return;
      ctx.fillStyle = sel.has(key(ci, pi)) ? c.select : c.ink;
      ctx.textAlign = "left";
      ctx.fillText(p.name, Math.round(X(p.x)) + 7, Math.round(Y(p.y)) - 9);
    });
  });
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";

  // Width tool: a bar across the path at every anchor, as wide as the stroke there; set ones are solid.
  if (tool === "width") {
    ctx.lineWidth = 1;
    contours.forEach((ct) => {
      if (ct.closed || ct.points.length < 2) return;
      for (const m of widthMarks(ct, s.strokeWidth)) {
        const r = m.w / 2;
        const a = { x: X(m.at.x + m.n.x * r), y: Y(m.at.y + m.n.y * r) };
        const b = { x: X(m.at.x - m.n.x * r), y: Y(m.at.y - m.n.y * r) };
        ctx.strokeStyle = m.own ? c.select : c.muted;
        ctx.setLineDash(m.own ? [] : [3, 3]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const q of [a, b]) {
          ctx.beginPath();
          ctx.arc(q.x, q.y, 3, 0, Math.PI * 2);
          ctx.fillStyle = m.own ? c.select : c.canvas;
          ctx.fill();
          ctx.stroke();
        }
      }
    });
    if (drag?.kind === "strokeWidth" && hover) {
      ctx.fillStyle = c.select;
      ctx.fillText(`Width ${drag.w}`, hover.sx + 12, hover.sy - 8);
    }
  }

  // While scaling or rotating, the amount so far beside the cursor: percentages, or the angle.
  if (drag?.kind === "transform" && drag.moved && liveTransform && hover && (drag.op === "scale" || drag.op === "rotate")) {
    const label = transformReadout(drag.op, liveTransform);
    ctx.save();
    ctx.font = "11px system-ui, sans-serif";
    const w = ctx.measureText(label).width;
    const [lx, ly] = [hover.sx + 14, hover.sy + 22];
    ctx.fillStyle = c.select;
    ctx.beginPath();
    ctx.roundRect(lx - 4, ly - 12, w + 8, 16, 3);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(label, lx, ly);
    ctx.restore();
  }

  // Corner widgets (Direct Selection): drag one into its corner to round the selected corners.
  if (tool === "direct" && (!drag || drag.kind === "cornerRadius")) {
    if (drag?.kind === "cornerRadius") {
      if (hover) {
        ctx.fillStyle = c.select;
        ctx.fillText(`Radius ${drag.r}`, hover.sx + 12, hover.sy - 8);
      }
    } else if (sel.size) {
      ctx.lineWidth = 1;
      for (const w of cornerWidgets(contours, sel)) {
        const m = widgetAnchor(w);
        const x = X(m.x) + w.dir.x * CORNER_WIDGET_OFFSET;
        const y = Y(m.y) - w.dir.y * CORNER_WIDGET_OFFSET;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = c.canvas;
        ctx.fill();
        ctx.strokeStyle = c.select;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = c.select;
        ctx.fill();
      }
    }
  }

  // Shape being dragged out.
  if (drag?.kind === "shape") {
    const [x0, y0, x1, y1] = shapeBox(drag.fx, drag.fy, drag.ex, drag.ey, drag.square, drag.center);
    const preview = drag.shape === "rectangle" ? rectangleContour(x0, y0, x1, y1) : ellipseContour(x0, y0, x1, y1);
    ctx.beginPath();
    traceContour(ctx, preview, tx);
    ctx.fillStyle = c.fill;
    ctx.fill("nonzero");
    ctx.strokeStyle = c.select;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = c.muted;
    ctx.fillText(`${x1 - x0} × ${y1 - y0}`, X(x1) + 6, Y(y0) - 2);
  }

  // Bounding box of the contours picked with the Selection tool.
  if (tool === "selection" && sel.size) {
    const picked = [...selectedContours(sel)].map((ci) => contours[ci]).filter(Boolean);
    const bb = outlineBounds(picked);
    if (bb) {
      ctx.strokeStyle = c.select;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(X(bb[0])) + 0.5, Math.round(Y(bb[3])) + 0.5, Math.round((bb[2] - bb[0]) * scale), Math.round((bb[3] - bb[1]) * scale));
    }
  }

  // Free Transform box, or the reference point of Rotate, Reflect and Scale.
  const box = sel.size ? selectionBounds(contours, sel) : null;
  if (box && (TRANSFORM_TOOLS.has(tool) || boxOn)) {
    ctx.strokeStyle = c.select;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(X(box[0])) + 0.5, Math.round(Y(box[3])) + 0.5, Math.round((box[2] - box[0]) * scale), Math.round((box[3] - box[1]) * scale));
    if (tool === "freeTransform" || boxOn) {
      for (const h of BOX_HANDLES) {
        const p = handlePoint(box, h);
        ctx.fillStyle = c.canvas;
        ctx.fillRect(Math.round(X(p.x)) - 3.5, Math.round(Y(p.y)) - 3.5, 7, 7);
        ctx.strokeRect(Math.round(X(p.x)) - 3.5, Math.round(Y(p.y)) - 3.5, 7, 7);
      }
    } else {
      const o = drag?.kind === "transform" ? drag.origin : refPoint ?? boxCenter(box);
      const [x, y] = [Math.round(X(o.x)) + 0.5, Math.round(Y(o.y)) + 0.5];
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.moveTo(x - 9, y);
      ctx.lineTo(x + 9, y);
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x, y + 9);
      ctx.stroke();
    }
  }

  // Knife cut line, or the Eraser's brush and the path it has wiped.
  if (drag?.kind === "trail") {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    drag.points.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
    if (tool === "shapeBuilder") {
      ctx.strokeStyle = altDown || builderRemove ? c.danger : c.select;
      ctx.lineWidth = 1;
      ctx.stroke();
    } else if (tool === "eraser" || tool === "brush") {
      if (drag.points.length === 1) ctx.lineTo(X(drag.points[0].x) + 0.01, Y(drag.points[0].y));
      ctx.strokeStyle = tool === "brush" ? c.ink : c.select;
      ctx.globalAlpha = tool === "brush" ? 0.35 : 0.25;
      ctx.lineWidth = (tool === "brush" ? brushSize : eraserSize) * scale;
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      ctx.strokeStyle = c.select;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.lineCap = "butt";
    ctx.lineJoin = "miter";
  }
  // Shape Builder: every region outlined faintly; the one under the pointer, or those the drag crossed, filled.
  if (tool === "shapeBuilder" && builder && !spaceDown) {
    const lit = new Set<number>(drag?.kind === "trail" ? regionsAlong(drag.points) : []);
    if (drag?.kind !== "trail" && cursor) {
      const r = regionAt(X(cursor.x), Y(cursor.y));
      if (r !== null) lit.add(r);
    }
    builder.regions.forEach((region, ri) => {
      ctx.beginPath();
      region.forEach((ct) => traceContour(ctx, ct, tx));
      if (lit.has(ri)) {
        ctx.fillStyle = altDown || (drag?.kind === "trail" && builderRemove) ? c.danger : c.select;
        ctx.globalAlpha = 0.22;
        ctx.fill("nonzero");
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = c.select;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    });
  }
  // Brush circles follow the pointer on screen, so scrolling or zooming without moving the mouse keeps them under it.
  if ((tool === "eraser" || tool === "pointReduce" || tool === "smooth" || tool === "brush") && hover && !spaceDown) {
    ctx.strokeStyle = c.select;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const r = tool === "eraser" ? (eraserSize * scale) / 2 : tool === "brush" ? (brushSize * scale) / 2 : reduceSize / 2;
    ctx.arc(hover.sx, hover.sy, Math.max(2, r), 0, Math.PI * 2);
    ctx.stroke();
  }

  // Guides: glyph guides solid, font guides dashed; the one being dragged follows the pointer.
  const drawGuide = (g: Guide, dashed: boolean) => {
    const r = (g.angle * Math.PI) / 180;
    const [ux, uy] = [Math.cos(r), Math.sin(r)];
    const reach = (size.w + size.h) / scale;
    ctx.beginPath();
    ctx.moveTo(Math.round(X(g.x - ux * reach)) + 0.5, Math.round(Y(g.y - uy * reach)) + 0.5);
    ctx.lineTo(Math.round(X(g.x + ux * reach)) + 0.5, Math.round(Y(g.y + uy * reach)) + 0.5);
    ctx.setLineDash(dashed ? [6, 4] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  ctx.strokeStyle = c.guide;
  ctx.lineWidth = 1;
  for (const scope of ["glyph", "font"] as const) {
    guides[scope].forEach((g, i) => {
      if (drag?.kind === "guide" && drag.scope === scope && drag.index === i) return;
      drawGuide(g, scope === "font");
    });
  }
  if (drag?.kind === "guide") {
    drawGuide(drag.at, drag.index < 0 ? altDown : drag.scope === "font");
    const text = drag.at.angle === 0 ? `y ${drag.at.y}` : drag.at.angle === 90 ? `x ${drag.at.x}` : `${drag.at.x}, ${drag.at.y}`;
    ctx.fillStyle = c.guide;
    ctx.fillText(text, (hover?.sx ?? 0) + 10, (hover?.sy ?? 0) - 6);
  }

  // Measure: the line, a tick at every crossing with the outline, the length between crossings, and a readout.
  if (measure) {
    const { a, b } = measure;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const [ax, ay, bx, by] = [X(a.x), Y(a.y), X(b.x), Y(b.y)];
    const sl = Math.hypot(bx - ax, by - ay) || 1;
    const [nx, ny] = [-(by - ay) / sl, (bx - ax) / sl]; // screen normal
    const fmt = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? `${Math.round(v)}` : v.toFixed(1));
    const tag = (text: string, x: number, y: number) => {
      const w = ctx.measureText(text).width + 8;
      ctx.fillStyle = c.canvas;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(Math.round(x - w / 2), Math.round(y - 8), w, 15);
      ctx.globalAlpha = 1;
      ctx.fillStyle = c.select;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, Math.round(x), Math.round(y));
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
    };
    ctx.strokeStyle = c.select;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    const hits = len > 0 ? lineCrossings([...contours, ...(data?.componentContours ?? [])], a, b) : [];
    ctx.beginPath();
    for (const h of hits) {
      const [hx, hy] = [X(h.x), Y(h.y)];
      ctx.moveTo(hx - nx * 5, hy - ny * 5);
      ctx.lineTo(hx + nx * 5, hy + ny * 5);
    }
    ctx.stroke();
    for (let i = 1; i < hits.length; i++) {
      const [p, q] = [hits[i - 1], hits[i]];
      const gap = (q.t - p.t) * len;
      if ((q.t - p.t) * sl < 18) continue; // no room for a label
      tag(fmt(gap), (X(p.x) + X(q.x)) / 2 + nx * 12, (Y(p.y) + Y(q.y)) / 2 + ny * 12);
    }
    if (len > 0) {
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      const lines = [`Distance ${fmt(len)}`, `Angle ${fmt(angle)}°`, `dx ${fmt(b.x - a.x)}  dy ${fmt(b.y - a.y)}`];
      const w = Math.max(...lines.map((s) => ctx.measureText(s).width)) + 12;
      const bx0 = Math.min(bx + 12, size.w - w - 4);
      const by0 = Math.min(by + 12, size.h - 50);
      ctx.fillStyle = c.canvas;
      ctx.fillRect(Math.round(bx0), Math.round(by0), Math.round(w), 46);
      ctx.strokeStyle = c.hair;
      ctx.strokeRect(Math.round(bx0) + 0.5, Math.round(by0) + 0.5, Math.round(w), 46);
      ctx.fillStyle = c.ink;
      lines.forEach((s, i) => ctx.fillText(s, Math.round(bx0) + 6, Math.round(by0) + 15 + i * 14));
    }
  }

  // What a dragged point snapped to.
  // What a point snapped onto on the outline: a mark and its name beside it (Illustrator's smart guides).
  if (snapLine?.point && (drag || tool === "pen")) {
    const p = snapLine.point;
    const x = Math.round(X(p.x)) + 0.5;
    const y = Math.round(Y(p.y)) + 0.5;
    ctx.strokeStyle = c.guide;
    ctx.fillStyle = c.guide;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (p.kind === "anchor") ctx.rect(x - 5, y - 5, 10, 10);
    else if (p.kind === "intersection") {
      ctx.moveTo(x - 5, y - 5);
      ctx.lineTo(x + 5, y + 5);
      ctx.moveTo(x + 5, y - 5);
      ctx.lineTo(x - 5, y + 5);
    } else if (p.kind === "midpoint") {
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 5, y + 4);
      ctx.lineTo(x - 5, y + 4);
      ctx.closePath();
    } else ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.font = "11px system-ui, sans-serif";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(p.kind, x + 9, y - 8);
  }
  if (snapLine && drag) {
    ctx.strokeStyle = c.guide;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    if (snapLine.x != null) {
      const x = Math.round(X(snapLine.x)) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size.h);
    }
    if (snapLine.y != null) {
      const y = Math.round(Y(snapLine.y)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(size.w, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawRulers();

  // Rulers along the top and left, in font units.
  function drawRulers() {
    const step = RULER_STEPS.find((s) => s * scale >= 60) ?? RULER_STEPS[RULER_STEPS.length - 1];
    const minor = step / 5;
    ctx.fillStyle = c.chrome;
    ctx.fillRect(0, 0, size.w, RULER);
    ctx.fillRect(0, 0, RULER, size.h);
    ctx.strokeStyle = c.rule;
    ctx.beginPath();
    ctx.moveTo(0, RULER - 0.5);
    ctx.lineTo(size.w, RULER - 0.5);
    ctx.moveTo(RULER - 0.5, 0);
    ctx.lineTo(RULER - 0.5, size.h);
    for (let u = Math.ceil((RULER - ox) / scale / minor) * minor; X(u) < size.w; u += minor) {
      const x = Math.round(X(u)) + 0.5;
      const major = Math.abs(u / step - Math.round(u / step)) < 1e-6;
      ctx.moveTo(x, RULER - (major ? 8 : 4));
      ctx.lineTo(x, RULER);
    }
    for (let u = Math.floor((oy - RULER) / scale / minor) * minor; Y(u) < size.h; u -= minor) {
      const y = Math.round(Y(u)) + 0.5;
      const major = Math.abs(u / step - Math.round(u / step)) < 1e-6;
      ctx.moveTo(RULER - (major ? 8 : 4), y);
      ctx.lineTo(RULER, y);
    }
    ctx.stroke();
    ctx.fillStyle = c.faint;
    ctx.textBaseline = "top";
    for (let u = Math.ceil((RULER - ox) / scale / step) * step; X(u) < size.w; u += step) ctx.fillText(`${Math.round(u)}`, Math.round(X(u)) + 3, 2);
    ctx.save();
    ctx.rotate(-Math.PI / 2);
    for (let u = Math.floor((oy - RULER) / scale / step) * step; Y(u) < size.h; u -= step) ctx.fillText(`${Math.round(u)}`, -Math.round(Y(u)) + 3, 2);
    ctx.restore();
    ctx.textBaseline = "bottom";
    ctx.fillStyle = c.chrome;
    ctx.fillRect(0, 0, RULER, RULER);
  }

  if (drag?.kind === "marquee") {
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = c.select;
    ctx.strokeRect(
      Math.min(drag.sx, drag.ex) + 0.5, Math.min(drag.sy, drag.ey) + 0.5,
      Math.abs(drag.ex - drag.sx), Math.abs(drag.ey - drag.sy),
    );
    ctx.setLineDash([]);
  }
}

/** The QA marks (View → Show, M19.5), over the outline and its points. */
function drawQa(ctx: CanvasRenderingContext2D, s: DrawState, qa: QaFlags, X: (x: number) => number, Y: (y: number) => number) {
  const { contours, data, sel, hover } = s;
  const warn = css("--qa-warn");
  const good = css("--qa-extrema");
  const bend = css("--qa-inflection");
  const muted = css("--muted");
  const canvas = css("--canvas");
  const ink = css("--ink");
  ctx.save();
  ctx.lineWidth = 1;
  // Lines and handles a little off level or upright: a wide translucent band over them.
  if (qa.almostLevel) {
    ctx.strokeStyle = warn;
    ctx.globalAlpha = 0.45;
    for (const m of almostLevel(contours)) {
      ctx.lineWidth = m.handle ? 3 : 5;
      ctx.beginPath();
      ctx.moveTo(X(m.a.x), Y(m.a.y));
      ctx.lineTo(X(m.b.x), Y(m.b.y));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }
  if (qa.extrema) {
    // points at an extremum: a ring around them
    ctx.strokeStyle = good;
    ctx.lineWidth = 1.5;
    for (const { ci, pi } of pointsAtExtrema(contours)) {
      const p = contours[ci].points[pi];
      ctx.beginPath();
      ctx.arc(X(p.x), Y(p.y), 7, 0, Math.PI * 2);
      ctx.stroke();
    }
    // where a curve turns level or upright with no point there: a hollow diamond
    ctx.strokeStyle = warn;
    ctx.fillStyle = canvas;
    for (const m of missingExtrema(contours)) {
      const [x, y] = [X(m.x), Y(m.y)];
      ctx.beginPath();
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x + 5, y);
      ctx.lineTo(x, y + 5);
      ctx.lineTo(x - 5, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }
  if (qa.inflections) {
    ctx.strokeStyle = bend;
    ctx.lineWidth = 1.5;
    for (const m of inflections(contours)) {
      const [x, y] = [X(m.x), Y(m.y)];
      ctx.beginPath();
      ctx.moveTo(x - 4, y - 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.moveTo(x + 4, y - 4);
      ctx.lineTo(x - 4, y + 4);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }
  ctx.font = "10px 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";
  ctx.textBaseline = "middle";
  if (qa.pointNumbers) {
    // every number would crowd a zoomed-out glyph: skip those that would sit on the last one drawn
    ctx.textAlign = "right";
    let last = { x: Infinity, y: Infinity };
    // Every point is numbered, handles too (TrueType counts them), even where the handles aren't drawn: otherwise the
    // numbers seen would skip. A handle's number is grey, with a small dot where a hidden handle sits.
    const pickTool = s.tool === "selection" || s.tool === "direct";
    const drawn = (ci: number) =>
      s.handlesShown && (!pickTool || ci === s.hoverContour || contours[ci].points.some((_, pi) => sel.has(`${ci}:${pi}`)));
    for (const p of pointNumbers(contours)) {
      if (!p.on && !drawn(p.ci)) {
        ctx.fillStyle = muted;
        ctx.fillRect(Math.round(X(p.x)) - 1, Math.round(Y(p.y)) - 1, 2, 2);
      }
      const [x, y] = [X(p.x) - 6, Y(p.y) + 9];
      if (Math.hypot(x - last.x, y - last.y) < 12) continue;
      last = { x, y };
      ctx.fillStyle = p.on ? ink : muted;
      ctx.fillText(String(p.n), x, y);
    }
  }
  if (qa.componentNames && data) {
    ctx.textAlign = "left";
    data.componentParts.forEach((part, i) => {
      const name = data.components[i]?.glyph;
      if (!name) return;
      let [x0, y1] = [Infinity, -Infinity];
      for (const ct of part) for (const p of ct.points) [x0, y1] = [Math.min(x0, p.x), Math.max(y1, p.y)];
      if (!Number.isFinite(x0)) {
        const t = data.components[i].transform;
        [x0, y1] = [t[4] ?? 0, t[5] ?? 0];
      }
      ctx.fillStyle = muted;
      // A little in from the ink's left edge, which often sits on the left side-bearing line.
      ctx.fillText(name, Math.round(X(x0)) + 4, Math.round(Y(y1)) - 10);
    });
  }
  if (qa.pointInfo) {
    // the one selected point, else the point under the pointer
    let target: { ci: number; pi: number } | null = null;
    if (sel.size === 1) {
      const [k] = [...sel];
      const [ci, pi] = k.split(":").map(Number);
      if (contours[ci]?.points[pi]) target = { ci, pi };
    }
    if (!target && hover) {
      let best = 14;
      contours.forEach((ct, ci) =>
        ct.points.forEach((p, pi) => {
          const d = Math.hypot(X(p.x) - hover.sx, Y(p.y) - hover.sy);
          if (d < best) [best, target] = [d, { ci, pi }];
        }),
      );
    }
    if (!target && contours.some((c) => c.points.length)) {
      // Nothing to describe yet: say how to get it, in the corner.
      ctx.textAlign = "left";
      ctx.fillStyle = muted;
      ctx.fillText("Point info: point at a point, or select one", 34, s.size.h - 12);
    }
    if (target) {
      const { ci, pi } = target as { ci: number; pi: number };
      const lines = pointInfo(contours, ci, pi);
      const p = contours[ci].points[pi];
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12;
      const h = lines.length * 14 + 6;
      let [bx, by] = [X(p.x) + 14, Y(p.y) + 12];
      if (bx + w > s.size.w - 4) bx = X(p.x) - 14 - w;
      if (by + h > s.size.h - 4) by = Y(p.y) - 12 - h;
      ctx.fillStyle = canvas;
      ctx.strokeStyle = css("--rule");
      ctx.globalAlpha = 0.94;
      ctx.fillRect(bx, by, w, h);
      ctx.globalAlpha = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
      ctx.textAlign = "left";
      lines.forEach((l, i) => {
        ctx.fillStyle = i ? muted : ink;
        ctx.fillText(l, bx + 6, by + 10 + i * 14);
      });
    }
  }
  ctx.restore();
}
