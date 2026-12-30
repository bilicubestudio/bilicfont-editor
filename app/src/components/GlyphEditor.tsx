import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { constrainMove, snapPoint, snapTargets, snapToGrid } from "../editor/snap";
import { balanceHandles, cubicSegments, dragTunni, harmonize, tunniLine, type Cubic } from "../editor/curves";
import { inkTraps, roundCorners } from "../editor/corners";
import { continueStroke, fitPencil } from "../editor/pencil";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { inkMask, traceMask } from "../editor/trace";
import { flipped, readShape, withShape, type Shape } from "../editor/componentTransform";
import { contoursToSvg, isOwnSvg, placePasted } from "../editor/clipboard";
import { alignObjectCount, alignSelection, distributeSelection, type AlignEdge } from "../editor/align";
import { engine, type GlyphAnchor, type GlyphBackground, type GlyphComponent, type StrokeJoin, type Contour, type GlyphData, type Guide, type GuideScope, type LayerInfo } from "../engine";
import { revisionKey, useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";
import { DockPortals } from "../dock/DockPortals";
import { drawGlyphCanvas } from "./glyphEditor/draw";
import { AlignPanel, AnchorsPanel, BackgroundPanel, ComponentsPanel, CornersPanel, OffsetPanel, PathPanel, PathfinderPanel, TransformPanel } from "./glyphEditor/panels";
import { useDock } from "../dock/dockStore";
import { addAnchor, anchorOf, clone, constrain45, contourKeys, deleteSelection, dragHandle, duplicateContours, ellipseContour, isOn, joinEnds, key, makeSmooth, makeCorner, setPointPosition, handlesOf, moveSelection, nearestOnContour, parseKey, penAdd, penClose, penDrag, pullHandles, rectangleContour, reflection, removeAnchorKeepShape, retractHandles, rotation, scaling, selectedContours, outlineBounds, reducePoints, simplifyPolyline, selectionBounds, shapeBox, traceContour, transformSelection, type PenState, type PointKey } from "../editor/geometry";
import { boxCenter, handleCursor, hitTransformBox, reflectAround, rotateAround, scaleAround, scaleFromHandle, skewFromHandle, type Box, type Transform } from "../editor/transform";
import { actionFor, label, type ActionId } from "../editor/keymap";
import type { PathOp } from "../engine";
import { useEditorBus, type EditorCommand } from "../editorBus";

import { TOOLS } from "./glyphEditor/tools";
import { BRUSH_SIZES, ERASER_SIZES, HIT, NO_PEN, REDUCE_SIZES, RULER, TRANSFORM_LABELS, TRANSFORM_TOOLS, guideDistance, guideThrough, hitCanvas, picksContours, stepSize, type Drag, type Pt, type Tool, type TransformOp, type View } from "./glyphEditor/shared";

/** Images read for backgrounds, by file: glyph updates don't read the same file again. */
const imageCache = new Map<string, string>();

export default function GlyphEditor({ doc, glyphName }: { doc: OpenDoc; glyphName: string }) {
  const fontId = doc.summary.id;
  const { ascent, descent, unitsPerEm, xHeight, capHeight } = doc.summary;
  const closeGlyph = useApp((s) => s.closeGlyph);
  const setHistory = useApp((s) => s.setHistory);
  const revision = useApp((s) => s.revisions[revisionKey(fontId, glyphName)] ?? 0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);

  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [layer, setLayer] = useState("Fore");
  const [data, setData] = useState<GlyphData | null>(null);
  const [contours, setContours] = useState<Contour[]>([]);
  const [width, setWidth] = useState(0);
  const [sel, setSel] = useState<Set<PointKey>>(new Set());
  const [tool, setTool] = useState<Tool>("direct");
  const [altDown, setAltDown] = useState(false);
  const [pen, setPen] = useState<PenState>(NO_PEN);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [eraserSize, setEraserSize] = useState(40);
  const [brushSize, setBrushSize] = useState(60);
  const [offsetDistance, setOffsetDistance] = useState(10);
  const [offsetJoin, setOffsetJoin] = useState<StrokeJoin>("round");
  const [cornerSize, setCornerSize] = useState(20);
  // Components and anchors: the selected one, and how far the one being dragged has moved so far.
  // Background image for tracing: its reference and placement are saved with the glyph; the image is read from its file.
  const bg = data?.background ?? null;
  const bgFile = bg?.file ?? null;
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  const setBg = (next: GlyphBackground | null) => {
    const plain = next && { path: next.path, x: next.x, y: next.y, height: next.height, opacity: next.opacity, threshold: next.threshold };
    runGlyphOp(() => engine.setBackground(fontId, glyphName, plain));
  };
  useEffect(() => {
    setBgImg(null);
    if (!bgFile) return;
    let live = true;
    const show = (src: string) => {
      const img = new Image();
      img.onload = () => live && setBgImg(img);
      img.src = src;
    };
    const cached = imageCache.get(bgFile);
    if (cached) show(cached);
    else
      engine.readImage(bgFile).then(
        ({ dataUrl }) => {
          imageCache.set(bgFile, dataUrl);
          show(dataUrl);
        },
        (err) => useApp.setState({ error: err instanceof Error ? err.message : String(err) }),
      );
    return () => {
      live = false;
    };
  }, [bgFile]);
  const [selComp, setSelComp] = useState<number | null>(null);
  const [selAnchor, setSelAnchor] = useState<number | null>(null);
  // The dock shows how many components and anchors there are, and opens their panel when one gets selected.
  useEffect(() => {
    useDock.getState().setCount("components", data?.components.length ?? 0);
    useDock.getState().setCount("anchors", data?.anchors.length ?? 0);
  }, [data]);
  useEffect(() => {
    if (selComp !== null) useDock.getState().reveal("components");
  }, [selComp]);
  useEffect(() => {
    if (selAnchor !== null) useDock.getState().reveal("anchors");
  }, [selAnchor]);
  const [shift, setShift] = useState<{ dx: number; dy: number } | null>(null);
  const [newComponent, setNewComponent] = useState("");
  const [newAnchor, setNewAnchor] = useState({ name: "top", type: "base" });
  const [trapDepth, setTrapDepth] = useState(15);
  // Shape Builder: the regions of the shapes it works on, fetched from the engine while the tool is active.
  const [builder, setBuilder] = useState<{ picked: number[]; regions: Contour[][] } | null>(null);
  const builderRemove = useRef(false); // Alt held when the Shape Builder drag started
  const [measure, setMeasure] = useState<{ a: Pt; b: Pt } | null>(null);
  const snapOn = useEditorBus((s) => s.snap);
  const gridOn = useEditorBus((s) => s.grid);
  const gridStep = useEditorBus((s) => s.gridStep);
  const tunniOn = useEditorBus((s) => s.tunni);
  const combOn = useEditorBus((s) => s.comb);
  const [combScale, setCombScale] = useState(() => Number(localStorage.getItem("bilic.combScale")) || 1);
  const [snapLine, setSnapLine] = useState<{ x: number | null; y: number | null } | null>(null);
  const guides: Record<GuideScope, Guide[]> = data?.guides ?? { glyph: [], font: [] };
  const [reduceSize, setReduceSize] = useState(32);
  const [reduceTol, setReduceTol] = useState(2);
  const [pencilSmooth, setPencilSmooth] = useState(3); // px: how far the curves may stray from the stroke
  const commitChain = useRef<Promise<unknown>>(Promise.resolve());

  // -- loading ------------------------------------------------------------------
  const load = useCallback(
    async (keepSelection: boolean) => {
      try {
        const g = await engine.glyph(fontId, glyphName, layer);
        setData(g);
        setContours(g.contours);
        setWidth(g.width);
        setHistory(fontId, g.history);
        setPen(NO_PEN);
        setSel((s) => (keepSelection ? new Set([...s].filter((k) => {
          const [ci, pi] = parseKey(k);
          return !!g.contours[ci]?.points[pi];
        })) : new Set()));
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    },
    [fontId, glyphName, layer, setHistory],
  );

  // A measurement stays on screen until the next one, Esc, or another tool.
  useEffect(() => setMeasure(null), [tool, glyphName]);
  // Shape Builder regions: the selected closed shapes, or all of them, whenever the outline changes.
  useEffect(() => {
    if (tool !== "shapeBuilder") {
      setBuilder(null);
      return;
    }
    const chosen = [...selectedContours(sel)].filter((ci) => contours[ci]?.closed);
    const picked = (chosen.length ? chosen : contours.map((ct, ci) => (ct.closed ? ci : -1)).filter((ci) => ci >= 0)).sort((a, b) => a - b);
    if (!picked.length) {
      setBuilder(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      engine
        .shapeRegions(fontId, glyphName, picked, layer)
        .then((r) => live && setBuilder({ picked, regions: r.regions.map((x) => x.contours) }))
        .catch(() => live && setBuilder(null));
    }, 60);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, contours, fontId, glyphName, layer]);
  useEffect(() => {
    engine.layers(fontId).then(setLayers).catch(() => setLayers([]));
  }, [fontId]);
  useEffect(() => {
    load(false);
  }, [load]);
  const firstRevision = useRef(revision);
  useEffect(() => {
    if (revision !== firstRevision.current) load(true);
  }, [revision, load]);

  // -- view ---------------------------------------------------------------------
  const fit = useCallback(() => {
    if (!size.w || !size.h) return;
    const span = ascent + descent;
    const w = Math.max(width, unitsPerEm * 0.4);
    const scale = Math.min((size.h * 0.78) / span, (size.w * 0.7) / w);
    const center = (ascent - descent) / 2;
    setView({ scale, ox: size.w / 2 - (width / 2) * scale, oy: size.h / 2 + center * scale });
  }, [size, ascent, descent, width, unitsPerEm]);

  const fitted = useRef(false);
  useEffect(() => {
    if (!fitted.current && size.w && data) {
      fitted.current = true;
      fit();
    }
  }, [size, data, fit]);
  useEffect(() => {
    fitted.current = false;
  }, [glyphName]);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toFont = useCallback(
    (sx: number, sy: number) => (view ? { x: (sx - view.ox) / view.scale, y: (view.oy - sy) / view.scale } : { x: 0, y: 0 }),
    [view],
  );

  // Wheel as in Illustrator: scroll pans, Shift+scroll pans sideways, Alt+scroll zooms around the cursor.
  // A touchpad pinch arrives as Ctrl+wheel and zooms too. Non-passive so the page doesn't scroll.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (!e.altKey && !e.ctrlKey) {
        const [px, py] = e.shiftKey && !dx ? [dy, 0] : [dx, dy];
        setView((v) => (v ? { ...v, ox: v.ox - px, oy: v.oy - py } : v));
        return;
      }
      const r = el.getBoundingClientRect();
      const cx = e.clientX - r.left;
      const cy = e.clientY - r.top;
      // Alt+wheel can come through as a horizontal delta on some systems.
      const amount = dy || dx;
      setView((v) => {
        if (!v) return v;
        const scale = Math.min(40, Math.max(0.01, v.scale * Math.exp(-amount * (e.ctrlKey ? 0.01 : 0.0015))));
        const k = scale / v.scale;
        return { scale, ox: cx - (cx - v.ox) * k, oy: cy - (cy - v.oy) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  /** Zoom by `k` around a point on screen (the middle of the canvas by default). */
  const zoomAt = (k: number, cx = size.w / 2, cy = size.h / 2) =>
    setView((v) => {
      if (!v) return v;
      const scale = Math.min(40, Math.max(0.01, v.scale * k));
      const r = scale / v.scale;
      return { scale, ox: cx - (cx - v.ox) * r, oy: cy - (cy - v.oy) * r };
    });
  const zoomBy = (k: number) => zoomAt(k);
  /** 1 font unit = 1 pixel, keeping the middle of the canvas in place. */
  const actualSize = () => view && zoomAt(1 / view.scale);

  // -- committing ---------------------------------------------------------------
  const commit = useCallback(
    (next: Contour[], label: string) => {
      setContours(next);
      commitChain.current = commitChain.current.then(async () => {
        try {
          const g = await engine.setOutline(fontId, glyphName, next, { layer, label });
          setData(g);
          setHistory(fontId, g.history);
          // Quadratic layers convert cubic input, so take the engine's points when the shape of the data changed.
          const sameShape =
            g.contours.length === next.length && g.contours.every((c, i) => c.points.length === next[i].points.length);
          if (!sameShape) setContours(g.contours);
        } catch (err) {
          useApp.setState({ error: err instanceof Error ? err.message : String(err) });
          load(false);
        }
      });
    },
    [fontId, glyphName, layer, setHistory, load],
  );

  const commitWidth = useCallback(
    (value: number) => {
      const w = Math.max(0, Math.round(value));
      setWidth(w);
      commitChain.current = commitChain.current.then(async () => {
        try {
          const g = await engine.setWidth(fontId, glyphName, w);
          setHistory(fontId, g.history);
        } catch (err) {
          useApp.setState({ error: err instanceof Error ? err.message : String(err) });
        }
      });
    },
    [fontId, glyphName, setHistory],
  );

  // -- hit testing --------------------------------------------------------------
  const hitPoint = useCallback(
    (sx: number, sy: number): [number, number] | null => {
      if (!view) return null;
      let best: [number, number] | null = null;
      let bestD = HIT;
      contours.forEach((c, ci) =>
        c.points.forEach((p, pi) => {
          const d = Math.hypot(view.ox + p.x * view.scale - sx, view.oy - p.y * view.scale - sy);
          // Prefer on-curve points when a handle sits on top of its anchor.
          if (d < bestD || (d === bestD && isOn(p))) {
            bestD = d;
            best = [ci, pi];
          }
        }),
      );
      return best;
    },
    [contours, view],
  );

  /** Topmost contour under a screen point: on its outline, or inside it when it is closed. */
  const hitContour = useCallback(
    (sx: number, sy: number): number | null => {
      if (!view) return null;
      const ctx = hitCanvas().getContext("2d")!;
      ctx.lineWidth = HIT * 2;
      const tx = (x: number, y: number): [number, number] => [view.ox + x * view.scale, view.oy - y * view.scale];
      for (let ci = contours.length - 1; ci >= 0; ci--) {
        const path = new Path2D();
        traceContour(path, contours[ci], tx);
        if (ctx.isPointInStroke(path, sx, sy) || (contours[ci].closed && ctx.isPointInPath(path, sx, sy, "nonzero"))) return ci;
      }
      return null;
    },
    [contours, view],
  );

  /** The anchor under a screen point. */
  const anchorAt = (sx: number, sy: number): number | null => {
    if (!view || !data) return null;
    for (let ai = data.anchors.length - 1; ai >= 0; ai--) {
      const a = data.anchors[ai];
      if (Math.hypot(view.ox + a.x * view.scale - sx, view.oy - a.y * view.scale - sy) <= HIT) return ai;
    }
    return null;
  };
  /** The component under a screen point, the last one first. */
  const componentAt = (sx: number, sy: number): number | null => {
    if (!view || !data) return null;
    const ctx = hitCanvas().getContext("2d")!;
    const tx = (x: number, y: number): [number, number] => [view.ox + x * view.scale, view.oy - y * view.scale];
    for (let pi = data.componentParts.length - 1; pi >= 0; pi--) {
      const path = new Path2D();
      data.componentParts[pi].forEach((ct) => traceContour(path, ct, tx));
      if (ctx.isPointInPath(path, sx, sy, "nonzero")) return pi;
    }
    return null;
  };

  /** The Tunni line grip under a screen point. */
  const tunniAt = (sx: number, sy: number): { ci: number; seg: Cubic } | null => {
    if (!view) return null;
    for (let ci = contours.length - 1; ci >= 0; ci--) {
      for (const seg of cubicSegments(contours[ci])) {
        const t = tunniLine(contours[ci], seg);
        if (t && Math.hypot(view.ox + t.mid.x * view.scale - sx, view.oy - t.mid.y * view.scale - sy) <= HIT) return { ci, seg };
      }
    }
    return null;
  };

  /** The Shape Builder region under a screen point. */
  const regionAt = useCallback(
    (sx: number, sy: number): number | null => {
      if (!view || !builder) return null;
      const ctx = hitCanvas().getContext("2d")!;
      const tx = (x: number, y: number): [number, number] => [view.ox + x * view.scale, view.oy - y * view.scale];
      for (let ri = 0; ri < builder.regions.length; ri++) {
        const path = new Path2D();
        builder.regions[ri].forEach((ct) => traceContour(path, ct, tx));
        if (ctx.isPointInPath(path, sx, sy, "nonzero")) return ri;
      }
      return null;
    },
    [builder, view],
  );
  const regionsAlong = (points: Pt[]): number[] => {
    if (!view) return [];
    const hit = new Set<number>();
    points.forEach((p) => {
      const r = regionAt(view.ox + p.x * view.scale, view.oy - p.y * view.scale);
      if (r !== null) hit.add(r);
    });
    return [...hit];
  };

  // -- transforms ---------------------------------------------------------------
  const selBox: Box | null = sel.size ? selectionBounds(contours, sel) : null;
  const alignCount = sel.size ? alignObjectCount(contours, sel) : 0;
  // The one selected point, for the Point section of the panel.
  const onePoint = (() => {
    if (sel.size !== 1) return null;
    const [ci, pi] = parseKey([...sel][0]);
    const p = contours[ci]?.points[pi];
    return p ? { ci, pi, p, handles: isOn(p) ? handlesOf(contours[ci], pi).length : 0 } : null;
  })();
  const toScreenPt = (p: Pt): Pt => (view ? { x: view.ox + p.x * view.scale, y: view.oy - p.y * view.scale } : p);
  // The Rotate, Reflect and Scale tools work around this point; Alt+click moves it, a new selection resets it.
  const [refPoint, setRefPoint] = useState<Pt | null>(null);
  const [hover, setHover] = useState<{ sx: number; sy: number } | null>(null); // screen pointer, for the Free Transform cursor
  useEffect(() => setRefPoint(null), [sel]);

  const transformFor = (d: Extract<Drag, { kind: "transform" }>, f: Pt, e: React.MouseEvent): Transform | null => {
    switch (d.op) {
      case "scale": return scaleFromHandle(d.box, d.handle!, f, { proportional: e.shiftKey, fromCenter: e.altKey });
      case "skew": return skewFromHandle(d.box, d.handle!, d.from, f);
      case "rotate": return rotateAround(d.origin, d.from, f, e.shiftKey);
      case "reflect": return Math.hypot(f.x - d.origin.x, f.y - d.origin.y) > 0 ? reflectAround(d.origin, f, e.shiftKey) : null;
      case "scaleTool": return scaleAround(d.origin, d.from, f, e.shiftKey);
    }
  };

  const pos = (e: React.MouseEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  };

  // -- mouse --------------------------------------------------------------------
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

    if (tool === "pointReduce") {
      setPen(NO_PEN);
      setSel(new Set());
      const picked = brushPoints(contours, sx, sy, sx, sy, new Set());
      setDrag({ kind: "reduce", base: contours, picked, sx, sy });
      setContours(reducePoints(contours, picked, reduceTol));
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

    if (tool === "deleteAnchor") {
      if (hit && isOn(contours[hit[0]].points[hit[1]])) {
        setSel(new Set());
        commit(removeAnchorKeepShape(contours, hit[0], hit[1]), "Delete anchor point");
      }
      return;
    }

    if (tool === "anchorPoint") {
      if (!hit) return;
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
        if (e.altKey) {
          setRefPoint({ x: Math.round(f.x), y: Math.round(f.y) });
          return;
        }
        const op: TransformOp = tool === "scale" ? "scaleTool" : tool === "rotate" ? "rotate" : "reflect";
        setDrag({ kind: "transform", op, handle: null, box: selBox, origin: refPoint ?? boxCenter(selBox), from: f, base: contours, moved: false });
        return;
      }
    }

    if (picksContours(tool)) {
      const ci = hit ? hit[0] : hitContour(sx, sy);
      if (ci != null) {
        const current = selectedContours(sel);
        let chosen = new Set(current);
        if (e.shiftKey) {
          if (chosen.has(ci)) {
            chosen.delete(ci);
            setSel(contourKeys(contours, chosen));
            return;
          }
          chosen.add(ci);
        } else if (!chosen.has(ci)) {
          chosen = new Set([ci]);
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
        const r = penClose(contours, pen);
        setPen(r.pen);
        commit(r.contours, "Close contour");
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
      setContours(r.contours);
      setPen(r.pen);
      setSel(new Set([key(r.pen.contour, r.contours[r.pen.contour].points.length - 1)]));
      setDrag({ kind: "pen", sx, sy, dragging: false });
      return;
    }

    if (hit) {
      const k = key(...hit);
      let next = new Set(sel);
      if (e.shiftKey) {
        if (next.has(k)) {
          next.delete(k);
          setSel(next);
          return;
        }
        next.add(k);
      } else if (!next.has(k)) {
        next = new Set([k]);
      }
      setSel(next);
      const p = contours[hit[0]].points[hit[1]];
      if (!isOn(p) && next.size === 1) setDrag({ kind: "handle", ci: hit[0], pi: hit[1], base: contours, moved: false });
      else setDrag({ kind: "move", sx, sy, base: contours, moved: false });
      return;
    }
    if (Math.abs(sx - (view.ox + width * view.scale)) <= 4) {
      setDrag({ kind: "width", base: width });
      return;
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
    if (!drag) return;
    switch (drag.kind) {
      case "pan":
        setView({ ...view, ox: drag.ox + sx - drag.sx, oy: drag.oy + sy - drag.sy });
        break;
      case "move": {
        let dx = (sx - drag.sx) / view.scale;
        let dy = (drag.sy - sy) / view.scale;
        // Shift keeps the move at a multiple of 45°; it then isn't snapped, which would bend it off that line.
        if (e.shiftKey) ({ dx, dy } = constrainMove(dx, dy));
        const grab = drag.grab === undefined ? grabPoint(drag.base, toFont(drag.sx, drag.sy)) : drag.grab;
        if (grab && !e.shiftKey) {
          const s = snapAt({ x: grab.x + dx, y: grab.y + dy }, sel, drag.base);
          dx = s.x - grab.x;
          dy = s.y - grab.y;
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
      case "anchor": {
        const a = drag.base[drag.ci].points[drag.pi];
        if (!drag.moved && Math.hypot(f.x - a.x, f.y - a.y) * view.scale < 3) break;
        const at = e.shiftKey ? constrain45(a.x, a.y, f.x, f.y) : f;
        setContours(pullHandles(drag.base, drag.ci, drag.pi, at.x, at.y));
        if (!drag.moved) setDrag({ ...drag, moved: true });
        break;
      }
      case "transform": {
        const tr = transformFor(drag, f, e);
        if (tr) setContours(transformSelection(drag.base, sel, tr.m, tr.ox, tr.oy));
        if (!drag.moved) setDrag({ ...drag, moved: true });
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
        if (picked.size !== drag.picked.size) setContours(reducePoints(drag.base, picked, reduceTol));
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
      case "pen":
        if (drag.dragging || Math.hypot(sx - drag.sx, sy - drag.sy) > 3) {
          const c = contours[pen.contour];
          const p = c?.points[c.points.length - 1];
          const at = e.shiftKey && p ? constrain45(p.x, p.y, f.x, f.y) : f;
          const r = penDrag(contours, pen, at.x, at.y);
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
    } else if ((drag.kind === "move" || drag.kind === "handle") && drag.moved) {
      const label = drag.kind === "handle" ? "Move handle" : drag.revert ? "Duplicate contours" : tool === "selection" ? "Move contours" : "Move points";
      commit(contours, label);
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
    } else if (drag.kind === "anchor") {
      if (drag.moved) commit(contours, "Convert to smooth point");
      else commit(retractHandles(drag.base, drag.ci, drag.pi), "Convert to corner point");
    } else if (drag.kind === "transform" && drag.moved) {
      commit(contours, TRANSFORM_LABELS[drag.op]);
    } else if (drag.kind === "shape") {
      const [x0, y0, x1, y1] = shapeBox(drag.fx, drag.fy, drag.ex, drag.ey, drag.square, drag.center);
      if (x1 - x0 >= 1 && y1 - y0 >= 1) {
        const shape = drag.shape === "rectangle" ? rectangleContour(x0, y0, x1, y1) : ellipseContour(x0, y0, x1, y1);
        const next = [...clone(contours), shape];
        setSel(contourKeys(next, [next.length - 1]));
        commit(next, drag.shape === "rectangle" ? "Draw rectangle" : "Draw ellipse");
      }
    } else if (drag.kind === "measure") {
      if (measure && Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y) * view.scale < 2) setMeasure(null);
    } else if (drag.kind === "reduce") {
      if (contours !== drag.base) commit(contours, "Reduce points");
    } else if (drag.kind === "trail" && tool === "pencil") {
      const drawn = view ? fitPencil(drag.points, pencilSmooth / view.scale, 10 / view.scale) : null;
      if (drawn && view) {
        // Starting or ending on an end of an open path carries that path on instead of drawing a new one.
        const joined = continueStroke(contours, drawn, HIT / view.scale);
        const next = joined ? joined.contours : [...contours, drawn];
        setSel(contourKeys(next, [joined ? joined.index : contours.length]));
        commit(next, joined ? "Continue path with pencil" : "Draw with pencil");
      }
    } else if (drag.kind === "trail" && tool === "shapeBuilder") {
      runBuild(regionsAlong(drag.points), e.altKey || builderRemove.current);
    } else if (drag.kind === "trail" && tool === "brush") {
      runBrush(drag.points, !e.altKey);
    } else if (drag.kind === "trail") {
      runCut(drag.points);
    } else if (drag.kind === "pen") {
      commit(contours, "Draw");
    } else if (drag.kind === "width" && width !== drag.base) {
      commitWidth(width);
    } else if (drag.kind === "marquee") {
      const [x0, x1] = [Math.min(drag.sx, drag.ex), Math.max(drag.sx, drag.ex)];
      const [y0, y1] = [Math.min(drag.sy, drag.ey), Math.max(drag.sy, drag.ey)];
      const next = new Set(drag.additive ? sel : []);
      contours.forEach((c, ci) =>
        c.points.forEach((p, pi) => {
          const px = view.ox + p.x * view.scale;
          const py = view.oy - p.y * view.scale;
          if (px >= x0 && px <= x1 && py >= y0 && py <= y1) next.add(key(ci, pi));
        }),
      );
      // The Selection tool takes every contour the marquee touches as a whole.
      setSel(picksContours(tool) ? contourKeys(contours, selectedContours(next)) : next);
    }
    setDrag(null);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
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

  // -- keyboard -----------------------------------------------------------------
  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Alt") setAltDown(true);
    if (e.key === " ") {
      setSpaceDown(true);
      e.preventDefault();
      return;
    }
    const action = actionFor(e);
    // Copy, cut and paste run from the browser's own clipboard events (see clipboardRef), which need no permission.
    if (action === "edit.copy" || action === "edit.cut" || action === "edit.paste") return;
    if (action) {
      e.preventDefault();
      runAction(action);
      return;
    }
    if (mod) return; // leave Ctrl+Z, Ctrl+S, ... to the app shortcuts
    if ((tool === "eraser" || tool === "pointReduce" || tool === "brush") && (e.key === "[" || e.key === "]")) {
      e.preventDefault();
      const dir = e.key === "]" ? 1 : -1;
      if (tool === "eraser") setEraserSize(stepSize(ERASER_SIZES, eraserSize, dir));
      else if (tool === "brush") setBrushSize(stepSize(BRUSH_SIZES, brushSize, dir));
      else setReduceSize(stepSize(REDUCE_SIZES, reduceSize, dir));
      return;
    }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && sel.size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      commit(moveSelection(contours, sel, arrows[e.key][0] * step, arrows[e.key][1] * step), "Nudge points");
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && !sel.size && data && (selComp !== null || selAnchor !== null)) {
      e.preventDefault();
      if (selComp !== null && data.components[selComp]) removeComponent(selComp);
      else if (selAnchor !== null && data.anchors[selAnchor]) removeAnchor(selAnchor);
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && sel.size) {
      e.preventDefault();
      const next = deleteSelection(contours, sel);
      setSel(new Set());
      setPen(NO_PEN);
      commit(next, "Delete points");
      return;
    }
    if (e.key === "Escape") {
      if (measure) setMeasure(null);
      else if (pen.contour >= 0) setPen(NO_PEN);
      else if (sel.size) setSel(new Set());
      else closeGlyph();
      return;
    }
  };

  const chooseTool = (t: Tool) => {
    if (t !== "pen") setPen(NO_PEN);
    setTool(t);
  };

  const runAction = (action: ActionId) => {
    if (action.startsWith("tool.")) return chooseTool(action.slice(5) as Tool);
    switch (action) {
      case "view.zoomIn": return zoomBy(1.25);
      case "view.zoomOut": return zoomBy(0.8);
      case "view.fit": return fit();
      case "view.snap": return useEditorBus.getState().toggleSnap();
      case "view.grid": return useEditorBus.getState().toggleGrid();
      case "view.tunni": return useEditorBus.getState().toggleTunni();
      case "view.comb": return useEditorBus.getState().toggleComb();
      case "path.balance":
      case "path.harmonize": {
        if (!sel.size) {
          useApp.setState({ error: action === "path.balance" ? "Select points or contours to balance their curve handles." : "Select smooth points to harmonize." });
          return;
        }
        const next = action === "path.balance" ? balanceHandles(contours, sel) : harmonize(contours, sel);
        return commit(next, action === "path.balance" ? "Balance handles" : "Harmonize");
      }
      case "view.actualSize": return actualSize();
      case "edit.copy": return void copySelection(false);
      case "edit.cut": return void copySelection(true);
      case "edit.paste": return void pasteClipboard();
      case "edit.selectAll": return setSel(new Set(contours.flatMap((c, ci) => c.points.map((_, pi) => key(ci, pi)))));
      case "path.join": {
        const next = joinEnds(contours, sel);
        if (!next) {
          useApp.setState({ error: "To join, select two open end points: both ends of one open contour, or one end of each of two." });
          return;
        }
        setSel(new Set());
        return commit(next, "Join");
      }
    }
  };

  const onKeyUp = (e: React.KeyboardEvent) => {
    if (e.key === " ") setSpaceDown(false);
    if (e.key === "Alt") setAltDown(false);
  };

  // -- drawing ------------------------------------------------------------------
  const otherLayerContours = useMemo(
    () => (data ? Object.entries(data.otherLayers).flatMap(([, cs]) => cs) : []),
    [data],
  );

  useLayoutEffect(() => {
    drawGlyphCanvas(canvasRef.current, {
      size, view, tool, drag, cursor, contours, width, sel, pen, data, bg, bgImg, gridOn, gridStep, shift, snapLine, ascent, descent, unitsPerEm, xHeight, capHeight, altDown, spaceDown, selComp, selAnchor, otherLayerContours, measure, hover, eraserSize, brushSize, reduceSize, builder, builderRemove: builderRemove.current, tunniOn, combOn, combScale, refPoint, guides, regionAt, regionsAlong
    });
  });

  // -- Pathfinder and Path menu (run by the engine) -------------------------------
  const pickedContours = [...selectedContours(sel)].filter((ci) => contours[ci]).sort((a, b) => a - b);
  const canPathfind = pickedContours.length >= 2 && pickedContours.every((ci) => contours[ci].closed);
  const runPathOp = (op: PathOp) => {
    const target = pickedContours.length ? pickedContours : undefined; // the Path menu works on all when none is picked
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await engine.pathOp(fontId, glyphName, op, { contours: target, layer });
        setData(g);
        setContours(g.contours);
        setHistory(fontId, g.history);
        setPen(NO_PEN);
        setSel(target ? contourKeys(g.contours, g.resultContours) : new Set());
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

  /** Offset path, or Outline stroke at the distance as width, on the picked contours (all when none is picked). */
  const runOffset = (stroke: boolean) => {
    const target = pickedContours.length ? pickedContours : undefined;
    const amount = stroke ? Math.abs(offsetDistance) : offsetDistance;
    if (!amount) return;
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = stroke
          ? await engine.outlineStroke(fontId, glyphName, amount, offsetJoin, target, layer)
          : await engine.offset(fontId, glyphName, amount, offsetJoin, target, layer);
        setData(g);
        setContours(g.contours);
        setHistory(fontId, g.history);
        setPen(NO_PEN);
        setSel(contourKeys(g.contours, g.resultContours));
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

  // -- Components and anchors (run by the engine) ----------------------------------
  const runGlyphOp = (op: () => Promise<GlyphData>, after?: (g: GlyphData) => void) => {
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await op();
        setData(g);
        setContours(g.contours);
        setHistory(fontId, g.history);
        after?.(g);
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };
  const withComponents = (change: (list: GlyphComponent[]) => GlyphComponent[]) =>
    data && runGlyphOp(() => engine.setComponents(fontId, glyphName, change(data.components.map((c) => ({ ...c, transform: [...c.transform] })))));
  const moveComponent = (i: number, dx: number, dy: number) =>
    withComponents((list) => list.map((c, k) => (k === i ? { ...c, transform: [...c.transform.slice(0, 4), c.transform[4] + dx, c.transform[5] + dy] } : c)));
  const placeComponent = (i: number, axis: "x" | "y", v: number) =>
    withComponents((list) => list.map((c, k) => (k === i ? { ...c, transform: c.transform.map((t, n) => (n === (axis === "x" ? 4 : 5) ? Math.round(v) : t)) } : c)));
  /** The middle of a component's outline as placed: scaling, turning and flipping keep it where it is. */
  const componentCentre = (i: number) => {
    const b = outlineBounds(data?.componentParts[i] ?? []);
    const t = data?.components[i]?.transform ?? [1, 0, 0, 1, 0, 0];
    return b ? { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 } : { x: t[4], y: t[5] };
  };
  const reshapeComponent = (i: number, change: Partial<Shape>) =>
    withComponents((list) =>
      list.map((c, k) => (k === i ? { ...c, transform: withShape(c.transform, { ...readShape(c.transform), ...change }, componentCentre(i)) } : c)),
    );
  const flipComponent = (i: number, axis: "x" | "y") =>
    withComponents((list) => list.map((c, k) => (k === i ? { ...c, transform: flipped(c.transform, axis, componentCentre(i)) } : c)));
  const removeComponent = (i: number) => {
    setSelComp(null);
    withComponents((list) => list.filter((_, k) => k !== i));
  };
  const addComponent = () => {
    const name = newComponent.trim();
    if (!name) return;
    runGlyphOp(() => engine.addComponent(fontId, glyphName, name), (g) => {
      setSelComp(g.components.length - 1);
      setSelAnchor(null);
      setNewComponent("");
    });
  };
  const decompose = (i: number | null) => {
    setSelComp(null);
    runGlyphOp(() => engine.decompose(fontId, glyphName, i === null ? undefined : [i]));
  };
  const withAnchors = (change: (list: GlyphAnchor[]) => GlyphAnchor[]) =>
    data && runGlyphOp(() => engine.setAnchors(fontId, glyphName, change(data.anchors.map((a) => ({ ...a })))));
  const changeAnchor = (i: number, a: GlyphAnchor) => withAnchors((list) => list.map((x, k) => (k === i ? a : x)));
  const removeAnchor = (i: number) => {
    setSelAnchor(null);
    withAnchors((list) => list.filter((_, k) => k !== i));
  };
  const addGlyphAnchor = () => {
    const name = newAnchor.name.trim();
    if (!name || !data) return;
    // A base anchor goes above the glyph, a mark anchor at its foot, both centred on the advance width.
    const top = Math.max(capHeight || ascent * 0.7, ...(data.bbox ? [data.bbox[3]] : [])) + 20;
    const y = newAnchor.type === "mark" ? (data.bbox ? data.bbox[1] : 0) : Math.round(top);
    withAnchors((list) => [...list, { name, type: newAnchor.type, x: Math.round(width / 2), y }]);
    setSelAnchor(data.anchors.length);
    setSelComp(null);
  };

  // -- Background image and auto-trace ------------------------------------------
  /** Pick an image file; `keep` keeps the current placement (to find a moved image again). */
  const placeImage = async (keep = false) => {
    const path = await openDialog({
      multiple: false,
      directory: false,
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"] }],
    });
    if (!path || Array.isArray(path)) return;
    try {
      const { dataUrl: src, name } = await engine.readImage(path);
      imageCache.set(path, src);
      const img = new Image();
      img.onload = () => {
        if (keep && bg) return setBg({ ...bg, path });
        // Fill the height from descender to ascender, centred on the advance width.
        const height = ascent + descent;
        const w = (img.width / img.height) * height;
        setBg({ path, x: Math.round((width - w) / 2), y: -descent, height, opacity: bg?.opacity ?? 0.35, threshold: bg?.threshold ?? 128 });
      };
      img.onerror = () => useApp.setState({ error: `Couldn't read ${name} as an image` });
      img.src = src;
    } catch (err) {
      useApp.setState({ error: err instanceof Error ? err.message : String(err) });
    }
  };
  const traceImage = () => {
    if (!bg || !bgImg) return;
    // Trace at most about a thousand pixels on the long side: finer adds points, not quality.
    const k = Math.min(1, 1000 / Math.max(bgImg.width, bgImg.height));
    const w = Math.max(1, Math.round(bgImg.width * k)), h = Math.max(1, Math.round(bgImg.height * k));
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const cx = cv.getContext("2d", { willReadFrequently: true })!;
    cx.drawImage(bgImg, 0, 0, w, h);
    const ink = inkMask(cx.getImageData(0, 0, w, h).data, w, h, bg.threshold);
    // Curves may stray about 0.4% of the image height (4 units on a 1000-unit em): close enough to see no
    // difference, loose enough to keep the point count low.
    const scale = bg.height / h;
    const traced = traceMask(ink, w, h, { scale, origin: { x: bg.x, y: bg.y }, tolerance: Math.max(1.2, (bg.height * 0.004) / scale) });
    if (!traced.length) {
      useApp.setState({ error: "Nothing dark enough to trace: raise the threshold" });
      return;
    }
    setSel(new Set());
    commit([...contours, ...traced], "Auto-trace");
  };

  /** Round corners or cut ink traps at the selected corner points. */
  const runCorners = (trap: boolean) => {
    const r = trap ? inkTraps(contours, sel, cornerSize, trapDepth) : roundCorners(contours, sel, cornerSize);
    if (!r.changed) {
      useApp.setState({
        error: trap
          ? "Select inner corner points (where the outline turns into the shape) to cut ink traps."
          : "Select corner points to round. Smooth points are left as they are.",
      });
      return;
    }
    setSel(new Set());
    commit(r.contours, trap ? "Ink trap" : "Round corners");
  };

  // -- Clipboard: SVG both ways, so shapes travel between glyphs and to and from vector apps ----
  const pickedForCopy = () => [...selectedContours(sel)].filter((ci) => contours[ci]).sort((a, b) => a - b);
  const copyText = (): string | null => {
    const picked = pickedForCopy();
    return picked.length ? contoursToSvg(picked.map((ci) => contours[ci])) : null;
  };
  const removeCopied = () => {
    const picked = pickedForCopy();
    setSel(new Set());
    setPen(NO_PEN);
    commit(contours.filter((_, ci) => !picked.includes(ci)), "Cut");
  };
  const pasteText = async (text: string) => {
    const at = text.indexOf("<svg");
    if (at < 0) {
      useApp.setState({ error: "Nothing to paste: copy shapes here, or copy SVG code in Illustrator or another vector app." });
      return;
    }
    try {
      const quadratic = layers.find((l) => l.name === layer)?.quadratic ?? false;
      const { contours: pasted } = await engine.svgToContours(text.slice(at), quadratic);
      if (!pasted.length) {
        useApp.setState({ error: "The SVG has no shapes to paste." });
        return;
      }
      const placed = placePasted(pasted, isOwnSvg(text));
      const next = [...contours, ...placed];
      setPen(NO_PEN);
      setSel(contourKeys(next, placed.map((_, i) => contours.length + i)));
      commit(next, "Paste");
    } catch (err) {
      useApp.setState({ error: `Could not paste: ${err instanceof Error ? err.message : String(err)}` });
    }
  };
  // From the menu: the async clipboard API (reading may ask the system for permission).
  const copySelection = async (cut: boolean) => {
    const text = copyText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (cut) removeCopied();
    } catch (err) {
      useApp.setState({ error: `Could not copy: ${err instanceof Error ? err.message : String(err)}` });
    }
  };
  const pasteClipboard = async () => {
    try {
      await pasteText(await navigator.clipboard.readText());
    } catch (err) {
      useApp.setState({ error: `Could not read the clipboard: ${err instanceof Error ? err.message : String(err)}. Press Ctrl+V instead.` });
    }
  };
  // From the keyboard: the browser's copy, cut and paste events.
  const clipboardRef = useRef({ copyText, removeCopied, pasteText });
  clipboardRef.current = { copyText, removeCopied, pasteText };
  useEffect(() => {
    const inField = (e: Event) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    };
    const onCopy = (e: ClipboardEvent, cut: boolean) => {
      if (inField(e)) return;
      const text = clipboardRef.current.copyText();
      if (!text || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData("text/plain", text);
      e.clipboardData.setData("image/svg+xml", text);
      if (cut) clipboardRef.current.removeCopied();
    };
    const copy = (e: ClipboardEvent) => onCopy(e, false);
    const cut = (e: ClipboardEvent) => onCopy(e, true);
    const paste = (e: ClipboardEvent) => {
      if (inField(e) || !e.clipboardData) return;
      const text = e.clipboardData.getData("image/svg+xml") || e.clipboardData.getData("text/plain");
      e.preventDefault();
      void clipboardRef.current.pasteText(text);
    };
    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    document.addEventListener("paste", paste);
    return () => {
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", cut);
      document.removeEventListener("paste", paste);
    };
  }, []);

  // -- Snapping ------------------------------------------------------------------------------
  /** `p` pulled onto a guide, metric line, sidebearing or still point within 6 px; shows the snap line. */
  const snapAt = (p: Pt, moving: Set<PointKey>, base: Contour[]): Pt => {
    if ((!snapOn && !gridOn) || !view) {
      setSnapLine(null);
      return p;
    }
    const metrics = [0, ascent, -descent, ...(xHeight ? [xHeight] : []), ...(capHeight ? [capHeight] : [])];
    const targets = snapOn
      ? snapTargets({ contours: base, moving, guides: [...guides.glyph, ...guides.font], metrics, width })
      : { xs: [], ys: [] };
    let s = snapPoint(p, targets, 6, view.scale);
    setSnapLine(s.snapX == null && s.snapY == null ? null : { x: s.snapX, y: s.snapY });
    if (gridOn) s = snapToGrid(s, gridStep);
    return { x: s.x, y: s.y };
  };
  /** The selected on-curve point nearest to `f`: the point a move drags and snaps. */
  const grabPoint = (base: Contour[], f: Pt): Pt | null => {
    let best: Pt | null = null;
    let bestD = Infinity;
    for (const k of sel) {
      const [ci, pi] = parseKey(k);
      const p = base[ci]?.points[pi];
      if (!p || !isOn(p)) continue;
      const d = Math.hypot(p.x - f.x, p.y - f.y);
      if (d < bestD) [best, bestD] = [{ x: p.x, y: p.y }, d];
    }
    return best;
  };

  // -- Guides (stored by the engine: glyph guides with the glyph, font guides in the font) --
  const guideAt = (fx: number, fy: number): { scope: GuideScope; index: number } | null => {
    if (!view) return null;
    for (const scope of ["glyph", "font"] as const) {
      const i = guides[scope].findIndex((g) => guideDistance(g, fx, fy, view.scale) <= 4);
      if (i >= 0) return { scope, index: i };
    }
    return null;
  };
  const saveGuides = (scope: GuideScope, list: Guide[], _label: string) => {
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await engine.setGuides(fontId, glyphName, scope, list);
        setData(g);
        setHistory(fontId, g.history);
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

  // -- Knife and Eraser (run by the engine) ---------------------------------------------
  const runCut = (points: Pt[]) => {
    // Mouse moves give a point every few pixels; keep only those that bend the line.
    const kept = view ? simplifyPolyline(points, 1.5 / view.scale) : points;
    const path = kept.map((p): [number, number] => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
    if (tool === "knife") {
      const [a, b] = [points[0], points[points.length - 1]];
      if (points.length < 2 || !view || Math.hypot(b.x - a.x, b.y - a.y) * view.scale < 4) return;
    }
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = tool === "knife" ? await engine.knife(fontId, glyphName, path, layer) : await engine.erase(fontId, glyphName, path, eraserSize, layer);
        if (!g.changed) return;
        setData(g);
        setContours(g.contours);
        setHistory(fontId, g.history);
        setSel(new Set());
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };
  const runBuild = (regions: number[], remove: boolean) => {
    if (!builder || !regions.length) return;
    const { picked } = builder;
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await engine.buildShapes(fontId, glyphName, picked, remove ? [] : regions, remove ? regions : [], layer);
        setData(g);
        setContours(g.contours);
        setHistory(fontId, g.history);
        setSel(new Set());
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };
  const runBrush = (points: Pt[], merge: boolean) => {
    if (!view) return;
    // The centre line: the stroke smoothed like a pencil stroke (never closed); a click paints a round dot.
    const p0 = points[0];
    const centre = fitPencil(points, pencilSmooth / view.scale, -1) ?? {
      closed: false,
      points: [{ x: p0.x, y: p0.y, type: "move" as const }, { x: p0.x + 0.5, y: p0.y, type: "line" as const }],
    };
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await engine.brush(fontId, glyphName, centre, brushSize, merge, layer);
        setData(g);
        setContours(g.contours);
        setHistory(fontId, g.history);
        setSel(contourKeys(g.contours, g.resultContours));
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };
  /** On-curve points of `base` the Point Reduce brush swept over, moving from (ax, ay) to (sx, sy) on screen, added to `picked`. */
  const brushPoints = (base: Contour[], ax: number, ay: number, sx: number, sy: number, picked: Set<PointKey>): Set<PointKey> => {
    if (!view) return picked;
    const r = reduceSize / 2;
    let next = picked;
    base.forEach((c, ci) =>
      c.points.forEach((p, pi) => {
        const k = key(ci, pi);
        if (!isOn(p) || picked.has(k)) return;
        const [px, py] = [view.ox + p.x * view.scale, view.oy - p.y * view.scale];
        const [dx, dy] = [sx - ax, sy - ay];
        const len2 = dx * dx + dy * dy;
        const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
        if (Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) > r) return;
        if (next === picked) next = new Set(picked);
        next.add(k);
      }),
    );
    return next;
  };

  // -- Transform panel: exact numbers for the selection -------------------------------
  const transformBy = (m: [number, number, number, number], ox: number, oy: number, label: string) =>
    commit(transformSelection(contours, sel, m, ox, oy), label);
  const setBoxField = (field: "x" | "y" | "w" | "h", value: number) => {
    if (!selBox) return;
    const [x0, y0, x1, y1] = selBox;
    if (field === "x") return commit(moveSelection(contours, sel, Math.round(value - x0), 0), "Move");
    if (field === "y") return commit(moveSelection(contours, sel, 0, Math.round(value - y0)), "Move");
    const size = field === "w" ? x1 - x0 : y1 - y0;
    if (value <= 0 || size === 0) return;
    const k = value / size;
    transformBy(field === "w" ? scaling(k, 1) : scaling(1, k), x0, y0, "Scale");
  };
  const setPointField = (field: "x" | "y", v: number) => {
    if (!onePoint) return;
    const { ci, pi, p } = onePoint;
    commit(setPointPosition(contours, ci, pi, field === "x" ? v : p.x, field === "y" ? v : p.y), isOn(p) ? "Move point" : "Move handle");
  };
  const setPointSmooth = (smooth: boolean) => {
    if (!onePoint || !!onePoint.p.smooth === smooth) return;
    const { ci, pi } = onePoint;
    commit(smooth ? makeSmooth(contours, ci, pi) : makeCorner(contours, ci, pi), smooth ? "Make point smooth" : "Make point corner");
  };
  const alignTo = (edge: AlignEdge, name: string) =>
    commit(alignSelection(contours, sel, edge, [0, 0, width, capHeight || ascent]), name);
  const distribute = (axis: "x" | "y") =>
    commit(distributeSelection(contours, sel, axis), axis === "x" ? "Distribute horizontally" : "Distribute vertically");
  const flip = (axisDeg: number) => {
    if (!selBox) return;
    const o = boxCenter(selBox);
    transformBy(reflection(axisDeg), o.x, o.y, axisDeg === 90 ? "Flip horizontal" : "Flip vertical");
  };
  const rotateBy = (deg: number) => {
    if (!selBox || !deg) return;
    const o = boxCenter(selBox);
    transformBy(rotation(deg), o.x, o.y, "Rotate");
  };

  // The menu bar sends its commands here and reads what is possible.
  const busRef = useRef<(c: EditorCommand) => void>(() => {});
  busRef.current = (c) =>
    c.kind === "action" ? runAction(c.id) : c.kind === "pathOp" ? runPathOp(c.op) : runOffset(c.kind === "outlineStroke");
  useEffect(() => {
    useEditorBus.setState({ handler: (c) => busRef.current(c) });
    return () => useEditorBus.setState({ handler: null, tool: null, canPathfind: false, hasContours: false, status: null });
  }, []);
  useEffect(() => {
    useEditorBus.setState({ tool, canPathfind, hasContours: contours.length > 0 });
  }, [tool, canPathfind, contours.length]);

  // The status bar shows the tool, the pointer, the selection and the zoom.
  const toolDef = TOOLS.find((t) => t.id === tool);
  const comp = selComp !== null ? data?.components[selComp] : undefined;
  const anchor = selAnchor !== null ? data?.anchors[selAnchor] : undefined;
  const selText = comp
    ? `Component ${comp.glyph}`
    : anchor
      ? `Anchor ${anchor.name}`
      : sel.size
        ? `${sel.size} ${sel.size === 1 ? "point" : "points"}`
        : null;
  const selW = selBox && sel.size > 1 ? Math.round(selBox[2] - selBox[0]) : null;
  const selH = selBox && sel.size > 1 ? Math.round(selBox[3] - selBox[1]) : null;
  const zoomPct = view ? Math.round(view.scale * 100) : 0;
  useEffect(() => {
    useEditorBus.setState({
      status: {
        tool: toolDef?.name ?? "",
        hint: toolDef?.hint ?? "",
        cursor,
        selection: selText,
        size: selW !== null && selH !== null ? { w: selW, h: selH } : null,
        zoom: zoomPct,
      },
    });
  }, [toolDef, cursor, selText, selW, selH, zoomPct]);

  const copyToBackground = () => {
    const back = layers.find((l) => l.background && l.name !== layer)?.name;
    if (!back) return;
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await engine.setOutline(fontId, glyphName, clone(contours), { layer: back, label: `Copy outline to ${back}` });
        setHistory(fontId, g.history);
        setData((d) => (d ? { ...d, otherLayers: { ...d.otherLayers, [back]: g.contours } } : d));
      } catch (err) {
        useApp.setState({ error: err instanceof Error ? err.message : String(err) });
      }
    });
  };

  const freeTransformCursor = () => {
    if (drag?.kind === "transform") return drag.handle ? handleCursor(drag.handle) : "grabbing";
    if (!selBox || !hover) return "default";
    const grab = hitTransformBox(selBox, toScreenPt, hover.sx, hover.sy, HIT);
    return grab?.kind === "handle" ? handleCursor(grab.handle) : grab?.kind === "rotate" ? "alias" : grab?.kind === "inside" ? "move" : "default";
  };
  const guideCursor = (): string | null => {
    if (!view || !hover) return null;
    if (drag?.kind === "guide") return drag.at.angle === 0 ? "ns-resize" : drag.at.angle === 90 ? "ew-resize" : "move";
    if (hover.sy < RULER || hover.sx < RULER) return "default";
    if (tool !== "selection" && tool !== "direct") return null;
    const f = toFont(hover.sx, hover.sy);
    if (hitPoint(hover.sx, hover.sy)) return null;
    const g = guideAt(f.x, f.y);
    if (!g) return null;
    const a = guides[g.scope][g.index].angle;
    return a === 0 ? "ns-resize" : a === 90 ? "ew-resize" : "move";
  };
  const cursorStyle =
    guideCursor() ??
    (drag?.kind === "pan" ? "grabbing"
    : spaceDown || tool === "hand" ? "grab"
    : tool === "zoom" ? (altDown ? "zoom-out" : "zoom-in")
    : tool === "pen" || tool === "rectangle" || tool === "ellipse" || tool === "addAnchor" || tool === "deleteAnchor" || tool === "knife" || tool === "measure" ? "crosshair"
    : tool === "eraser" || tool === "pointReduce" || tool === "brush" ? "none"
    : tool === "freeTransform" ? freeTransformCursor()
    : tool === "rotate" || tool === "reflect" || tool === "scale" ? (selBox ? "crosshair" : "default")
    : "default");
  const backLayer = layers.find((l) => l.background && l.name !== layer);

  return (
    <section className="editor">
      <div className="editor-bar">
        <button className="back" onClick={closeGlyph} title="Back to the font overview (Esc)">All glyphs</button>
        <span className="glyph-title">{glyphName}</span>
        <span className="sep" />
        <label className="bar-field">
          Layer
          <select value={layer} onChange={(e) => setLayer(e.target.value)}>
            {(layers.length ? layers : [{ name: "Fore", background: false, quadratic: false }]).map((l) => (
              <option key={l.name} value={l.name}>{l.name === "Fore" ? "Foreground" : l.name === "Back" ? "Background" : l.name}</option>
            ))}
          </select>
        </label>
        {backLayer ? (
          <button onClick={copyToBackground} title={`Copy this outline to the ${backLayer.name} layer as a reference`} disabled={!contours.length}>
            Copy to background
          </button>
        ) : null}
        <span className="sep" />
        <NumberField label="Width" value={width} onCommit={commitWidth} />
        {gridOn ? (
          <NumberField
            label="Grid"
            value={gridStep}
            onCommit={(v) => useEditorBus.getState().setGridStep(v)}
            title="Grid spacing in font units; points snap to it while Snap to grid is on (View menu)"
          />
        ) : null}
        {combOn ? (
          <NumberField
            label="Comb"
            value={combScale}
            onCommit={(v) => {
              const s = Math.max(0.05, Math.min(50, Math.round(v * 100) / 100));
              setCombScale(s);
              localStorage.setItem("bilic.combScale", String(s));
            }}
            title="Height of the curvature comb's teeth, as a factor"
          />
        ) : null}
        {tool === "brush" ? (
          <NumberField
            label="Size"
            value={brushSize}
            onCommit={(v) => setBrushSize(Math.max(1, Math.min(1000, Math.round(v))))}
            title="Brush width in font units; [ and ] step it"
          />
        ) : null}
        {tool === "pencil" || tool === "brush" ? (
          <NumberField
            label="Smoothing"
            value={pencilSmooth}
            onCommit={(v) => setPencilSmooth(Math.max(0.5, Math.min(30, v)))}
            title="How far, in screen pixels, the curves may stray from your stroke: higher gives fewer points"
          />
        ) : null}
        {tool === "pointReduce" ? (
          <NumberField
            label="Tolerance"
            value={reduceTol}
            onCommit={(v) => setReduceTol(Math.max(0.1, Math.min(100, v)))}
            title="How far, in font units, the outline may move when the brush removes points"
          />
        ) : null}
        <span className="spacer" />
        <button onClick={() => zoomBy(0.8)} title={`Zoom out (${label("view.zoomOut")})`} aria-label="Zoom out">−</button>
        <button onClick={fit} title={`Fit glyph (${label("view.fit")})`}>Fit</button>
        <button onClick={() => zoomBy(1.25)} title={`Zoom in (${label("view.zoomIn")})`} aria-label="Zoom in">+</button>
      </div>
      <div className="editor-body">
      <nav className="tool-rail" role="radiogroup" aria-label="Tools" aria-orientation="vertical">
        {TOOLS.map((t, i) => (
          <Fragment key={t.id}>
            {i > 0 && TOOLS[i - 1].group !== t.group ? <span className="rail-sep" aria-hidden="true" /> : null}
            <button
              role="radio"
              aria-checked={tool === t.id}
              aria-label={`${t.name} (${label(`tool.${t.id}`)})`}
              className={tool === t.id ? "on" : ""}
              onClick={() => {
                chooseTool(t.id);
                canvasRef.current?.focus();
              }}
              title={`${t.name} (${label(`tool.${t.id}`)}): ${t.hint}`}
            >
              <t.Icon size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </Fragment>
        ))}
      </nav>
      <div className="editor-canvas" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          tabIndex={0}
          style={{ cursor: cursorStyle }}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={(e) => {
            setCursor(null);
            setHover(null);
            if (drag) onMouseUp(e);
          }}
          onDoubleClick={onDoubleClick}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={() => {
            setSpaceDown(false);
            setAltDown(false);
          }}
          aria-label={`Outline of ${glyphName}`}
        />
        {data ? (
          <DockPortals
            panels={{
              transform: (
                <TransformPanel
                  onePoint={onePoint}
                  selBox={selBox}
                  setPointField={setPointField}
                  setPointSmooth={setPointSmooth}
                  setBoxField={setBoxField}
                  rotateBy={rotateBy}
                  flip={flip}
                />
              ),
              align: <AlignPanel hasSelection={!!selBox} alignCount={alignCount} alignTo={alignTo} distribute={distribute} />,
              pathfinder: <PathfinderPanel canPathfind={canPathfind} runPathOp={runPathOp} />,
              offset: (
                <OffsetPanel
                  hasContours={contours.length > 0}
                  picked={pickedContours.length > 0}
                  distance={offsetDistance}
                  setDistance={setOffsetDistance}
                  join={offsetJoin}
                  setJoin={setOffsetJoin}
                  runOffset={runOffset}
                />
              ),
              corners: (
                <CornersPanel
                  hasSelection={sel.size > 0}
                  size={cornerSize}
                  setSize={setCornerSize}
                  depth={trapDepth}
                  setDepth={setTrapDepth}
                  runCorners={runCorners}
                />
              ),
              path: <PathPanel hasContours={contours.length > 0} picked={pickedContours.length > 0} runPathOp={runPathOp} />,
              components: (
                <ComponentsPanel
                  components={data.components}
                  selected={selComp}
                  select={(i) => { setSelComp(i); setSelAnchor(null); setSel(new Set()); }}
                  place={placeComponent}
                  reshape={reshapeComponent}
                  flip={flipComponent}
                  decompose={decompose}
                  remove={removeComponent}
                  glyphNames={(doc.grid?.glyphs ?? []).filter((gl) => gl.name !== glyphName).map((gl) => gl.name)}
                  newName={newComponent}
                  setNewName={setNewComponent}
                  add={addComponent}
                />
              ),
              anchors: (
                <AnchorsPanel
                  anchors={data.anchors}
                  selected={selAnchor}
                  select={(i) => { setSelAnchor(i); setSelComp(null); setSel(new Set()); }}
                  change={changeAnchor}
                  remove={removeAnchor}
                  draft={newAnchor}
                  setDraft={setNewAnchor}
                  add={addGlyphAnchor}
                />
              ),
              background: <BackgroundPanel bg={bg} imageLoaded={!!bgImg} setBg={setBg} trace={traceImage} place={placeImage} />,
            }}
          />
        ) : null}
        {data && contours.length === 0 && !data.componentContours.length && (tool === "selection" || tool === "direct") ? (
          <div className="editor-hint">This glyph is empty. Press P to draw with the pen, M for a rectangle or L for an ellipse.</div>
        ) : null}
      </div>
      </div>
    </section>
  );
}
