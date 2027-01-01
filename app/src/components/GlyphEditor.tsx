import { ChevronLeft, CircleMinus, Eye, EyeOff, Link, Scissors, Spline, SquareRoundCorner, Type } from "lucide-react";
import { syncStrokePen } from "../strokePen";
import { sampleText } from "../glyphNames";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cursorsFor, type CursorTheme } from "../editor/cursors";
import { fills, isPlain, isStroked, loadStroke, openPaths, saveStroke, setSkeletons, skeletonState, toggleSkeletons, type StrokeStyle } from "../editor/stroke";
import { profiled, widthOutlines, widthPreview } from "../editor/widthStroke";
import { pathTargets, snapBoxToLines, snapPoint, snapTargets, snapToGrid, snapToOutline, type PathTargets, type PointSnap } from "../editor/snap";
import { balanceHandles, cubicSegments, harmonize, tunniLine, type Cubic } from "../editor/curves";
import { onWidthHandle } from "../editor/widthHandle";
import { cornerWidgets, liveCorners, liveTraps, roundCorners, setCornerRadius as reroundCorners, setInkTraps } from "../editor/corners";
import { fitPencil } from "../editor/pencil";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { inkMask, traceMask } from "../editor/trace";
import { flipped, readShape, withShape, type Shape } from "../editor/componentTransform";
import { contoursToSvg, isOwnSvg, placePasted } from "../editor/clipboard";
import { alignObjectCount, alignSelection, distributeSelection, type AlignEdge } from "../editor/align";
import { engine, type GlyphAnchor, type GlyphBackground, type GlyphComponent, type StrokeJoin, type Contour, type GlyphData, type Guide, type GuideScope, type LayerInfo } from "../engine";
import { revisionKey, useApp, type OpenDoc } from "../store";
import NumberField from "./NumberField";
import PreviewStrip from "./PreviewStrip";
import { stepGlyph } from "../glyphOps";
import { useContextMenu } from "../contextMenu";
import { DockPortals } from "../dock/DockPortals";
import { drawGlyphCanvas } from "./glyphEditor/draw";
import { MasterSwitch, stepMaster, useMasterOutlines } from "./glyphEditor/masters";
import { useColorStack } from "./glyphEditor/colorStack";
import { useColorView } from "../colorView";
import { createMouseHandlers } from "./glyphEditor/mouse";
import { ObjectsPanel } from "./glyphEditor/ObjectsPanel";
import { moveObject, renameObject, setFlag } from "../editor/objects";
import { AlignPanel, AnchorsPanel, BackgroundPanel, ComponentsPanel, CornersPanel, OffsetPanel, PathPanel, PathfinderPanel, TransformPanel } from "./glyphEditor/panels";
import { useDock } from "../dock/dockStore";
import { canonicalOrder, canonicalStart, remapSelection, reorder, setDirection, type Order } from "../editor/contourOrder";
import { keepFill, groupContours, regroupCopies, ungroupContours, averagePoints, IDENTITY, repeatTransform, type RepeatTransform, clone, contourKeys, makeFirst, convertPoints, duplicateContours, cutAtAnchors, removeAnchors, deleteAnchors, isOn, joinEnds, key, makeSmooth, makeCorner, setPointPosition, handlesOf, moveSelection, parseKey, reflection, rotation, scaling, selectedContours, outlineBounds, simplifyPolyline, selectionBounds, traceContour, transformSelection, type PenState, type PointKey } from "../editor/geometry";
import { boxCenter, handleCursor, hitTransformBox, reflectAround, rotateAround, scaleAround, scaleFromHandle, skewFromHandle, type Box, type Transform } from "../editor/transform";
import { actionFor, label, type ActionId } from "../editor/keymap";
import type { PathOp, PathOpOptions } from "../engine";
import { PATH_MENU_OPS, PATHFINDER_OPS, useEditorBus, type EditorCommand } from "../editorBus";

import { TOOLS } from "./glyphEditor/tools";
import { ToolRail } from "./glyphEditor/ToolRail";
import TransformDialog from "./glyphEditor/TransformDialog";
import NameDialog from "./glyphEditor/NameDialog";
import InsertPointDialog from "./glyphEditor/InsertPointDialog";
import { centerBetweenHandles, findIntersections, hvCurve, insertPointAt, makeArc, makeLine, mergeToLine, openContourKeys, pickedSegments, stepPoint, tangent } from "../editor/pointOps";
import { useFindReplace } from "../findReplace";
import { addHintFromPoints, useOpenHints } from "../hints";
import { nameContour, namePoint, onePickedContour, onePickedPoint } from "../editor/names";
import { numericLabel, type NumericOp } from "../editor/numericTransform";
import { BRUSH_SIZES, ERASER_SIZES, HIT, NO_PEN, REDUCE_SIZES, RULER, guideDistance, hitCanvas, stepSize, type Drag, type Pt, type Tool, type View } from "./glyphEditor/shared";

/** Whether a stroke (font units) passes within `reach` of the bounds of an open contour. */
function strokeMeetsOpenPath(contours: Contour[], points: Pt[], reach: number): boolean {
  return contours.some((ct) => {
    if (ct.closed) return false;
    const b = outlineBounds([ct]);
    return !!b && points.some((p) => p.x >= b[0] - reach && p.x <= b[2] + reach && p.y >= b[1] - reach && p.y <= b[3] + reach);
  });
}

/** Images read for backgrounds, by file: glyph updates don't read the same file again. */
const imageCache = new Map<string, string>();

/** The app theme, following the data-theme attribute the theme switch sets. */
function useCursorTheme(): CursorTheme {
  const read = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  const [theme, setTheme] = useState<CursorTheme>(read);
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(read()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return theme;
}

const PEN_TOOLS = new Set<Tool>(["pen", "addAnchor", "deleteAnchor", "anchorPoint"]);

/** The Layer list's last entry: copies the outline to the background layer instead of switching to it. */
const COPY_TO_BACK = "\u0000copy";

/** The last move or transform in any glyph, for Repeat transform (Ctrl+D); kept across glyphs, as in Illustrator. */
let lastTransform: RepeatTransform | null = null;
const remember = (t: RepeatTransform) => {
  lastTransform = t;
};

export default function GlyphEditor({ doc, glyphName }: { doc: OpenDoc; glyphName: string }) {
  const fontId = doc.summary.id;
  const { ascent, descent, unitsPerEm, xHeight, capHeight } = doc.summary;
  const showGrid = useApp((s) => s.showGrid);
  const openGlyph = useApp((s) => s.openGlyph);
  const setHistory = useApp((s) => s.setHistory);
  const revision = useApp((s) => s.revisions[revisionKey(fontId, glyphName)] ?? 0);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);

  const [layers, setLayers] = useState<LayerInfo[]>([]);
  const [layer, setLayer] = useState("Fore");
  const [mastersShown, setMastersShown] = useState(true);
  const [data, setData] = useState<GlyphData | null>(null);
  // The Hints menu (Don't autohint, Review hints) reads the open glyph's hints from here.
  useEffect(() => {
    useOpenHints.setState({ fontId, glyph: glyphName, hints: data?.hints ?? null });
  }, [data, fontId, glyphName]);
  useEffect(() => () => useOpenHints.setState({ fontId: null, glyph: null, hints: null }), []);
  const [contours, setContours] = useState<Contour[]>([]);
  const [width, setWidth] = useState(0);
  const [sel, setSel] = useState<Set<PointKey>>(new Set());
  const [tool, setTool] = useState<Tool>("direct");
  const [altDown, setAltDown] = useState(false);
  const cur = cursorsFor(useCursorTheme());
  const [shiftDown, setShiftDown] = useState(false);
  const [ctrlDown, setCtrlDown] = useState(false);
  // Holding Ctrl in a pen tool works as Direct Selection, as in Illustrator; a drag keeps the tool it began with.
  const dragTool = useRef<Tool | null>(null);
  const [pen, setPen] = useState<PenState>(NO_PEN);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [eraserSize, setEraserSize] = useState(40);
  const [brushSize, setBrushSize] = useState(60);
  const [offsetDistance, setOffsetDistance] = useState(10);
  const [offsetJoin, setOffsetJoin] = useState<StrokeJoin>("round");
  const [cornerSize, setCornerSize] = useState(20);
  const [cornerRadius, setCornerRadius] = useState(20);
  const [strokeStyle, setStrokeStyleState] = useState<StrokeStyle>(loadStroke);
  // The grid's pictures of stroked paths follow the pen (the engine draws them).
  useEffect(() => {
    const t = window.setTimeout(() => syncStrokePen(strokeStyle), 300);
    return () => window.clearTimeout(t);
  }, [strokeStyle]);
  const setStrokeStyle = (patch: Partial<StrokeStyle>) =>
    setStrokeStyleState((s) => {
      const next = { ...s, ...patch };
      saveStroke(next);
      return next;
    });
  const [strokePreview, setStrokePreview] = useState<Contour[]>([]);
  const handlesShown = useEditorBus((s) => s.handles);
  // The tool rail in one column or two, for screens where one column runs off the bottom. Remembered between sessions.
  const [railTwo, setRailTwo] = useState(() => localStorage.getItem("bilic.railColumns") === "2");
  // Two columns as well whenever one column would not fit the editor's height, so the rail never scrolls.
  const [railForced, setRailForced] = useState(false);
  const toggleRail = () => {
    setRailForced(false); // one column measures itself again
    setRailTwo((two) => {
      localStorage.setItem("bilic.railColumns", two ? "1" : "2");
      return !two;
    });
  };
  const showHandles = (on: boolean) => {
    useEditorBus.getState().setHandles(on);
    // Hidden handles can't stay selected: they could be moved without being seen.
    if (!on) setSel((s) => new Set([...s].filter((k) => { const [ci, pi] = parseKey(k); const p = contours[ci]?.points[pi]; return !p || isOn(p); })));
  };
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
  /** Isolation mode (double-click a group, as in Illustrator): only this group's shapes can be picked one by one. */
  const [isolated, setIsolated] = useState<string | null>(null);
  // A group that is gone (ungrouped, undone, another glyph) ends isolation.
  useEffect(() => {
    if (isolated && !contours.some((c) => c.group === isolated)) setIsolated(null);
  }, [contours, isolated]);
  // Hidden shapes are drawn empty, so their points and outline don't show while the indices stay the same.
  const shownContours = useMemo(
    () => (contours.some((c) => c.hidden) ? contours.map((c) => (c.hidden ? { ...c, points: [] } : c)) : contours),
    [contours],
  );
  // A shape hidden or locked while picked is let go.
  useEffect(() => {
    if (![...sel].some((k) => { const c = contours[parseKey(k)[0]]; return c?.hidden || c?.locked; })) return;
    setSel(new Set([...sel].filter((k) => { const c = contours[parseKey(k)[0]]; return c && !c.hidden && !c.locked; })));
  }, [contours, sel]);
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
  // Shortcuts work as soon as the editor opens or shows another glyph: the canvas takes the keyboard, unless the
  // user is typing in a field or a dialog is open.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const active = document.activeElement as HTMLElement | null;
      const typing = active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));
      if (typing || document.querySelector("dialog[open], [role=dialog]")) return;
      canvasRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [fontId, glyphName]);
  const [shift, setShift] = useState<{ dx: number; dy: number } | null>(null);
  const [newComponent, setNewComponent] = useState("");
  const [newAnchor, setNewAnchor] = useState({ name: "top", type: "base" });
  const [trapDepth, setTrapDepth] = useState(15);
  // Shape Builder: the regions of the shapes it works on, fetched from the engine while the tool is active.
  const [builder, setBuilder] = useState<{ picked: number[]; regions: Contour[][] } | null>(null);
  const builderRemove = useRef(false); // Alt held when the Shape Builder drag started
  const dragTransform = useRef<{ m: [number, number, number, number]; ox: number; oy: number } | null>(null);
  const [measure, setMeasure] = useState<{ a: Pt; b: Pt } | null>(null);
  const snapOn = useEditorBus((s) => s.snap);
  const gridOn = useEditorBus((s) => s.grid);
  const gridStep = useEditorBus((s) => s.gridStep);
  const tunniOn = useEditorBus((s) => s.tunni);
  const combOn = useEditorBus((s) => s.comb);
  const hintsOn = useEditorBus((s) => s.hints);
  const qaMarks = useEditorBus((s) => s.qa);
  const sampleOn = useEditorBus((s) => s.sample);
  const sampleChar = useMemo(() => sampleText(doc.grid?.glyphs.find((g) => g.name === glyphName)?.unicode), [doc.grid, glyphName]);
  const preview = useEditorBus((s) => s.preview);
  const boundingBox = useEditorBus((s) => s.boundingBox);
  const strokeMode = useEditorBus((s) => s.strokeMode);
  const [combScale, setCombScale] = useState(() => Number(localStorage.getItem("bilic.combScale")) || 1);
  const [snapLine, setSnapLine] = useState<{ x: number | null; y: number | null; point?: PointSnap } | null>(null);
  /** The outline targets of the last snap, kept while the same outline and moving points are snapped again. */
  const outlineSnap = useRef<{ base: Contour[]; moving: string; t: PathTargets } | null>(null);
  const guides: Record<GuideScope, Guide[]> = data?.guides ?? { glyph: [], font: [] };
  const [reduceSize, setReduceSize] = useState(32);
  const [reduceTol, setReduceTol] = useState(2);
  const [smoothTol, setSmoothTol] = useState(12);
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
    const chosen = [...selectedContours(sel)].filter((ci) => contours[ci] && fills(contours[ci]));
    const picked = (chosen.length ? chosen : contours.map((ct, ci) => (fills(ct) ? ci : -1)).filter((ci) => ci >= 0)).sort((a, b) => a - b);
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
  // Read again after any change to the font, so a layer added in Font Info shows up here.
  const fontChanges = useApp((s) => s.docs[fontId]?.changes ?? 0);
  useEffect(() => {
    engine.layers(fontId).then(setLayers).catch(() => setLayers([]));
  }, [fontId, fontChanges]);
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
  // What commit compares against: the outline before the change (before a drag began, as a drag shows its moves
  // live) and the selection now.
  const beforeCommit = useRef({ contours, sel });
  beforeCommit.current = { contours: drag ? beforeCommit.current.contours : contours, sel };
  const commit = useCallback(
    (changed: Contour[], label: string) => {
      // A picked shape drawn counter-clockwise is turned first, so moving it into another keeps it filled.
      const next = keepFill(beforeCommit.current.contours, changed, beforeCommit.current.sel);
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
  const HANDLE_SLACK = 3; // px
  const hitPoint = useCallback(
    (sx: number, sy: number): [number, number] | null => {
      if (!view) return null;
      let best: [number, number] | null = null;
      let bestD = HIT;
      const pickTool = tool === "selection" || tool === "direct";
      contours.forEach((c, ci) => {
        if (c.hidden || c.locked) return; // Objects panel: hidden and locked shapes can't be picked
        // With the selection tools an unpicked contour's handles are hidden, so they can't be grabbed either.
        const hideHandles = !handlesShown || (pickTool && !c.points.some((_, pi) => sel.has(key(ci, pi))));
        c.points.forEach((p, pi) => {
          if (hideHandles && !isOn(p)) return;
          // Handles are small dots, so they reach a little further than anchors.
          const d = Math.hypot(view.ox + p.x * view.scale - sx, view.oy - p.y * view.scale - sy) - (isOn(p) ? 0 : HANDLE_SLACK);
          // Prefer on-curve points when a handle sits on top of its anchor.
          if (d < bestD || (d === bestD && isOn(p))) {
            bestD = d;
            best = [ci, pi];
          }
        });
      });
      return best;
    },
    [contours, view, handlesShown, tool, sel],
  );

  /** Topmost contour under a screen point: on its outline, or inside it when it is closed. */
  const hitContour = useCallback(
    (sx: number, sy: number): number | null => {
      if (!view) return null;
      const ctx = hitCanvas().getContext("2d")!;
      ctx.lineWidth = HIT * 2;
      const tx = (x: number, y: number): [number, number] => [view.ox + x * view.scale, view.oy - y * view.scale];
      for (let ci = contours.length - 1; ci >= 0; ci--) {
        if (contours[ci].hidden || contours[ci].locked) continue;
        const path = new Path2D();
        traceContour(path, contours[ci], tx);
        if (ctx.isPointInStroke(path, sx, sy) || ((fills(contours[ci]) || isPlain(contours[ci])) && ctx.isPointInPath(path, sx, sy, "nonzero"))) return ci;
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

  /** The Tunni line grip under a screen point; `any`: on any contour, else only where the lines show. */
  const tunniAt = (sx: number, sy: number, any = false): { ci: number; seg: Cubic } | null => {
    if (!view) return null;
    for (let ci = contours.length - 1; ci >= 0; ci--) {
      // Only where the Tunni lines show: picked contours and the one under the pointer.
      if (!any && ci !== pointerContour && !contours[ci].points.some((_, pi) => sel.has(key(ci, pi)))) continue;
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
  const selAnchors = [...sel].filter((k) => {
    const [ci, pi] = parseKey(k);
    const p = contours[ci]?.points[pi];
    return !!p && isOn(p);
  }).length;
  const onePoint = (() => {
    if (sel.size !== 1) return null;
    const [ci, pi] = parseKey([...sel][0]);
    const p = contours[ci]?.points[pi];
    return p ? { ci, pi, p, handles: isOn(p) ? handlesOf(contours[ci], pi).length : 0 } : null;
  })();
  const toScreenPt = (p: Pt): Pt => (view ? { x: view.ox + p.x * view.scale, y: view.oy - p.y * view.scale } : p);
  // The Rotate, Reflect and Scale tools work around this point; a click puts it, its marker drags, a new selection resets it.
  const [refPoint, setRefPoint] = useState<Pt | null>(null);
  const [hover, setHover] = useState<{ sx: number; sy: number } | null>(null); // screen pointer, for the Free Transform cursor
  useEffect(() => setRefPoint(null), [sel]);
  // The dialog Alt+click opens with Rotate, Reflect or Scale: exact values around the reference point.
  const [numeric, setNumeric] = useState<{ op: NumericOp; origin: Pt } | null>(null);
  const [naming, setNaming] = useState<{ point: boolean; ci: number; pi: number; value: string } | null>(null);
  const [inserting, setInserting] = useState(0);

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

  // -- mouse: see glyphEditor/mouse.ts --------------------------------------------

  // -- keyboard -----------------------------------------------------------------
  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Alt") setAltDown(true);
    if (e.key === "Shift") setShiftDown(true);
    if (e.key === "Control" || e.key === "Meta") setCtrlDown(true);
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
    if ((tool === "eraser" || tool === "pointReduce" || tool === "smooth" || tool === "brush") && (e.key === "[" || e.key === "]") && !e.altKey) {
      e.preventDefault();
      const dir = e.key === "]" ? 1 : -1;
      if (tool === "eraser") setEraserSize(stepSize(ERASER_SIZES, eraserSize, dir));
      else if (tool === "brush") setBrushSize(stepSize(BRUSH_SIZES, brushSize, dir));
      else setReduceSize(stepSize(REDUCE_SIZES, reduceSize, dir));
      return;
    }
    // Alt+[ and Alt+]: the same glyph in the previous / next master of the family.
    if ((e.code === "BracketLeft" || e.code === "BracketRight") && e.altKey && !mod) {
      if (stepMaster(fontId, glyphName, e.code === "BracketRight" ? 1 : -1)) e.preventDefault();
      return;
    }
    // Other tools: [ and ] show the glyph before / after this one in the grid's order, in this tab.
    if ((e.key === "[" || e.key === "]") && !e.altKey) {
      e.preventDefault();
      stepGlyph(e.key === "]" ? 1 : -1);
      return;
    }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && sel.size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const [dx, dy] = [arrows[e.key][0] * step, arrows[e.key][1] * step];
      commit(moveSelection(contours, sel, dx, dy), "Nudge points");
      remember({ m: IDENTITY, ox: 0, oy: 0, dx, dy, copy: false });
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
      // Anchors go with the segments beside them, opening the path there (the Delete Anchor tool keeps it closed).
      const next = deleteAnchors(contours, sel);
      setSel(new Set());
      setPen(NO_PEN);
      commit(next, "Delete points");
      return;
    }
    if (e.key === "Escape") {
      if (measure) setMeasure(null);
      else if (pen.contour >= 0) setPen(NO_PEN);
      else if (sel.size) setSel(new Set());
      else if (isolated) setIsolated(null);
      else showGrid();
      return;
    }
  };

  const chooseTool = (t: Tool) => {
    if (t !== "pen") setPen(NO_PEN);
    // The Selection tool works on whole contours, as in Illustrator: points picked with Direct Selection (a handle
    // just dragged, say) pick their whole contours, so its bounding box shows at once.
    if (t === "selection" && sel.size) setSel(contourKeys(contours, selectedContours(sel)));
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
      case "view.sample": return useEditorBus.getState().toggleSample();
      case "view.preview": return useEditorBus.getState().togglePreview();
      case "view.boundingBox": return useEditorBus.getState().toggleBoundingBox();
      case "view.handles": return showHandles(!handlesShown);
      case "path.removeAnchors": {
        const next = removeAnchors(contours, sel);
        if (next === contours) {
          useApp.setState({ error: "Select anchor points to remove (Direct Selection, A)." });
          return;
        }
        setSel(new Set());
        return commit(next, "Remove anchor points");
      }
      case "path.cutAtAnchors": {
        const r = cutAtAnchors(contours, sel);
        if (!r) {
          useApp.setState({ error: "Select anchor points to cut at. The end points of an open path are already ends." });
          return;
        }
        setSel(new Set(r.ends));
        return commit(r.contours, "Cut path");
      }
      case "path.toCorner":
      case "path.toSmooth": {
        const to = action === "path.toCorner" ? "corner" : "smooth";
        const next = convertPoints(contours, sel, to);
        if (next === contours) {
          useApp.setState({ error: "Select anchor points to convert (Direct Selection, A)." });
          return;
        }
        // Handles were added or removed, so indices moved: select the same anchors (they stay put) again.
        const was = new Set([...sel].flatMap((k) => {
          const [ci, pi] = parseKey(k);
          const p = contours[ci]?.points[pi];
          return p && isOn(p) ? [`${ci}:${p.x},${p.y}`] : [];
        }));
        setSel(new Set(next.flatMap((c, ci) => c.points.flatMap((p, pi) => (isOn(p) && was.has(`${ci}:${p.x},${p.y}`) ? [key(ci, pi)] : [])))));
        return commit(next, to === "corner" ? "Convert to corner" : "Convert to smooth");
      }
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
      case "edit.selectAll": return setSel(new Set(contours.flatMap((c, ci) => (c.hidden || c.locked ? [] : c.points.map((_, pi) => key(ci, pi))))));
      case "edit.deselect": return setSel(new Set());
      case "edit.invert":
        return setSel(new Set(contours.flatMap((c, ci) => c.points.map((_, pi) => key(ci, pi))).filter((k) => !sel.has(k))));
      case "edit.selectContour": return setSel(contourKeys(contours, selectedContours(sel)));
      case "edit.group": {
        const r = groupContours(contours, selectedContours(sel));
        if (!r) {
          useApp.setState({ error: "To group, select two or more shapes (Selection tool, Shift+click or drag a box)." });
          return;
        }
        setSel(contourKeys(r.contours, r.contours.flatMap((c, i) => (c.group === r.name ? [i] : []))));
        return commit(r.contours, "Group");
      }
      case "edit.hide":
      case "edit.lock": {
        const flag = action === "edit.hide" ? "hidden" : "locked";
        const next = setFlag(contours, [...selectedContours(sel)], flag, true);
        if (!next) {
          useApp.setState({ error: `To ${flag === "hidden" ? "hide" : "lock"} shapes, select them first.` });
          return;
        }
        setSel(new Set());
        return commit(next, flag === "hidden" ? "Hide" : "Lock");
      }
      case "edit.showAll":
      case "edit.unlockAll": {
        const next = setFlag(contours, null, action === "edit.showAll" ? "hidden" : "locked", false);
        return next ? commit(next, action === "edit.showAll" ? "Show all" : "Unlock all") : undefined;
      }
      case "edit.ungroup": {
        const next = ungroupContours(contours, selectedContours(sel));
        if (!next) {
          useApp.setState({ error: "To ungroup, select a group first." });
          return;
        }
        setIsolated(null);
        return commit(next, "Ungroup");
      }
      case "path.makeFirst": {
        const next = makeFirst(contours, sel);
        if (!next) {
          useApp.setState({ error: "To make a point first, select an on-curve point of a closed contour that isn't its first point yet." });
          return;
        }
        // The picked point is now point 0 of its contour.
        const ci = [...selectedContours(sel)].find((i) => next[i] !== contours[i]);
        if (ci !== undefined) setSel(new Set([key(ci, 0)]));
        return commit(next, "Make first");
      }
      case "path.hvCurve":
      case "path.tangent":
      case "path.centerHandles": {
        const next = (action === "path.hvCurve" ? hvCurve : action === "path.tangent" ? tangent : centerBetweenHandles)(contours, sel);
        if (!next) {
          useApp.setState({
            error:
              action === "path.tangent"
                ? "Tangent works on a point between a straight segment and a curve: select one (Direct Selection, A)."
                : action === "path.hvCurve"
                  ? "Select points with handles to make their handles level or upright (Direct Selection, A)."
                  : "Select points with a handle on each side to put them halfway between (Direct Selection, A).",
          });
          return;
        }
        return commit(next, action === "path.hvCurve" ? "HV curve" : action === "path.tangent" ? "Tangent" : "Center between control points");
      }
      case "path.makeLine":
      case "path.makeArc": {
        const next = (action === "path.makeLine" ? makeLine : makeArc)(contours, sel);
        if (!next) {
          useApp.setState({ error: `Select the two end points of a segment to make it ${action === "path.makeLine" ? "straight" : "an arc"} (Direct Selection, A).` });
          return;
        }
        setSel(new Set());
        return commit(next, action === "path.makeLine" ? "Make line" : "Make arc");
      }
      case "path.findIntersections": {
        // On the picked contours, or all when none is picked.
        const r = findIntersections(contours, selectedContours(sel));
        if (!r) {
          useApp.setState({ error: "No segments cross here, so no points were added." });
          return;
        }
        setSel(new Set(r.added));
        return commit(r.contours, "Find intersections");
      }
      case "path.mergeToLine": {
        const next = mergeToLine(contours, sel);
        if (!next) {
          useApp.setState({ error: "Select two or more points in a row on a contour to merge them into a line (Direct Selection, A)." });
          return;
        }
        setSel(new Set());
        return commit(next, "Merge to line");
      }
      case "path.insertPoint": {
        const n = pickedSegments(contours, sel).length;
        if (!n) {
          useApp.setState({ error: "Select the two end points of a segment to insert a point on it (Direct Selection, A)." });
          return;
        }
        return setInserting(n);
      }
      case "edit.nextPoint":
      case "edit.prevPoint": {
        const k = stepPoint(contours, sel, action === "edit.nextPoint" ? 1 : -1);
        if (k) setSel(new Set([k]));
        return;
      }
      case "edit.selectOpen": {
        const keys = openContourKeys(contours);
        if (!keys.size) useApp.setState({ error: "This glyph has no open contours." });
        return setSel(keys);
      }
      case "path.orderFirst":
      case "path.orderEarlier":
      case "path.orderLater":
      case "path.orderLast": {
        const picked = selectedContours(sel);
        if (!picked.size) {
          useApp.setState({ error: "Select the contours to move first (Selection, V)." });
          return;
        }
        const to = action.slice("path.order".length).toLowerCase() as Order;
        const order = reorder(contours.length, picked, to);
        if (order.every((old, now) => old === now)) return;
        setSel(remapSelection(sel, order));
        return commit(order.map((i) => contours[i]), `Move contours ${to}`);
      }
      case "path.clockwise":
      case "path.counterClockwise": {
        const picked = selectedContours(sel);
        const all = picked.size ? picked : new Set(contours.map((_, i) => i));
        const next = setDirection(contours, all, action === "path.clockwise");
        if (!next) return;
        return commit(next, action === "path.clockwise" ? "Clockwise" : "Counter-clockwise");
      }
      case "path.canonicalStart": {
        const picked = selectedContours(sel);
        const next = contours.map((c, ci) => (!picked.size || picked.has(ci) ? canonicalStart(c) : c));
        if (next.every((c, i) => c === contours[i])) return;
        setSel(contourKeys(next, picked));
        return commit(next, "Canonical start point");
      }
      case "path.canonicalContours": {
        const order = canonicalOrder(contours);
        if (order.every((old, now) => old === now)) return;
        setSel(remapSelection(sel, order));
        return commit(order.map((i) => contours[i]), "Canonical contours");
      }
      case "edit.repeatTransform": {
        const done = lastTransform && repeatTransform(contours, sel, lastTransform);
        if (!done) {
          useApp.setState({ error: lastTransform ? "Select points or contours to repeat the last transform on." : "Nothing to repeat yet: move, rotate, scale or reflect something first." });
          return;
        }
        setSel(done.sel);
        return commit(done.contours, lastTransform!.copy ? "Repeat transform (copy)" : "Repeat transform");
      }
      case "path.average":
      case "path.averageH":
      case "path.averageV": {
        const axis = action === "path.averageH" ? "horizontal" : action === "path.averageV" ? "vertical" : "both";
        const next = averagePoints(contours, sel, axis);
        if (!next) {
          useApp.setState({ error: "To average, select two or more points (Direct Selection, A)." });
          return;
        }
        return commit(next, "Average points");
      }
      case "transform.rotate":
      case "transform.scale":
      case "transform.reflect": {
        // From the menu the dialog turns around the middle of the selection, or of the whole glyph with nothing picked.
        const b = (sel.size ? selectionBounds(contours, sel) : null) ?? outlineBounds(contours);
        if (!b) return;
        const origin = { x: Math.round((b[0] + b[2]) / 2), y: Math.round((b[1] + b[3]) / 2) };
        setRefPoint(origin);
        return setNumeric({ op: action.slice("transform.".length) as NumericOp, origin });
      }
      case "path.toggleStroke": {
        // Picked closed contours swap between outline and stroke skeleton; with none, the drawing mode switches.
        const next = toggleSkeletons(contours, pickedContours);
        if (!next) return useEditorBus.getState().toggleStrokeMode();
        const made = next.some((c, ci) => pickedContours.includes(ci) && c.stroke === true);
        return commit(next, made ? "Make stroke" : "Make shape");
      }
      case "edit.findReplace":
        return useFindReplace.getState().show(
          pickedContours.length ? { glyph: glyphName, contours: pickedContours.map((ci) => contours[ci]) } : null,
        );
      case "hint.addH":
      case "hint.addV":
      case "hint.addD": {
        if (!data) return;
        const pts = [...sel].map((k) => {
          const [ci, pi] = k.split(":").map(Number);
          return contours[ci]?.points[pi];
        }).filter((p) => !!p);
        const dir = action === "hint.addH" ? "h" : action === "hint.addV" ? "v" : "d";
        return void addHintFromPoints(fontId, glyphName, data.hints, dir, pts);
      }
      case "path.namePoint": {
        const at = onePickedPoint(contours, sel);
        if (!at) {
          useApp.setState({ error: "Select one point to name (Direct Selection, A)." });
          return;
        }
        return setNaming({ point: true, ci: at.ci, pi: at.pi, value: contours[at.ci].points[at.pi].name ?? "" });
      }
      case "path.nameContour": {
        const ci = onePickedContour(contours, sel);
        if (ci == null) {
          useApp.setState({ error: "Select one contour to name, or a point on it." });
          return;
        }
        return setNaming({ point: false, ci, pi: -1, value: contours[ci].name ?? "" });
      }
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
    if (e.key === "Shift") setShiftDown(false);
    if (e.key === "Control" || e.key === "Meta") setCtrlDown(false);
  };

  // -- drawing ------------------------------------------------------------------
  const masterOutlines = useMasterOutlines(fontId, glyphName, contours, mastersShown && layer === "Fore");
  const colorStack = useColorStack(fontId, glyphName);
  const colorPreview = useColorView((s) => s.on);
  const otherLayerContours = useMemo(
    () => (data ? Object.entries(data.otherLayers).flatMap(([, cs]) => cs) : []),
    [data],
  );

  const effTool: Tool =
    drag && dragTool.current ? dragTool.current : ctrlDown && PEN_TOOLS.has(tool) ? "direct" : tool;
  // Direct Selection shows the points of the contour under the pointer, so a hidden point can still be found and picked.
  // The contour under the pointer with either selection tool (Tunni lines show on it); Direct Selection also shows
  // its points.
  // A Tunni grip lies off the outline: near one, the pointer is still on its contour.
  const pointerContour =
    (effTool === "direct" || effTool === "selection") && hover && !drag
      ? (hitContour(hover.sx, hover.sy) ?? (tunniOn ? tunniAt(hover.sx, hover.sy, true)?.ci : null) ?? -1)
      : -1;
  const hoverContour = effTool === "direct" ? pointerContour : -1;
  // The Selection tool shows a bounding box to resize and rotate by, unless View → Bounding box is off (Ctrl+Shift+B).
  const boxShown = effTool === "selection" && boundingBox && !preview && !!selBox && selBox[2] - selBox[0] + (selBox[3] - selBox[1]) > 0;

  useLayoutEffect(() => {
    drawGlyphCanvas(canvasRef.current, {
      isolated, size, view, tool: effTool, drag, cursor, contours: shownContours, width, sel, pen, data, bg, bgImg, gridOn, gridStep, shift, shiftDown, snapLine, ascent, descent, unitsPerEm, xHeight, capHeight, altDown, spaceDown, selComp, selAnchor, otherLayerContours, masterOutlines: preview ? [] : masterOutlines, colorStack: layer === "Fore" ? colorStack : [], colorPreview, measure, hover, eraserSize, brushSize, reduceSize, builder, builderRemove: builderRemove.current, tunniOn, handlesShown, hoverContour, pointerContour, strokePreview, strokeWidth: strokeStyle.width, combOn, combScale, hintsOn, qa: qaMarks, sample: sampleOn ? sampleChar : null, preview, refPoint, guides, regionAt, regionsAlong, boxOn: boxShown, liveTransform: drag?.kind === "transform" ? (dragTransform.current?.m ?? null) : null
    });
  });

  // -- Pathfinder and Path menu (run by the engine) -------------------------------
  const pickedContours = [...selectedContours(sel)].filter((ci) => contours[ci]).sort((a, b) => a - b);
  const pickedKind = skeletonState(contours, pickedContours);
  // The bar's Shape | Stroke switch: sets the picked closed shapes, or with none picked the drawing mode.
  const setKind = (stroke: boolean) => {
    if (!pickedKind) {
      if (useEditorBus.getState().strokeMode !== stroke) useEditorBus.getState().toggleStrokeMode();
      return;
    }
    if (pickedKind === (stroke ? "stroke" : "shape")) return;
    const next = setSkeletons(contours, pickedContours, stroke);
    if (next) commit(next, stroke ? "Make stroke" : "Make shape");
  };
  const canPathfind = pickedContours.length >= 2 && pickedContours.every((ci) => fills(contours[ci]));
  const runPathOp = (op: PathOp, options?: PathOpOptions) => {
    const target = pickedContours.length ? pickedContours : undefined; // the Path menu works on all when none is picked
    commitChain.current = commitChain.current.then(async () => {
      try {
        const g = await engine.pathOp(fontId, glyphName, op, { contours: target, layer, options });
        if (g.changed === false) {
          useApp.setState({ error: `${[...PATH_MENU_OPS, ...PATHFINDER_OPS].find((o) => o.op === op)?.name ?? "This"}: nothing to change${target ? " in the selected contours" : ""}.` });
          return;
        }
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

  // The live stroke on open paths: asked of the engine a moment after the paths or the pen stop changing.
  const openIdx = useMemo(() => openPaths(contours), [contours]);
  // Stroke settings show only where they apply: a stroked path is picked (open, or a closed stroke), the next shape
  // will be a stroke (Draw as Stroke, the Pencil, an open Pen path in progress), or the Width tool is on.
  const penOpen = tool === "pen" && !!contours[pen.contour] && !contours[pen.contour].closed;
  const strokeShown: boolean =
    tool === "width" ||
    pickedContours.some((i) => openIdx.includes(i)) ||
    (!pickedContours.length && (strokeMode || (penOpen && isStroked(contours[pen.contour]))));
  const strokeAsk = useRef(0);
  useEffect(() => {
    const ask = ++strokeAsk.current;
    if (!(strokeStyle.preview || tool === "width") || !openIdx.length) {
      setStrokePreview([]);
      return;
    }
    const { width, cap, join, nib, angle, ratio } = strokeStyle;
    // Paths with width points are stroked here, at once, with the bar's pen; the rest by the engine.
    const local = openIdx.flatMap((i) => (profiled(contours[i]) ? widthPreview(contours[i], width, cap, { nib, angle, ratio }) : []));
    const open = openIdx.map((i) => contours[i]).filter((c) => !profiled(c));
    if (!open.length) {
      setStrokePreview(local);
      return;
    }
    const t = window.setTimeout(() => {
      engine
        .strokeOutline(open, width, { cap, join, nib, angle, ratio })
        .then((r) => ask === strokeAsk.current && setStrokePreview([...local, ...r.contours]))
        .catch(() => ask === strokeAsk.current && setStrokePreview(local));
    }, 90);
    return () => window.clearTimeout(t);
  }, [contours, openIdx, strokeStyle, tool]);

  /** Expand: the stroke becomes outlines, on the selected open paths or, with none selected, on all of them. */
  const expandStroke = () => {
    const picked = pickedContours.filter((i) => openIdx.includes(i));
    const target = picked.length ? picked : openIdx;
    if (!target.length) {
      useApp.setState({ error: "Expand works on open paths and stroke skeletons: draw one with the Pen or Pencil, or press Shift+X on a closed shape." });
      return;
    }
    const { width, join, cap, nib, angle, ratio } = strokeStyle;
    // Paths with width points become outlines here, already clean (one with a hole becomes two contours), then
    // the engine tidies them; the others the engine strokes as a whole. `varied` and `plain` are indices in `next`.
    const varied: number[] = [];
    const plain: number[] = [];
    let next: Contour[] = [];
    contours.forEach((c, i) => {
      const parts = target.includes(i) && profiled(c) ? widthOutlines(c, width, cap, { nib, angle, ratio }) : [];
      if (parts.length) {
        parts.forEach((p) => varied.push(next.push(p) - 1));
        return;
      }
      if (target.includes(i) && !profiled(c)) plain.push(next.length);
      next.push(c);
    });
    if (varied.length) commit(next, "Expand stroke");
    else next = contours;
    commitChain.current = commitChain.current.then(async () => {
      try {
        let g: GlyphData | null = null;
        if (varied.length) g = await engine.pathOp(fontId, glyphName, "removeOverlap", { contours: varied, layer });
        // removeOverlap moves its results to the end: the plain paths before them shift down.
        const shifted = plain.map((i) => i - varied.filter((v) => v < i).length);
        if (shifted.length) g = await engine.outlineStroke(fontId, glyphName, width, join, shifted, layer, { cap, nib, angle, ratio });
        if (!g) return;
        setData(g);
        setContours(g.contours);
        setHistory(fontId, g.history);
        setPen(NO_PEN);
        setSel(new Set());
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
  // Ink traps stay live: selected ones are cut again at the new size and depth, and stay selected.
  const runCorners = (trap: boolean, size = cornerSize, depth = trapDepth) => {
    if (trap) {
      const r = setInkTraps(contours, sel, size, depth);
      if (!r.changed) {
        useApp.setState({ error: "Select inner corner points (where the outline turns into the shape) to cut ink traps." });
        return;
      }
      setSel(r.sel);
      commit(r.contours, r.recut && r.recut === r.changed ? "Change ink trap" : "Ink trap");
      return;
    }
    const r = roundCorners(contours, sel, size);
    if (!r.changed) {
      useApp.setState({ error: "Select corner points to round. Smooth points are left as they are." });
      return;
    }
    setSel(new Set());
    commit(r.contours, "Round corners");
  };
  // Picking ink traps shows their size and depth in the Corners panel, when they share them.
  const pickedTraps = useMemo(() => (sel.size ? liveTraps(contours, sel) : []), [contours, sel]);
  useEffect(() => {
    if (!pickedTraps.length) return;
    const sizes = new Set(pickedTraps.map((t) => t.size));
    const depths = new Set(pickedTraps.map((t) => t.depth));
    if (sizes.size === 1) setCornerSize([...sizes][0]);
    if (depths.size === 1) setTrapDepth([...depths][0]);
  }, [pickedTraps]);

  /** The Corners field in the editor bar: round the selected corners to a radius in font units. */
  // The Corners field shows the radius of the rounded corners picked, when they share one.
  useEffect(() => {
    if (!sel.size) return;
    const radii = new Set(liveCorners(contours, sel).map((lc) => lc.r));
    if (radii.size === 1) setCornerRadius([...radii][0]);
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  // Buttons in the editor bar leave keyboard focus on the canvas, so tool keys keep working. A number still
  // being typed is committed first (by blurring its field), so the button acts on it.
  const keepCanvasFocus = (e: React.MouseEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest("input, select")) return;
    const typing = document.activeElement;
    if (typing instanceof HTMLInputElement && e.currentTarget.contains(typing)) typing.blur();
    e.preventDefault();
  };

  const runCornerRadius = (radius: number) => {
    // Already that round (say the field just applied it): nothing to do, and no extra undo step.
    const widgets = cornerWidgets(contours, sel);
    if (widgets.length && widgets.every((w) => w.r === radius)) return;
    const r = reroundCorners(contours, sel, Math.max(0, radius));
    if (!r.changed) {
      useApp.setState({ error: "Select corner points, or the ends of a rounded corner, to round. Smooth points are left as they are." });
      return;
    }
    setSel(r.sel);
    commit(r.contours, radius > 0 ? `Round corners ${radius}` : "Sharpen corners");
  };

  // -- Clipboard: SVG both ways, so shapes travel between glyphs and to and from vector apps ----
  const pickedForCopy = () => [...selectedContours(sel)].filter((ci) => contours[ci]).sort((a, b) => a - b);
  /** The groups of what was last copied here, by shape, so pasting it back keeps them as new groups. */
  const lastCopy = useRef<{ svg: string; groups: (string | undefined)[] } | null>(null);
  const copyText = (): string | null => {
    const picked = pickedForCopy();
    if (!picked.length) return null;
    const svg = contoursToSvg(picked.map((ci) => contours[ci]));
    lastCopy.current = { svg, groups: picked.map((ci) => contours[ci].group) };
    return svg;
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
      let placed = placePasted(pasted, isOwnSvg(text));
      const copied = lastCopy.current;
      if (copied && text.slice(at) === copied.svg.slice(copied.svg.indexOf("<svg")) && copied.groups.length === placed.length) {
        placed = regroupCopies(contours, placed.map((c, i) => (copied.groups[i] ? { ...c, group: copied.groups[i] } : c)));
      }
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
    // the outline first: anchors, crossings, segment middles, path edges
    if (snapOn) {
      const mk = [...moving].sort().join(",");
      let c = outlineSnap.current;
      if (!c || c.base !== base || c.moving !== mk) c = outlineSnap.current = { base, moving: mk, t: pathTargets(base, moving) };
      const o = snapToOutline(p, c.t, view.scale);
      if (o) {
        setSnapLine({ x: null, y: null, point: o });
        return { x: o.x, y: o.y };
      }
    }
    let s = snapPoint(p, targets, 6, view.scale);
    setSnapLine(s.snapX == null && s.snapY == null ? null : { x: s.snapX, y: s.snapY });
    if (gridOn) s = snapToGrid(s, gridStep);
    return { x: s.x, y: s.y };
  };
  /** A move of the selection pulled so its box edges or centre meet a guide, metric line or sidebearing; null if none is within reach. */
  const snapBox = (base: Contour[], dx: number, dy: number): { dx: number; dy: number } | null => {
    if (!snapOn || !view) return null;
    const box = selectionBounds(base, sel);
    if (!box) return null;
    const metrics = [0, ascent, -descent, ...(xHeight ? [xHeight] : []), ...(capHeight ? [capHeight] : [])];
    const t = snapTargets({ contours: [], moving: new Set(), guides: [...guides.glyph, ...guides.font], metrics, width });
    const r = snapBoxToLines(box, dx, dy, t, 6, view.scale);
    if (r.snapX == null && r.snapY == null) return null;
    setSnapLine({ x: r.snapX, y: r.snapY });
    return { dx: r.dx, dy: r.dy };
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
        if (!g.changed) {
          // Both work on closed shapes only; say so when the stroke went over an open path instead.
          if (strokeMeetsOpenPath(contours, points, tool === "eraser" ? eraserSize / 2 : 0)) {
            const what = tool === "knife" ? "The knife cuts" : "The eraser works on";
            useApp.setState({ error: `${what} closed shapes only. Close the path first: click its first point with the pen, or join its ends.` });
          }
          return;
        }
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

  // Rotate, Reflect or Scale by the dialog's numbers; Copy transforms copies of the picked contours.
  const applyNumeric = (m: [number, number, number, number], copy: boolean) => {
    if (!numeric) return;
    const { op, origin } = numeric;
    remember({ m, ox: origin.x, oy: origin.y, dx: 0, dy: 0, copy });
    if (!copy) return commit(transformSelection(contours, sel, m, origin.x, origin.y), numericLabel(op, false));
    const d = duplicateContours(contours, selectedContours(sel));
    const keys = contourKeys(d.contours, d.copies);
    setSel(keys);
    commit(transformSelection(d.contours, keys, m, origin.x, origin.y), numericLabel(op, true));
  };
  // Copy needs the selection to be whole contours, so the copies are whole shapes.
  const wholeContours = () => {
    const picked = selectedContours(sel);
    return picked.size > 0 && [...picked].every((ci) => contours[ci] && contours[ci].points.every((_, pi) => sel.has(key(ci, pi))));
  };

  // -- Transform panel: exact numbers for the selection -------------------------------
  const transformBy = (m: [number, number, number, number], ox: number, oy: number, label: string) => {
    remember({ m, ox, oy, dx: 0, dy: 0, copy: false });
    commit(transformSelection(contours, sel, m, ox, oy), label);
  };
  const setBoxField = (field: "x" | "y" | "w" | "h", value: number) => {
    if (!selBox) return;
    const [x0, y0, x1, y1] = selBox;
    if (field === "x" || field === "y") {
      const [dx, dy] = field === "x" ? [Math.round(value - x0), 0] : [0, Math.round(value - y0)];
      remember({ m: IDENTITY, ox: 0, oy: 0, dx, dy, copy: false });
      return commit(moveSelection(contours, sel, dx, dy), "Move");
    }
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
    c.kind === "action" ? runAction(c.id) : c.kind === "pathOp" ? runPathOp(c.op, c.options) : runOffset(c.kind === "outlineStroke");
  useEffect(() => {
    useEditorBus.setState({ handler: (c) => busRef.current(c) });
    return () => useEditorBus.setState({ handler: null, tool: null, canPathfind: false, hasContours: false, status: null });
  }, []);
  useEffect(() => {
    useEditorBus.setState({ tool, canPathfind, hasContours: contours.length > 0, selectedPoints: sel.size });
  }, [tool, canPathfind, contours.length, sel.size]);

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

  // Over the reference point of Rotate, Reflect or Scale, which drags to a new place.
  const onRefMarker = () => {
    if (!selBox || !hover || !view) return false;
    const o = toScreenPt(refPoint ?? boxCenter(selBox));
    return Math.hypot(o.x - hover.sx, o.y - hover.sy) <= HIT + 2;
  };
  const freeTransformCursor = () => {
    if (drag?.kind === "transform") return drag.handle ? handleCursor(drag.handle) : "grabbing";
    if (!selBox || !hover) return "default";
    const grab = hitTransformBox(selBox, toScreenPt, hover.sx, hover.sy, HIT);
    return grab?.kind === "handle" ? handleCursor(grab.handle) : grab?.kind === "rotate" ? cur.rotate(grab.corner) : grab?.kind === "inside" ? "move" : "default";
  };
  // The Selection tool's bounding box: its handles resize, just outside a corner rotates; elsewhere the usual arrow.
  const selectionCursor = () => {
    if (drag?.kind === "transform") return drag.handle ? handleCursor(drag.handle) : "grabbing";
    if (!boxShown || !selBox || !hover || drag) return cur.selection;
    const grab = hitTransformBox(selBox, toScreenPt, hover.sx, hover.sy, HIT);
    return grab?.kind === "handle" ? handleCursor(grab.handle) : grab?.kind === "rotate" ? cur.rotate(grab.corner) : cur.selection;
  };
  const guideCursor = (): string | null => {
    if (!view || !hover) return null;
    if (drag?.kind === "width") return "ew-resize";
    if (drag?.kind === "guide") return drag.at.angle === 0 ? "ns-resize" : drag.at.angle === 90 ? "ew-resize" : "move";
    if (hover.sy < RULER || hover.sx < RULER) return "default";
    if (effTool !== "selection" && effTool !== "direct") return null;
    const f = toFont(hover.sx, hover.sy);
    if (hitPoint(hover.sx, hover.sy)) return null;
    if (onWidthHandle(hover.sx, hover.sy, view, width, descent, unitsPerEm)) return "ew-resize";
    const g = guideAt(f.x, f.y);
    if (!g) return null;
    const a = guides[g.scope][g.index].angle;
    return a === 0 ? "ns-resize" : a === 90 ? "ew-resize" : "move";
  };
  // The pen's badge says what a click does here: close the path, make the last point a corner, carry on an open
  // path from its end, or start a new one.
  const penBadgeCursor = () => {
    const at = hover && !drag ? hitPoint(hover.sx, hover.sy) : null;
    const active = contours[pen.contour];
    if (active && !active.closed) {
      if (at && at[0] === pen.contour && at[1] === 0 && active.points.length > 1) return cur.pen("close");
      if (at && at[0] === pen.contour && at[1] === active.points.length - 1) return cur.pen("corner");
      return cur.pen();
    }
    if (at && !contours[at[0]].closed && at[1] === contours[at[0]].points.length - 1) return cur.pen("continue");
    return cur.pen("start");
  };
  const cursorStyle =
    guideCursor() ??
    (drag?.kind === "pan" ? "grabbing"
    : spaceDown || effTool === "hand" ? "grab"
    : effTool === "zoom" ? (altDown ? "zoom-out" : "zoom-in")
    : effTool === "selection" ? selectionCursor()
    : effTool === "direct" ? cur.direct
    : effTool === "pen" ? penBadgeCursor()
    : effTool === "addAnchor" ? cur.pen("plus")
    : effTool === "deleteAnchor" ? cur.pen("minus")
    : effTool === "anchorPoint" ? cur.pen("corner")
    : effTool === "rectangle" ? cur.rectangle
    : effTool === "ellipse" ? cur.ellipse
    : effTool === "knife" ? cur.knife
    : effTool === "pencil" ? cur.pencil
    : effTool === "shapeBuilder" ? cur.builder(altDown)
    : effTool === "measure" || effTool === "width" || effTool === "scissors" ? cur.crosshair
    : effTool === "eraser" || effTool === "pointReduce" || effTool === "smooth" || effTool === "brush" ? "none"
    : effTool === "freeTransform" ? freeTransformCursor()
    : effTool === "rotate" || effTool === "reflect" || effTool === "scale" ? (drag?.kind === "refPoint" ? "grabbing" : selBox ? (onRefMarker() ? "grab" : cur.crosshair) : cur.selection)
    : "default");
  const backLayer = layers.find((l) => l.background && l.name !== layer);

  const mouse = createMouseHandlers({
    anchorAt, boxShown, brushPoints, builderRemove, canvasRef, changeAnchor, commit, commitWidth, dragTransform, remember, smoothTol, componentAt, contours, data, descent, drag, grabPoint, guideAt, guides, hitContour, hitPoint, measure, moveComponent, pen, pencilSmooth, pos, reduceTol, refPoint, regionsAlong, runBrush, runBuild, runCut, saveGuides, sel, selBox, setContours, setCursor, setDrag, setHover, setMeasure, setPen, setNumeric, setRefPoint, setSel, setSelAnchor, setSelComp, setShift, setSnapLine, setView, setWidth, shift, snapAt, snapBox, spaceDown, isolated, setIsolated, toFont, toScreenPt, tool: effTool, transformFor, tunniAt, tunniOn, unitsPerEm, view, width, zoomAt
  });
  const syncMods = (e: React.MouseEvent) => {
    if (e.shiftKey !== shiftDown) setShiftDown(e.shiftKey);
    if ((e.ctrlKey || e.metaKey) !== ctrlDown) setCtrlDown(e.ctrlKey || e.metaKey);
  };
  const onMouseDown = (e: React.MouseEvent) => {
    dragTool.current = effTool;
    mouse.onMouseDown(e);
  };
  const onMouseMove = (e: React.MouseEvent) => {
    syncMods(e);
    mouse.onMouseMove(e);
  };
  const onMouseUp = (e: React.MouseEvent) => {
    mouse.onMouseUp(e);
    dragTool.current = null;
  };
  const { onDoubleClick } = mouse;

  return (
    <section className="editor">
      {numeric ? (
        <TransformDialog op={numeric.op} origin={numeric.origin} canCopy={wholeContours()} onApply={applyNumeric} onClose={() => setNumeric(null)} />
      ) : null}
      {inserting ? (
        <InsertPointDialog
          segments={inserting}
          onClose={() => setInserting(0)}
          onApply={(where) => {
            const r = insertPointAt(contours, sel, where);
            if (!r) {
              useApp.setState({ error: "The picked segments don't reach that place." });
              return;
            }
            setSel(new Set(r.added));
            commit(r.contours, "Insert point");
          }}
        />
      ) : null}
      {naming ? (
        <NameDialog
          point={naming.point}
          value={naming.value}
          onClose={() => setNaming(null)}
          onApply={(name) => {
            if (name === naming.value || !contours[naming.ci]) return;
            const next = naming.point ? namePoint(contours, naming.ci, naming.pi, name) : nameContour(contours, naming.ci, name);
            commit(next, naming.point ? "Name point" : "Name contour");
          }}
        />
      ) : null}
      <div className="editor-bar">
        {/* The bar is in zones, each one job: the glyph, the tool's options, the picked points, the stroke, new shapes. */}
        <span className="bar-zone" role="group" aria-label="Glyph">
          <button className="back" onClick={showGrid} title="Back to the font overview (Esc); the glyph stays open as a tab" aria-label="All glyphs"><ChevronLeft aria-hidden="true" /></button>
          <span className="glyph-title">{glyphName}</span>
          <label className="bar-field" title="Layer being edited; the last entry copies this outline to the background layer as a reference">
            <select
              value={layer}
              aria-label="Layer"
              onChange={(e) => {
                if (e.target.value === COPY_TO_BACK) return copyToBackground();
                setLayer(e.target.value);
              }}
            >
              {(layers.length ? layers : [{ name: "Fore", background: false, quadratic: false }]).map((l) => (
                <option key={l.name} value={l.name}>{l.name === "Fore" ? "Foreground" : l.name === "Back" ? "Background" : l.name}</option>
              ))}
              {backLayer ? (
                <option value={COPY_TO_BACK} disabled={!contours.length}>{`Copy outline to ${backLayer.name === "Back" ? "background" : backLayer.name}`}</option>
              ) : null}
            </select>
          </label>
          <NumberField label="Advance" value={width} onCommit={commitWidth} title="Advance width: how far the next glyph starts, in font units" />
          <MasterSwitch fontId={fontId} glyphName={glyphName} shown={mastersShown} onShown={setMastersShown} />
          {sampleChar ? (
            <button
              className={`icon${sampleOn ? " active" : ""}`}
              aria-pressed={sampleOn}
              onClick={() => useEditorBus.getState().toggleSample()}
              title={sampleOn ? `Hide the sample letter ${sampleChar} behind the outline` : `Show ${sampleChar} in a system font behind the outline, to judge the size`}
              aria-label="Sample letter"
            >
              <Type aria-hidden="true" />
            </button>
          ) : null}
        </span>
        {/* Position and size of what is picked, typed in directly: one point gives its X and Y, more give the box. */}
        {onePoint || selBox ? (
          <span className="bar-zone bar-xywh" role="group" aria-label="Position and size">
            {onePoint ? (
              <>
                <NumberField label="X" value={Math.round(onePoint.p.x)} onCommit={(v) => setPointField("x", v)} title="Horizontal position of the point" />
                <NumberField label="Y" value={Math.round(onePoint.p.y)} onCommit={(v) => setPointField("y", v)} title="Vertical position of the point" />
              </>
            ) : selBox ? (
              <>
                <NumberField label="X" value={Math.round(selBox[0])} onCommit={(v) => setBoxField("x", v)} title="Left edge of the selection" />
                <NumberField label="Y" value={Math.round(selBox[1])} onCommit={(v) => setBoxField("y", v)} title="Bottom edge of the selection" />
                <NumberField label="W" value={Math.round(selBox[2] - selBox[0])} onCommit={(v) => setBoxField("w", v)} title="Width of the selection, scaled from its left edge" />
                <NumberField label="H" value={Math.round(selBox[3] - selBox[1])} onCommit={(v) => setBoxField("h", v)} title="Height of the selection, scaled from its bottom edge" />
              </>
            ) : null}
          </span>
        ) : null}
        {combOn || tool === "brush" || tool === "pencil" || tool === "pointReduce" || tool === "smooth" ? (
          <span className="bar-zone" role="group" aria-label="Tool options">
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
          {tool === "smooth" ? (
            <NumberField
              label="Smoothness"
              value={smoothTol}
              onCommit={(v) => setSmoothTol(Math.max(1, Math.min(200, v)))}
              title="How far, in font units, the outline may move when the brush smooths it: higher rounds off more"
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
          </span>
        ) : null}
        {selAnchors > 0 ? (
          <>
          <span
            className="bar-zone"
            role="group"
            aria-label="Selected anchor points"
            // Buttons here don't take the keyboard focus, so tool shortcuts keep reaching the canvas.
            onMouseDown={keepCanvasFocus}
          >
            <span className="bar-label">Point</span>
            <button className="icon" onClick={() => runAction("path.toCorner")} title="Convert selected anchor points to corner: pull their handles in" aria-label="Convert to corner">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
                <path d="M2 13 8 4l6 9" />
                <rect x="6.5" y="2.5" width="3" height="3" fill="var(--bar)" />
              </svg>
            </button>
            <button className="icon" onClick={() => runAction("path.toSmooth")} title="Convert selected anchor points to smooth: aligned handles" aria-label="Convert to smooth">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
                <path d="M2 13C3 6 5 4 8 4s5 2 6 9" />
                <path d="M3 4h10" strokeWidth="0.9" />
                <circle cx="3" cy="4" r="1" fill="currentColor" stroke="none" />
                <circle cx="13" cy="4" r="1" fill="currentColor" stroke="none" />
                <rect x="6.5" y="2.5" width="3" height="3" fill="var(--bar)" />
              </svg>
            </button>
          </span>
          <span className="bar-zone" role="group" aria-label="Handles" onMouseDown={keepCanvasFocus}>
            <span className="bar-label">Handles</span>
            <span className="segmented bar-toggle" role="group" aria-label="Handles">
              <button className={handlesShown ? "icon on" : "icon"} aria-pressed={handlesShown} onClick={() => showHandles(true)} title="Show handles">
                <Spline aria-hidden="true" />
              </button>
              <button className={handlesShown ? "icon" : "icon on"} aria-pressed={!handlesShown} onClick={() => showHandles(false)} title="Hide handles: points only, so anchors are easier to pick and move">
                <EyeOff aria-hidden="true" />
              </button>
            </span>
          </span>
          <span className="bar-zone" role="group" aria-label="Anchors" onMouseDown={keepCanvasFocus}>
            <span className="bar-label">Anchor</span>
            <button className="icon" onClick={() => runAction("path.removeAnchors")} title="Remove selected anchor points, keeping the shape" aria-label="Remove selected anchor points">
              <CircleMinus aria-hidden="true" />
            </button>
            <button className="icon" onClick={() => runAction("path.cutAtAnchors")} title="Cut path at selected anchor points" aria-label="Cut path at selected anchor points">
              <Scissors aria-hidden="true" />
            </button>
            <button className="icon" onClick={() => runAction("path.join")} title="Connect the two selected end points (Ctrl+J)" aria-label="Connect selected end points">
              <Link aria-hidden="true" />
            </button>
          </span>
          <span className="bar-zone" role="group" aria-label="Corners" onMouseDown={keepCanvasFocus}>
            <span className="bar-label">Corner</span>
            <NumberField
              value={cornerRadius}
              onCommit={(v) => {
                const r = Math.max(1, Math.min(1000, Math.round(v)));
                setCornerRadius(r);
                runCornerRadius(r);
              }}
              title="Corner radius in font units: type a value and press Enter to round the selected corners"
            />
            <button className="icon" onClick={() => runCornerRadius(cornerRadius)} title={`Round the selected corners to radius ${cornerRadius}`} aria-label="Round selected corners">
              <SquareRoundCorner aria-hidden="true" />
            </button>
          </span>
          </>
        ) : null}
        {/* Always in the bar, so it never jumps; greyed out and locked where it doesn't apply. */}
        <fieldset
          className="bar-zone"
          aria-label="Stroke"
          disabled={!strokeShown}
          onMouseDown={keepCanvasFocus}
          title={strokeShown ? undefined : "Stroke settings apply to strokes: select one, choose Draw as Stroke, or draw with the Pencil"}
        >
            <span className="zone-label">Stroke</span>
            <NumberField
              label="Weight"
              value={strokeStyle.width}
              onCommit={(v) => setStrokeStyle({ width: Math.max(1, Math.min(2000, Math.round(v))) })}
              title="Stroke width in font units (for a flat, rounded or oval nib, its long side)"
            />
            <label className="bar-field" title="Pen shape: round, flat (a broad calligraphy pen: thick and thin strokes), flat rounded (the broad pen with round ends: the same contrast, smooth edges) or oval">
              Nib
              <select value={strokeStyle.nib} onChange={(e) => setStrokeStyle({ nib: e.target.value as StrokeStyle["nib"] })}>
                <option value="round">Round</option>
                <option value="flat">Flat</option>
                <option value="rounded">Flat rounded</option>
                <option value="oval">Oval</option>
              </select>
            </label>
            {strokeStyle.nib !== "round" ? (
              <>
                <NumberField
                  label="Angle"
                  value={strokeStyle.angle}
                  onCommit={(v) => setStrokeStyle({ angle: Math.round(((v % 180) + 180) % 180) })}
                  title="Pen angle in degrees: where the thin strokes fall"
                />
                <NumberField
                  label="Thickness %"
                  value={Math.round(strokeStyle.ratio * 100)}
                  onCommit={(v) => setStrokeStyle({ ratio: Math.max(1, Math.min(100, Math.round(v))) / 100 })}
                  title="Pen thickness as a percentage of its width: the thin strokes"
                />
              </>
            ) : null}
            <label className="bar-field" title="Ends of open paths">
              Cap
              <select value={strokeStyle.cap} onChange={(e) => setStrokeStyle({ cap: e.target.value as StrokeStyle["cap"] })}>
                <option value="butt">Butt</option>
                <option value="round">Round</option>
                <option value="square">Square</option>
              </select>
            </label>
            <label className="bar-field" title="Corners along the path">
              Join
              <select value={strokeStyle.join} onChange={(e) => setStrokeStyle({ join: e.target.value as StrokeStyle["join"] })}>
                <option value="miter">Miter</option>
                <option value="round">Round</option>
                <option value="bevel">Bevel</option>
              </select>
            </label>
            <label className="bar-field bar-check" title="Show the stroke on open paths while you draw">
              <input type="checkbox" checked={strokeStyle.preview} onChange={(e) => setStrokeStyle({ preview: e.target.checked })} />
              Preview
            </label>
            <button onClick={expandStroke} disabled={!openIdx.length} title="Turn the stroke into outlines: the selected stroked paths, or all of them">
              Expand
            </button>
        </fieldset>
        {/* One switch, two jobs: with closed shapes picked it shows and sets what they are; with none, what the next
            closed shape you draw will be. Shift+X does the same from the keyboard. */}
        <span className="bar-zone" role="group" aria-label={pickedKind ? "Selected shapes" : "New shapes"} onMouseDown={keepCanvasFocus}>
          <span className="zone-label">{pickedKind ? "Selected" : "Draw as"}</span>
          <span className="segmented" role="radiogroup" aria-label={pickedKind ? "Selected closed shapes are" : "Draw new closed shapes as"}>
            <button
              role="radio"
              aria-checked={pickedKind ? pickedKind === "shape" : !strokeMode}
              className={(pickedKind ? pickedKind === "shape" : !strokeMode) ? "on" : ""}
              onClick={() => setKind(false)}
              title={pickedKind ? `Make the selected closed shapes filled outlines (${label("path.toggleStroke")})` : `Closed shapes you draw next are filled outlines (${label("path.toggleStroke")} with nothing selected)`}
            >Shape</button>
            <button
              role="radio"
              aria-checked={pickedKind ? pickedKind === "stroke" : strokeMode}
              className={(pickedKind ? pickedKind === "stroke" : strokeMode) ? "on" : ""}
              onClick={() => setKind(true)}
              title={pickedKind ? `Make the selected closed shapes strokes: a line along the path, using the Stroke settings (${label("path.toggleStroke")})` : `Closed shapes you draw next are strokes: a line along the path, using the Stroke settings (${label("path.toggleStroke")} with nothing selected)`}
            >Stroke</button>
          </span>
        </span>
        <span className="spacer" />
        <button
          className={`preview-toggle${preview ? " active" : ""}`}
          aria-pressed={preview}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => useEditorBus.getState().togglePreview()}
          title={preview ? `Back to editing: points and handles (${label("view.preview")})` : `Glyph preview: the glyph solid, as it sets in text (${label("view.preview")})`}
        >
          <Eye aria-hidden="true" /> Preview
        </button>
        <button onClick={() => zoomBy(0.8)} title={`Zoom out (${label("view.zoomOut")})`} aria-label="Zoom out">−</button>
        <button onClick={fit} title={`Fit glyph (${label("view.fit")})`}>Fit</button>
        <button onClick={() => zoomBy(1.25)} title={`Zoom in (${label("view.zoomIn")})`} aria-label="Zoom in">+</button>
      </div>
      <div className={railTwo || railForced ? "editor-body rail-two" : "editor-body"}>
      <ToolRail tool={tool} chooseTool={chooseTool} done={() => canvasRef.current?.focus()} two={railTwo || railForced} toggleTwo={toggleRail} forced={railForced && !railTwo} onFit={setRailForced} />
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
            else setSnapLine(null);
          }}
          onDoubleClick={onDoubleClick}
          onContextMenu={(e) => {
            e.preventDefault();
            if (!drag) useContextMenu.getState().show(e.clientX, e.clientY, "canvas");
          }}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={() => {
            setSpaceDown(false);
            setAltDown(false);
            setShiftDown(false);
            setCtrlDown(false);
          }}
          aria-label={`Outline of ${glyphName}`}
        />
        {isolated ? (
          <div className="isolation-bar" role="status">
            <span>Isolated group <b>{isolated}</b>: pick its shapes one by one</span>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => setIsolated(null)} title="Leave the group (Esc, or double-click outside it)">
              Exit
            </button>
          </div>
        ) : null}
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
              objects: (
                <ObjectsPanel
                  contours={contours}
                  picked={new Set(pickedContours)}
                  isolated={isolated}
                  select={(indices, add) => {
                    if (isolated && !indices.every((i) => contours[i]?.group === isolated)) setIsolated(null);
                    setSel(contourKeys(contours, add ? [...new Set([...pickedContours, ...indices])] : indices));
                  }}
                  pickMember={(group, indices) => {
                    setIsolated(group);
                    setSel(contourKeys(contours, indices));
                  }}
                  rename={(obj, text) => {
                    const r = renameObject(contours, obj, text);
                    if (typeof r === "string") return void useApp.setState({ error: r });
                    if (r.every((c, i) => c === contours[i])) return;
                    if (obj.kind === "group" && isolated === obj.name) setIsolated(text.trim());
                    commit(r, obj.kind === "group" ? "Rename group" : "Rename shape");
                  }}
                  toggle={(indices, flag) => {
                    const on = !indices.every((i) => contours[i]?.[flag]);
                    const next = setFlag(contours, indices, flag, on);
                    if (next) commit(next, flag === "hidden" ? (on ? "Hide" : "Show") : on ? "Lock" : "Unlock");
                  }}
                  move={(moving, before) => {
                    const next = moveObject(contours, moving, before);
                    if (!next) return;
                    // The moved object stays picked, at its new place.
                    const moved = new Set(moving.map((i) => contours[i]));
                    setSel(contourKeys(next, next.flatMap((c, i) => (moved.has(c) ? [i] : []))));
                    commit(next, "Change order");
                  }}
                />
              ),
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
                  traps={pickedTraps.length}
                  size={cornerSize}
                  setSize={(v) => {
                    setCornerSize(v);
                    if (pickedTraps.length) runCorners(true, v, trapDepth);
                  }}
                  depth={trapDepth}
                  setDepth={(v) => {
                    setTrapDepth(v);
                    if (pickedTraps.length) runCorners(true, cornerSize, v);
                  }}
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
      {data ? (
        <PreviewStrip doc={doc} glyphName={glyphName} contours={contours} componentContours={data.componentContours} width={width} open={openGlyph} />
      ) : null}
    </section>
  );
}
