// The glyph editor's canvas mouse handling: press, move, release and double-click for every tool. The editor
// keeps the state; this module gets it, with the setters and helpers it needs, on every render.
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { pressPoint } from "./pointPress";
import type { Contour, GlyphAnchor, GlyphData, Guide, GuideScope } from "../../engine";
import { dragTunni, type Cubic } from "../../editor/curves";
import { constrainMove, type PointSnap } from "../../editor/snap";
import { continueStroke, fitPencil } from "../../editor/pencil";
import {
  addAnchor, anchorOf, clockwiseContour, clone, constrain45, contourKeys, dragHandle, duplicateContours, ellipseContour, isOn, key, makeSmooth,
  bendSegment, moveSelection, nearestOnContour, segmentPoints, penAdd, penClose, penCloseDrag, penCorner, penDrag, pullHandles, rectangleContour, reducePoints, withCounters, withGroups,
  removeAnchorKeepShape, retractHandles, selectedContours, shapeBox, transformSelection, type PenState, type PointKey,
  IDENTITY, moveOffset, repeatTransform, scissorsAt, type RepeatTransform,
} from "../../editor/geometry";
import { onWidthHandle } from "../../editor/widthHandle";
import { smoothPoints } from "../../editor/smooth";
import { useEditorBus } from "../../editorBus";
import { CORNER_WIDGET_OFFSET, cornerSelection, cornerWidgets, prepareCorners, roundCornersToRadius, widgetAnchor } from "../../editor/corners";
import { boxCenter, hitTransformBox, snapReference, type Box, type Transform } from "../../editor/transform";
import {
  COPYING_OPS, HIT, NO_PEN, RULER, TRANSFORM_LABELS, TRANSFORM_TOOLS, guideThrough, picksContours,
  type Drag, type Pt, type Tool, type TransformOp, type View,
} from "./shared";

type Set<T> = Dispatch<SetStateAction<T>>;

export interface MouseContext {
  // State
  tool: Tool;
  view: View | null;
  contours: Contour[];
  width: number;
  /** Font metrics, for the width handle under the descender. */
  descent: number;
  unitsPerEm: number;
  sel: globalThis.Set<PointKey>;
  selBox: Box | null;
  pen: PenState;
  drag: Drag | null;
  data: GlyphData | null;
  guides: Record<GuideScope, Guide[]>;
  measure: { a: Pt; b: Pt } | null;
  shift: { dx: number; dy: number } | null;
  refPoint: Pt | null;
  spaceDown: boolean;
  tunniOn: boolean;
  pencilSmooth: number;
  reduceTol: number;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  /** Alt was held when the Shape Builder drag started. */
  builderRemove: MutableRefObject<boolean>;
  // Setters
  setContours: Set<Contour[]>;
  setWidth: Set<number>;
  setSel: Set<globalThis.Set<PointKey>>;
  setPen: Set<PenState>;
  setDrag: Set<Drag | null>;
  setView: Set<View | null>;
  setCursor: Set<{ x: number; y: number } | null>;
  setHover: Set<{ sx: number; sy: number } | null>;
  setMeasure: Set<{ a: Pt; b: Pt } | null>;
  setShift: Set<{ dx: number; dy: number } | null>;
  setSnapLine: Set<{ x: number | null; y: number | null; point?: PointSnap } | null>;
  setRefPoint: Set<Pt | null>;
  /** Opens the dialog for exact Rotate, Reflect or Scale values around `origin`. */
  setNumeric: Set<{ op: "rotate" | "reflect" | "scale"; origin: Pt } | null>;
  setSelComp: Set<number | null>;
  setSelAnchor: Set<number | null>;
  // Helpers and actions
  pos: (e: React.MouseEvent) => { sx: number; sy: number };
  toFont: (sx: number, sy: number) => Pt;
  toScreenPt: (p: Pt) => Pt;
  zoomAt: (k: number, cx?: number, cy?: number) => void;
  hitPoint: (sx: number, sy: number) => [number, number] | null;
  hitContour: (sx: number, sy: number) => number | null;
  boxShown: boolean;
  anchorAt: (sx: number, sy: number) => number | null;
  componentAt: (sx: number, sy: number) => number | null;
  tunniAt: (sx: number, sy: number) => { ci: number; seg: Cubic } | null;
  guideAt: (fx: number, fy: number) => { scope: GuideScope; index: number } | null;
  regionsAlong: (points: Pt[]) => number[];
  snapAt: (p: Pt, moving: globalThis.Set<PointKey>, base: Contour[]) => Pt;
  snapBox: (base: Contour[], dx: number, dy: number) => { dx: number; dy: number } | null;
  isolated: string | null;
  setIsolated: (g: string | null) => void;
  grabPoint: (base: Contour[], f: Pt) => Pt | null;
  transformFor: (d: Extract<Drag, { kind: "transform" }>, f: Pt, e: React.MouseEvent) => Transform | null;
  brushPoints: (base: Contour[], ax: number, ay: number, sx: number, sy: number, picked: globalThis.Set<PointKey>) => globalThis.Set<PointKey>;
  commit: (next: Contour[], label: string) => void;
  /** How far, in font units, the Smooth tool may move the outline. */
  smoothTol: number;
  /** Keep a finished move or transform for Repeat transform. */
  remember: (t: RepeatTransform) => void;
  /** The transform the current box drag would make, kept for `remember` when it ends. */
  dragTransform: { current: Transform | null };
  commitWidth: (value: number) => void;
  moveComponent: (i: number, dx: number, dy: number) => void;
  changeAnchor: (i: number, a: GlyphAnchor) => void;
  saveGuides: (scope: GuideScope, list: Guide[], label: string) => void;
  runCut: (points: Pt[]) => void;
  runBuild: (regions: number[], remove: boolean) => void;
  runBrush: (points: Pt[], merge: boolean) => void;
}

export function createMouseHandlers(ctx: MouseContext) {
  const {
    anchorAt, boxShown, brushPoints, builderRemove, canvasRef, changeAnchor, commit, commitWidth, dragTransform, remember, smoothTol, componentAt, contours, data, drag, grabPoint, guideAt, guides, hitContour, hitPoint, measure, moveComponent, pen, pencilSmooth, pos, reduceTol, refPoint, regionsAlong, runBrush, runBuild, runCut, saveGuides, sel, selBox, setContours, setCursor, setDrag, setHover, setMeasure, setPen, setNumeric, setRefPoint, setSel, setSelAnchor, setSelComp, setShift, setSnapLine, setView, setWidth, shift, snapAt, snapBox, spaceDown, isolated, setIsolated, toFont, toScreenPt, tool, transformFor, tunniAt, tunniOn, view, width, zoomAt
  } = ctx;

  // The Point Reduce and Smooth brushes: what the outline becomes with the points swept so far.
  const brushed = (base: Contour[], picked: globalThis.Set<PointKey>) =>
    tool === "smooth" ? smoothPoints(base, picked, smoothTol) : reducePoints(base, picked, reduceTol);

  // The reference point snaps to the selection box's corners, edge middles and centre, and to the outline's anchors.
  const refSnap = (p: Pt): Pt =>
    view ? snapReference(p, selBox, contours.flatMap((c) => c.points.filter(isOn)), (HIT * 1.5) / view.scale) : p;

const onMouseDown = (e: React.MouseEvent) => {
  if (!view) return;
  canvasRef.current?.focus();
  const { sx, sy } = pos(e);
  if (e.button === 1 || spaceDown || (e.button === 0 && tool === "hand")) {
    setDrag({ kind: "pan", sx, sy, ox: view.ox, oy: view.oy });
    return;
  }
  if (e.button !== 0) return;
  const hit = hitPoint(sx, sy);
  const f = toFont(sx, sy);

  // Pull a new guide out of a ruler: the top one gives a horizontal guide, the left one a vertical guide.
  if (sy < RULER || sx < RULER) {
    const at = sy < RULER ? { x: 0, y: Math.round(f.y), angle: 0 } : { x: Math.round(f.x), y: 0, angle: 90 };
    setDrag({ kind: "guide", scope: "glyph", index: -1, at });
    return;
  }
  // Width tool: grab an anchor of an open path, or a spot on one (a point is added there), and drag across it.
  if (tool === "width") {
    let pick: { ci: number; pi: number; base: Contour[] } | null = null;
    if (hit && !contours[hit[0]].closed && isOn(contours[hit[0]].points[hit[1]])) pick = { ci: hit[0], pi: hit[1], base: contours };
    if (!pick) {
      let best: { ci: number; node: number; t: number; dist: number } | null = null;
      contours.forEach((c, ci) => {
        if (c.closed || c.points.length < 2) return;
        const n = nearestOnContour(c, f.x, f.y);
        if (n && n.dist * view.scale <= HIT && (!best || n.dist < best.dist)) best = { ci, ...n };
      });
      if (best) {
        const b = best as { ci: number; node: number; t: number };
        const r = addAnchor(contours, b.ci, b.node, b.t);
        pick = { ci: b.ci, pi: r.point, base: r.contours };
      }
    }
    if (!pick) return;
    const p = pick.base[pick.ci].points[pick.pi];
    if (e.altKey) {
      if (p.w) {
        const next = clone(pick.base);
        delete next[pick.ci].points[pick.pi].w;
        commit(next, "Remove width point");
      }
      return;
    }
    setContours(pick.base);
    setDrag({ kind: "strokeWidth", ...pick, orig: contours, at: { x: p.x, y: p.y }, w: p.w ?? 0, moved: false });
    return;
  }
  // Drag a corner widget (Direct Selection) to round the selected corners.
  if (tool === "direct" && sel.size && !e.shiftKey) {
    for (const w of cornerWidgets(contours, sel)) {
      const p = toScreenPt(widgetAnchor(w));
      const rest = { x: p.x + w.dir.x * CORNER_WIDGET_OFFSET, y: p.y - w.dir.y * CORNER_WIDGET_OFFSET };
      if (Math.hypot(sx - rest.x, sy - rest.y) <= 6) {
        const { base, keys, targets } = prepareCorners(contours, sel);
        setDrag({ kind: "cornerRadius", base, keys, targets, rest, dir: w.dir, k: w.k, r0: w.r, r: w.r });
        return;
      }
    }
  }
  // Grab a Tunni line grip with the selection tools.
  if ((tool === "selection" || tool === "direct") && !hit && tunniOn) {
    const t = tunniAt(sx, sy);
    if (t) {
      setDrag({ kind: "tunni", ci: t.ci, seg: t.seg, base: contours, moved: false });
      return;
    }
  }
  // Grab an anchor, or a component when no contour of the glyph's own is under the pointer.
  if ((tool === "selection" || tool === "direct") && !hit) {
    const ai = anchorAt(sx, sy);
    if (ai !== null) {
      setSelAnchor(ai);
      setSelComp(null);
      setSel(new Set());
      setDrag({ kind: "glyphAnchor", index: ai, from: f, moved: false });
      return;
    }
    if (hitContour(sx, sy) === null) {
      const pi = componentAt(sx, sy);
      if (pi !== null) {
        setSelComp(pi);
        setSelAnchor(null);
        setSel(new Set());
        setDrag({ kind: "component", index: pi, from: f, moved: false });
        return;
      }
    }
    setSelComp(null);
    setSelAnchor(null);
  }
  // Grab a guide with the selection tools, when no point is under the pointer.
  if ((tool === "selection" || tool === "direct") && !hit) {
    const g = guideAt(f.x, f.y);
    if (g) {
      setDrag({ kind: "guide", scope: g.scope, index: g.index, at: guides[g.scope][g.index] });
      return;
    }
  }

  if (tool === "zoom") {
    zoomAt(e.altKey ? 0.5 : 2, sx, sy);
    return;
  }

  if (tool === "rectangle" || tool === "ellipse") {
    setPen(NO_PEN);
    const s = snapAt(f, new Set(), contours);
    setDrag({ kind: "shape", shape: tool, fx: s.x, fy: s.y, ex: s.x, ey: s.y, square: e.shiftKey, center: e.altKey });
    return;
  }

  if (tool === "measure") {
    setMeasure({ a: f, b: f });
    setDrag({ kind: "measure" });
    return;
  }

  if (tool === "pointReduce" || tool === "smooth") {
    setPen(NO_PEN);
    setSel(new Set());
    const picked = brushPoints(contours, sx, sy, sx, sy, new Set());
    setDrag({ kind: "reduce", base: contours, picked, sx, sy });
    setContours(brushed(contours, picked));
    return;
  }

  if (tool === "knife" || tool === "eraser" || tool === "pencil" || tool === "brush" || tool === "shapeBuilder") {
    builderRemove.current = e.altKey;
    setPen(NO_PEN);
    setDrag({ kind: "trail", points: [f] });
    return;
  }

  if (tool === "addAnchor") {
    let found: { ci: number; node: number; t: number; dist: number } | null = null;
    for (let ci = 0; ci < contours.length; ci++) {
      const near = nearestOnContour(contours[ci], f.x, f.y);
      if (near && (!found || near.dist < found.dist)) found = { ci, ...near };
    }
    if (found && found.dist * view.scale <= HIT) {
      const r = addAnchor(contours, found.ci, found.node, found.t);
      setSel(new Set([key(found.ci, r.point)]));
      commit(r.contours, "Add anchor point");
    }
    return;
  }

  if (tool === "scissors") {
    const cut = scissorsAt(contours, f.x, f.y, HIT / view.scale);
    if (cut) {
      setSel(new Set(cut.ends));
      commit(cut.contours, "Cut path");
    }
    return;
  }

  if (tool === "deleteAnchor") {
    if (hit && isOn(contours[hit[0]].points[hit[1]])) {
      setSel(new Set());
      commit(removeAnchorKeepShape(contours, hit[0], hit[1]), "Delete anchor point");
    }
    return;
  }

  if (tool === "anchorPoint") {
    if (!hit) {
      // Off the points: grab the nearest segment to bend it.
      let found: { ci: number; node: number; t: number; dist: number } | null = null;
      for (let ci = 0; ci < contours.length; ci++) {
        const near = nearestOnContour(contours[ci], f.x, f.y);
        if (near && (!found || near.dist < found.dist)) found = { ci, ...near };
      }
      if (found && found.dist * view.scale <= HIT) {
        setSel(new Set());
        setDrag({ kind: "bend", ci: found.ci, node: found.node, t: found.t, at: f, base: contours, moved: false });
      }
      return;
    }
    const [ci, pi] = hit;
    if (isOn(contours[ci].points[pi])) {
      setSel(new Set());
      setDrag({ kind: "anchor", ci, pi, base: contours, moved: false });
    } else {
      setSel(new Set([key(ci, pi)]));
      setDrag({ kind: "handle", ci, pi, base: contours, moved: false, independent: true });
    }
    return;
  }

  if (TRANSFORM_TOOLS.has(tool) && selBox) {
    if (tool === "freeTransform") {
      const grab = hitTransformBox(selBox, toScreenPt, sx, sy, HIT);
      if (grab?.kind === "handle") {
        const skew = (e.ctrlKey || e.metaKey) && grab.handle.length === 1;
        setDrag({ kind: "transform", op: skew ? "skew" : "scale", handle: grab.handle, box: selBox, origin: f, from: f, base: contours, moved: false });
        return;
      }
      if (grab?.kind === "rotate") {
        setDrag({ kind: "transform", op: "rotate", handle: null, box: selBox, origin: boxCenter(selBox), from: f, base: contours, moved: false });
        return;
      }
      if (grab?.kind === "inside") {
        setDrag({ kind: "move", sx, sy, base: contours, moved: false });
        return;
      }
    } else {
      const op: TransformOp = tool === "scale" ? "scaleTool" : tool === "rotate" ? "rotate" : "reflect";
      // Alt+click puts the reference point there and opens the dialog for exact values. Rotate and Reflect wait for
      // the release: Alt+drag turns copies around the reference point instead.
      if (e.altKey) {
        const origin = refSnap(f);
        if (COPYING_OPS.has(op)) {
          setDrag({ kind: "transform", op, handle: null, box: selBox, origin: refPoint ?? boxCenter(selBox), from: f, base: contours, moved: false, dialog: origin });
          return;
        }
        setRefPoint(origin);
        setNumeric({ op: "scale", origin });
        return;
      }
      // The marker drags to a new place; a click elsewhere (no drag) puts it there, a drag transforms around it.
      const o = refPoint ?? boxCenter(selBox);
      if (Math.hypot(o.x - f.x, o.y - f.y) * view.scale <= HIT + 2) {
        setRefPoint(refSnap(f));
        setDrag({ kind: "refPoint" });
        return;
      }
      setDrag({ kind: "transform", op, handle: null, box: selBox, origin: refPoint ?? boxCenter(selBox), from: f, base: contours, moved: false });
      return;
    }
  }

  // Selection tool: the bounding box's handles resize (Shift keeps proportions, Alt from the center), and just
  // outside a corner rotates. Inside the box, clicks pick and move as usual.
  if (tool === "selection" && boxShown && selBox) {
    const grab = hitTransformBox(selBox, toScreenPt, sx, sy, HIT);
    if (grab?.kind === "handle") {
      setDrag({ kind: "transform", op: "scale", handle: grab.handle, box: selBox, origin: f, from: f, base: contours, moved: false });
      return;
    }
    if (grab?.kind === "rotate" && (hit ? null : hitContour(sx, sy)) == null) {
      setDrag({ kind: "transform", op: "rotate", handle: null, box: selBox, origin: boxCenter(selBox), from: f, base: contours, moved: false });
      return;
    }
  }

  if (picksContours(tool)) {
    let ci = hit ? hit[0] : hitContour(sx, sy);
    // In isolation mode only the isolated group's shapes can be picked.
    if (ci != null && isolated && contours[ci].group !== isolated) ci = null;
    if (ci != null) {
      const current = selectedContours(sel);
      let chosen = new Set(current);
      // A shape comes with its counters, so an O moves whole; a click on a counter takes just the counter. A shape in
      // a group takes the whole group, as in Illustrator, unless the group is isolated (double-click).
      const own = withCounters(contours, ci);
      const whole = isolated ? own : withGroups(contours, own);
      if (e.shiftKey) {
        if (chosen.has(ci)) {
          whole.forEach((i) => chosen.delete(i));
          setSel(contourKeys(contours, chosen));
          return;
        }
        whole.forEach((i) => chosen.add(i));
      } else if (!chosen.has(ci)) {
        chosen = new Set(whole);
      }
      if (e.altKey && tool === "selection") {
        // Alt+drag moves copies and leaves the originals in place.
        const d = duplicateContours(contours, chosen);
        setContours(d.contours);
        setSel(contourKeys(d.contours, d.copies));
        setDrag({ kind: "move", sx, sy, base: d.contours, moved: false, revert: contours });
        return;
      }
      setSel(contourKeys(contours, chosen));
      if (tool === "selection") setDrag({ kind: "move", sx, sy, base: contours, moved: false });
      return;
    }
    if (tool !== "selection") {
      if (!e.shiftKey) setSel(new Set());
      setDrag({ kind: "marquee", sx, sy, ex: sx, ey: sy, additive: e.shiftKey });
      return;
    }
  }

  if (tool === "pen") {
    const active = contours[pen.contour];
    if (active && !active.closed && hit && hit[0] === pen.contour && hit[1] === 0 && active.points.length > 1) {
      // Close now; keep the button down and drag to shape the first point's handles (released: committed).
      const r = penClose(contours, pen);
      setPen(r.pen);
      setContours(r.contours);
      setSel(new Set([key(pen.contour, 0)])); // shows the handles being dragged
      setDrag({ kind: "penClose", sx, sy, ci: pen.contour, base: r.contours, dragging: false });
      return;
    }
    if (active && !active.closed && hit && hit[0] === pen.contour && hit[1] === active.points.length - 1) {
      // The last point: drop its outgoing handle (a corner, so the next segment is straight); drag for a new one.
      const r = penCorner(contours, pen);
      setPen(r.pen);
      if (r.contours !== contours) commit(r.contours, "Corner point");
      setDrag({ kind: "pen", sx, sy, dragging: false, outOnly: true });
      return;
    }
    if (pen.contour < 0 && hit) {
      // Continue an open contour from its last point.
      const c = contours[hit[0]];
      if (!c.closed && hit[1] === c.points.length - 1) {
        setPen({ contour: hit[0], out: null });
        return;
      }
    }
    let at: Pt = f;
    if (e.shiftKey && active && !active.closed) {
      const last = active.points[active.points.length - 1];
      at = constrain45(last.x, last.y, f.x, f.y);
    } else {
      at = snapAt(f, new Set(), contours);
    }
    const r = penAdd(contours, pen, at.x, at.y);
    // A path begun in Shape mode is a plain line; in Stroke mode it is stroked.
    if (pen.contour < 0 && !useEditorBus.getState().strokeMode) {
      r.contours = r.contours.map((c, ci) => (ci === r.pen.contour ? { ...c, stroke: false } : c));
    }
    setContours(r.contours);
    setPen(r.pen);
    setSel(new Set([key(r.pen.contour, r.contours[r.pen.contour].points.length - 1)]));
    setDrag({ kind: "pen", sx, sy, dragging: false });
    return;
  }

  if (hit) {
    // A handle is grabbed on its own even when the whole contour is picked; see pressPoint.
    const press = pressPoint(sel, key(...hit), isOn(contours[hit[0]].points[hit[1]]), e.shiftKey);
    setSel(press.sel);
    if (press.drag === "handle") setDrag({ kind: "handle", ci: hit[0], pi: hit[1], base: contours, moved: false });
    else if (press.drag === "move") setDrag({ kind: "move", sx, sy, base: contours, moved: false, solo: press.solo });
    return;
  }
  // The advance width moves by its handle under the line only, so it isn't dragged by accident.
  if (onWidthHandle(sx, sy, view, width, ctx.descent, ctx.unitsPerEm)) {
    setDrag({ kind: "width", base: width });
    return;
  }
  // Direct Selection off the points: a click on a segment takes that segment, a click in a shape takes its whole path.
  if (tool === "direct") {
    let keys: PointKey[] | null = null;
    let seg: { ci: number; node: number; dist: number } | null = null;
    contours.forEach((c, ci) => {
      const n = nearestOnContour(c, f.x, f.y);
      if (n && n.dist * view.scale <= HIT && (!seg || n.dist < seg.dist)) seg = { ci, node: n.node, dist: n.dist };
    });
    if (seg) {
      const s = seg as { ci: number; node: number };
      keys = segmentPoints(contours[s.ci], s.node).map((pi) => key(s.ci, pi));
    } else {
      const ci = hitContour(sx, sy);
      if (ci !== null) keys = [...contourKeys(contours, new Set([ci]))];
    }
    if (keys) {
      const picked = keys;
      const all = picked.every((k) => sel.has(k));
      let next: globalThis.Set<PointKey>;
      if (e.shiftKey) {
        next = new Set(sel);
        picked.forEach((k) => (all ? next.delete(k) : next.add(k)));
      } else next = all ? new Set(sel) : new Set(picked);
      setSel(next);
      if (!e.shiftKey || !all) setDrag({ kind: "move", sx, sy, base: contours, moved: false });
      return;
    }
  }
  if (!e.shiftKey) setSel(new Set());
  setDrag({ kind: "marquee", sx, sy, ex: sx, ey: sy, additive: e.shiftKey });
};

const onMouseMove = (e: React.MouseEvent) => {
  if (!view) return;
  const { sx, sy } = pos(e);
  const f = toFont(sx, sy);
  setCursor({ x: Math.round(f.x), y: Math.round(f.y) });
  setHover({ sx, sy });
  // the Pen shows what its next click would snap onto
  if (!drag && tool === "pen") snapAt(f, new Set(), contours);
  if (!drag) return;
  switch (drag.kind) {
    case "pan":
      setView({ ...view, ox: drag.ox + sx - drag.sx, oy: drag.oy + sy - drag.sy });
      break;
    case "move": {
      // A wobble of a few pixels is still a click, not a move.
      if (!drag.moved && Math.hypot(sx - drag.sx, sy - drag.sy) < 3) break;
      let dx = (sx - drag.sx) / view.scale;
      let dy = (drag.sy - sy) / view.scale;
      // Shift keeps the move at a multiple of 45°; it then isn't snapped, which would bend it off that line.
      if (e.shiftKey) ({ dx, dy } = constrainMove(dx, dy));
      const grab = drag.grab === undefined ? grabPoint(drag.base, toFont(drag.sx, drag.sy)) : drag.grab;
      if (grab && !e.shiftKey) {
        const s = snapAt({ x: grab.x + dx, y: grab.y + dy }, sel, drag.base);
        dx = s.x - grab.x;
        dy = s.y - grab.y;
        // the edges and the centre of the whole selection also meet guides and metric lines
        const rx = (sx - drag.sx) / view.scale;
        const ry = (drag.sy - sy) / view.scale;
        const b = snapBox(drag.base, rx, ry);
        if (b) {
          if (b.dx !== rx) dx = b.dx;
          if (b.dy !== ry) dy = b.dy;
        }
      }
      setContours(moveSelection(drag.base, sel, Math.round(dx), Math.round(dy)));
      if (!drag.moved || drag.grab === undefined) setDrag({ ...drag, moved: true, grab });
      break;
    }
    case "component":
    case "glyphAnchor": {
      setShift({ dx: Math.round(f.x - drag.from.x), dy: Math.round(f.y - drag.from.y) });
      if (!drag.moved) setDrag({ ...drag, moved: true });
      break;
    }
    case "tunni": {
      setContours(dragTunni(drag.base, drag.ci, drag.seg, f.x, f.y));
      if (!drag.moved) setDrag({ ...drag, moved: true });
      break;
    }
    case "handle": {
      let at = f;
      const rel = e.shiftKey ? anchorOf(drag.base[drag.ci], drag.pi) : null;
      if (rel) {
        const a = drag.base[drag.ci].points[rel.anchor];
        at = constrain45(a.x, a.y, f.x, f.y);
      }
      if (!rel) at = snapAt(at, new Set([key(drag.ci, drag.pi)]), drag.base);
      setContours(dragHandle(drag.base, drag.ci, drag.pi, at.x, at.y, e.altKey || !!drag.independent));
      if (!drag.moved) setDrag({ ...drag, moved: true });
      break;
    }
    case "bend": {
      if (!drag.moved && Math.hypot(f.x - drag.at.x, f.y - drag.at.y) * view.scale < 3) break;
      setContours(bendSegment(drag.base, drag.ci, drag.node, drag.t, f.x - drag.at.x, f.y - drag.at.y));
      if (!drag.moved) setDrag({ ...drag, moved: true });
      break;
    }
    case "anchor": {
      const a = drag.base[drag.ci].points[drag.pi];
      if (!drag.moved && Math.hypot(f.x - a.x, f.y - a.y) * view.scale < 3) break;
      const at = e.shiftKey ? constrain45(a.x, a.y, f.x, f.y) : f;
      setContours(pullHandles(drag.base, drag.ci, drag.pi, at.x, at.y));
      if (!drag.moved) setDrag({ ...drag, moved: true });
      break;
    }
    case "refPoint":
      setRefPoint(refSnap(f));
      break;
    case "transform": {
      // A few pixels of slack, so a click without a drag puts the reference point instead.
      if (!drag.moved && Math.hypot(f.x - drag.from.x, f.y - drag.from.y) * view.scale < 3) break;
      const tr = transformFor(drag, f, e);
      // Alt held at the press, or pressed during the drag, turns copies and leaves the originals where they were.
      const copy = COPYING_OPS.has(drag.op) && (e.altKey || !!drag.dialog);
      let copies: PointKey[] | undefined;
      if (tr && copy) {
        const r = repeatTransform(drag.base, sel, { ...tr, dx: 0, dy: 0, copy: true });
        if (r) {
          setContours(r.contours);
          copies = [...r.sel];
        }
      } else if (tr) setContours(transformSelection(drag.base, sel, tr.m, tr.ox, tr.oy));
      dragTransform.current = tr;
      if (!drag.moved || copy !== !!drag.copy || copies?.length !== drag.copies?.length) setDrag({ ...drag, moved: true, copy, copies });
      break;
    }
    case "guide":
      setDrag({ ...drag, at: guideThrough(drag.at, f.x, f.y) });
      break;
    case "measure":
      if (measure) setMeasure({ a: measure.a, b: e.shiftKey ? constrain45(measure.a.x, measure.a.y, f.x, f.y) : f });
      break;
    case "reduce": {
      const picked = brushPoints(drag.base, drag.sx, drag.sy, sx, sy, drag.picked);
      setDrag({ ...drag, picked, sx, sy });
      if (picked.size !== drag.picked.size) setContours(brushed(drag.base, picked));
      break;
    }
    case "trail": {
      const start = drag.points[0];
      const straight = tool === "knife" ? e.altKey : tool === "eraser" && e.shiftKey;
      if (straight) {
        const snap = tool === "knife" ? e.shiftKey : true;
        setDrag({ ...drag, points: [start, snap ? constrain45(start.x, start.y, f.x, f.y) : f] });
        break;
      }
      const last = drag.points[drag.points.length - 1];
      const spacing = tool === "pencil" || tool === "brush" ? 1.5 : 3; // px; the pencil wants the stroke's detail
      if (Math.hypot(f.x - last.x, f.y - last.y) * view.scale >= spacing) setDrag({ ...drag, points: [...drag.points, f] });
      break;
    }
    case "shape": {
      const s = snapAt(f, new Set(), contours);
      setDrag({ ...drag, ex: s.x, ey: s.y, square: e.shiftKey, center: e.altKey });
      break;
      break;
    }
    case "marquee":
      setDrag({ ...drag, ex: sx, ey: sy });
      break;
    case "width":
      setWidth(Math.max(0, Math.round(f.x)));
      break;
    case "strokeWidth": {
      const w = Math.max(1, Math.round(2 * Math.hypot(f.x - drag.at.x, f.y - drag.at.y)));
      const next = clone(drag.base);
      next[drag.ci].points[drag.pi].w = w;
      setContours(next);
      setDrag({ ...drag, w, moved: true });
      break;
    }
    case "cornerRadius": {
      // Along the bisector, in font units: how far the arc's middle has moved into the corner.
      const along = ((sx - drag.rest.x) * drag.dir.x - (sy - drag.rest.y) * drag.dir.y) / view.scale;
      const r = Math.max(0, Math.round(drag.r0 + along * drag.k));
      if (r !== drag.r) {
        setContours(r ? roundCornersToRadius(drag.base, drag.keys, r).contours : drag.base);
        setDrag({ ...drag, r });
      }
      break;
    }
    case "penClose":
      if (drag.dragging || Math.hypot(sx - drag.sx, sy - drag.sy) > 3) {
        const p0 = drag.base[drag.ci].points[0];
        const at = e.shiftKey ? constrain45(p0.x, p0.y, f.x, f.y) : f;
        setContours(penCloseDrag(drag.base, drag.ci, at.x, at.y, e.altKey));
        if (!drag.dragging) setDrag({ ...drag, dragging: true });
      }
      break;
    case "pen":
      if (drag.dragging || Math.hypot(sx - drag.sx, sy - drag.sy) > 3) {
        const c = contours[pen.contour];
        const p = c?.points[c.points.length - 1];
        const at = e.shiftKey && p ? constrain45(p.x, p.y, f.x, f.y) : f;
        const r = penDrag(contours, pen, at.x, at.y, !!drag.outOnly || e.altKey);
        setContours(r.contours);
        setPen(r.pen);
        if (!drag.dragging) setDrag({ ...drag, dragging: true });
      }
      break;
  }
};

const onMouseUp = (e: React.MouseEvent) => {
  setSnapLine(null);
  if (!drag || !view) return;
  if (drag.kind === "guide") {
    const { sx, sy } = pos(e);
    const dropped = sy < RULER || sx < RULER; // back onto a ruler: delete
    const up = toFont(sx, sy);
    const at = guideThrough(drag.at, up.x, up.y); // where the mouse let go, even without a move event
    const scope: GuideScope = drag.index < 0 && e.altKey ? "font" : drag.scope;
    const list = guides[scope].slice();
    if (drag.index < 0) {
      if (!dropped) saveGuides(scope, [...list, at], scope === "font" ? "Add font guide" : "Add guide");
    } else if (dropped) {
      list.splice(drag.index, 1);
      saveGuides(scope, list, "Delete guide");
    } else {
      const old = list[drag.index];
      if (old.x !== at.x || old.y !== at.y) {
        list[drag.index] = at;
        saveGuides(scope, list, "Move guide");
      }
    }
    setDrag(null);
    return;
  }
  if (drag.kind === "move" && !drag.moved && drag.revert) {
    setContours(drag.revert);
    setSel(new Set());
  } else if (drag.kind === "move" && !drag.moved && drag.solo) {
    // A click (no drag) on one of several picked anchors keeps only that one, as in Illustrator.
    setSel(new Set([drag.solo]));
  } else if ((drag.kind === "move" || drag.kind === "handle") && drag.moved) {
    const label = drag.kind === "handle" ? "Move handle" : drag.revert ? "Duplicate contours" : tool === "selection" ? "Move contours" : "Move points";
    commit(contours, label);
    if (drag.kind === "move") remember({ m: IDENTITY, ox: 0, oy: 0, ...moveOffset(drag.base, contours, sel), copy: !!drag.revert });
  } else if ((drag.kind === "component" || drag.kind === "glyphAnchor") && drag.moved && shift && data) {
    if (drag.kind === "component") {
      moveComponent(drag.index, shift.dx, shift.dy);
    } else {
      const a = data.anchors[drag.index];
      if (a) changeAnchor(drag.index, { ...a, x: Math.round(a.x + shift.dx), y: Math.round(a.y + shift.dy) });
    }
    setShift(null);
  } else if (drag.kind === "tunni" && drag.moved) {
    commit(contours, "Move Tunni line");
  } else if (drag.kind === "bend") {
    if (drag.moved) commit(contours, "Bend segment");
  } else if (drag.kind === "anchor") {
    if (drag.moved) commit(contours, "Convert to smooth point");
    else commit(retractHandles(drag.base, drag.ci, drag.pi), "Convert to corner point");
  } else if (drag.kind === "transform" && drag.moved) {
    const copy = !!drag.copy && !!drag.copies?.length;
    commit(contours, copy ? `${TRANSFORM_LABELS[drag.op]} copy` : TRANSFORM_LABELS[drag.op]);
    if (copy) setSel(new Set(drag.copies));
    const tr = dragTransform.current;
    if (tr) remember({ ...tr, dx: 0, dy: 0, copy });
    dragTransform.current = null;
  } else if (drag.kind === "transform" && drag.dialog) {
    setRefPoint(drag.dialog);
    setNumeric({ op: drag.op === "rotate" ? "rotate" : "reflect", origin: drag.dialog });
  } else if (drag.kind === "transform" && (tool === "rotate" || tool === "reflect" || tool === "scale")) {
    setRefPoint(refSnap(drag.from));
  } else if (drag.kind === "shape") {
    const [x0, y0, x1, y1] = shapeBox(drag.fx, drag.fy, drag.ex, drag.ey, drag.square, drag.center);
    if (x1 - x0 >= 1 && y1 - y0 >= 1) {
      const drawn = drag.shape === "rectangle" ? rectangleContour(x0, y0, x1, y1) : ellipseContour(x0, y0, x1, y1);
      // In Stroke mode a drawn shape is a stroke skeleton: stroked with the bar's settings, not filled.
      const shape = useEditorBus.getState().strokeMode ? { ...drawn, stroke: true } : drawn;
      const next = [...clone(contours), shape];
      setSel(contourKeys(next, [next.length - 1]));
      commit(next, drag.shape === "rectangle" ? "Draw rectangle" : "Draw ellipse");
    }
  } else if (drag.kind === "measure") {
    if (measure && Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y) * view.scale < 2) setMeasure(null);
  } else if (drag.kind === "reduce") {
    if (contours !== drag.base) commit(contours, tool === "smooth" ? "Smooth" : "Reduce points");
  } else if (drag.kind === "trail" && tool === "pencil") {
    const drawn = view ? fitPencil(drag.points, pencilSmooth / view.scale, 10 / view.scale) : null;
    if (drawn && view) {
      // Starting or ending on an end of an open path carries that path on instead of drawing a new one.
      const joined = continueStroke(contours, drawn, HIT / view.scale);
      const plain = !useEditorBus.getState().strokeMode && !drawn.closed;
      const shape = drawn.closed ? clockwiseContour(drawn) : drawn; // a new closed shape adds, as in Illustrator
      const next = joined ? joined.contours : [...contours, plain ? { ...shape, stroke: false } : shape];
      setSel(contourKeys(next, [joined ? joined.index : contours.length]));
      commit(next, joined ? "Continue path with pencil" : "Draw with pencil");
    }
  } else if (drag.kind === "trail" && tool === "shapeBuilder") {
    runBuild(regionsAlong(drag.points), e.altKey || builderRemove.current);
  } else if (drag.kind === "trail" && tool === "brush") {
    runBrush(drag.points, !e.altKey);
  } else if (drag.kind === "trail") {
    runCut(drag.points);
  } else if (drag.kind === "penClose") {
    // In Stroke mode the closed path is a stroke skeleton.
    // Closed, it runs clockwise like every new shape, so laid over another shape it adds to it, as in Illustrator.
    const closedNow = contours.map((c, ci) =>
      ci === drag.ci && c.closed ? (useEditorBus.getState().strokeMode ? { ...clockwiseContour(c), stroke: true } : clockwiseContour(c)) : c,
    );
    commit(closedNow, "Close contour");
  } else if (drag.kind === "strokeWidth") {
    if (drag.moved) commit(contours, "Width");
    else setContours(drag.orig); // a click without a drag leaves no stray point
  } else if (drag.kind === "cornerRadius") {
    if (drag.r !== drag.r0) {
      // The corners stay selected, so their widgets stay to round them again.
      setSel(cornerSelection(contours, drag.targets));
      commit(contours, drag.r ? `Round corners ${drag.r}` : "Sharpen corners");
    }
  } else if (drag.kind === "pen") {
    if (!drag.outOnly) commit(contours, "Draw");
  } else if (drag.kind === "width" && width !== drag.base) {
    commitWidth(width);
  } else if (drag.kind === "marquee") {
    const [x0, x1] = [Math.min(drag.sx, drag.ex), Math.max(drag.sx, drag.ex)];
    const [y0, y1] = [Math.min(drag.sy, drag.ey), Math.max(drag.sy, drag.ey)];
    const next = new Set(drag.additive ? sel : []);
    contours.forEach((c, ci) =>
      !c.hidden && !c.locked && c.points.forEach((p, pi) => {
        const px = view.ox + p.x * view.scale;
        const py = view.oy - p.y * view.scale;
        if (px >= x0 && px <= x1 && py >= y0 && py <= y1) next.add(key(ci, pi));
      }),
    );
    // The Selection tool takes every contour the marquee touches as a whole, and every group as a whole; in isolation
    // mode, only the isolated group's shapes.
    if (picksContours(tool)) {
      const touched = [...selectedContours(next)].filter((ci) => !isolated || contours[ci].group === isolated);
      setSel(contourKeys(contours, isolated ? touched : withGroups(contours, touched)));
    } else setSel(next);
  }
  setDrag(null);
};

const onDoubleClick = (e: React.MouseEvent) => {
  if (tool === "selection") {
    // Double-click a group to isolate it and pick its shapes one by one; double-click outside it to leave.
    const { sx, sy } = pos(e);
    const hit = hitPoint(sx, sy);
    const ci = hit ? hit[0] : hitContour(sx, sy);
    const g = ci != null ? contours[ci].group : undefined;
    if (g && g !== isolated) {
      setIsolated(g);
      setSel(contourKeys(contours, withCounters(contours, ci!)));
    } else if (!g || ci == null) setIsolated(null);
    return;
  }
  if (tool !== "direct") return;
  const { sx, sy } = pos(e);
  const hit = hitPoint(sx, sy);
  if (hit && isOn(contours[hit[0]].points[hit[1]])) {
    commit(makeSmooth(contours, hit[0], hit[1]), "Make point smooth");
  } else if (!hit) {
    // Double-click on empty space selects every point.
    setSel(new Set(contours.flatMap((c, ci) => c.points.map((_, pi) => key(ci, pi)))));
  }
};

  return { onMouseDown, onMouseMove, onMouseUp, onDoubleClick };
}
