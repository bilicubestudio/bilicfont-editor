import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { constrainMove, snapPoint, snapTargets, snapToGrid } from "../editor/snap";
import { balanceHandles, curvatureComb, cubicSegments, dragTunni, harmonize, tunniLine, type Cubic } from "../editor/curves";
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
import { useDock } from "../dock/dockStore";
import {
  addAnchor,
  anchorOf,
  clone,
  constrain45,
  contourKeys,
  deleteSelection,
  dragHandle,
  duplicateContours,
  ellipseContour,
  isOn,
  joinEnds,
  key,
  makeSmooth,
  makeCorner,
  setPointPosition,
  handlesOf,
  moveSelection,
  nearestOnContour,
  parseKey,
  penAdd,
  penClose,
  penDrag,
  pullHandles,
  rectangleContour,
  reflection,
  removeAnchorKeepShape,
  retractHandles,
  rotation,
  scaling,
  selectedContours,
  outlineBounds,
  lineCrossings,
  reducePoints,
  simplifyPolyline,
  selectionBounds,
  shapeBox,
  traceContour,
  transformSelection,
  type PenState,
  type PointKey,
} from "../editor/geometry";
import {
  BOX_HANDLES, boxCenter, handleCursor, handlePoint, hitTransformBox, reflectAround, rotateAround, scaleAround,
  scaleFromHandle, skewFromHandle, type Box, type BoxHandle, type Transform,
} from "../editor/transform";
import { actionFor, label, type ActionId, type ToolId } from "../editor/keymap";
import {
  Circle, CircleMinus, CirclePlus, FlipHorizontal2, FlipVertical2, Hand, MousePointer2, PenTool, RotateCw, Scale3d,
  Scaling, Spline, SplinePointer, Square, SquaresExclude, SquaresIntersect, SquaresSubtract, SquaresUnite, ZoomIn,
  Slice,
  Ruler,
  Brush,
  Eraser,
  Pencil,
  Paintbrush,
  Combine,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  AlignHorizontalSpaceAround, AlignVerticalSpaceAround,
  type LucideIcon,
} from "lucide-react";
import type { PathOp } from "../engine";
import { PATH_MENU_OPS, PATHFINDER_OPS, useEditorBus, type EditorCommand } from "../editorBus";

type Tool = ToolId;
interface View {
  scale: number;
  ox: number;
  oy: number;
}
type Drag =
  // `revert` is the outline before an Alt+drag duplicate, restored when the mouse doesn't move.
  // `grab` is the on-curve point that snaps: the one under the pointer when the drag started, or the nearest selected one.
  | { kind: "move"; sx: number; sy: number; base: Contour[]; moved: boolean; revert?: Contour[]; grab?: Pt | null }
  // `independent` (Anchor Point tool) moves one handle without its smooth partner.
  | { kind: "handle"; ci: number; pi: number; base: Contour[]; moved: boolean; independent?: boolean }
  | { kind: "anchor"; ci: number; pi: number; base: Contour[]; moved: boolean }
  | { kind: "transform"; op: TransformOp; handle: BoxHandle | null; box: Box; origin: Pt; from: Pt; base: Contour[]; moved: boolean }
  | { kind: "marquee"; sx: number; sy: number; ex: number; ey: number; additive: boolean }
  | { kind: "pan"; sx: number; sy: number; ox: number; oy: number }
  | { kind: "width"; base: number }
  | { kind: "pen"; sx: number; sy: number; dragging: boolean }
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

type Pt = { x: number; y: number };
type TransformOp = "scale" | "skew" | "rotate" | "reflect" | "scaleTool";
const TRANSFORM_LABELS: Record<TransformOp, string> = { scale: "Scale", skew: "Skew", rotate: "Rotate", reflect: "Reflect", scaleTool: "Scale" };
const TRANSFORM_TOOLS = new Set<ToolId>(["freeTransform", "rotate", "reflect", "scale"]);
/** Tools that pick whole contours, as the Selection tool does. */
const picksContours = (t: ToolId) => t === "selection" || TRANSFORM_TOOLS.has(t);

/** Toolbar order and labels; the keys come from the keymap. */
const TOOLS: { id: Tool; group: string; name: string; hint: string; Icon: LucideIcon }[] = [
  { id: "selection", group: "select", name: "Selection", hint: "select and move whole contours; Alt+drag duplicates", Icon: MousePointer2 },
  { id: "direct", group: "select", name: "Direct Selection", hint: "select and move points and handles", Icon: SplinePointer },
  { id: "pen", group: "pen", name: "Pen", hint: "click for corners, drag for curves", Icon: PenTool },
  { id: "addAnchor", group: "pen", name: "Add Anchor Point", hint: "click a segment to add a point without changing the shape", Icon: CirclePlus },
  { id: "deleteAnchor", group: "pen", name: "Delete Anchor Point", hint: "click a point to remove it; the curve is refitted", Icon: CircleMinus },
  { id: "anchorPoint", group: "pen", name: "Anchor Point", hint: "click a point for a corner, drag for smooth handles; drag a handle to move it alone", Icon: Spline },
  { id: "pointReduce", group: "pen", name: "Point Reduce Brush", hint: "brush over points to remove the ones the shape doesn't need; corners and extrema stay. [ and ] change the size; set the tolerance above", Icon: Brush },
  { id: "pencil", group: "pen", name: "Pencil", hint: "draw freehand; the stroke becomes smooth curves, sharp turns stay corners. End near the start to close it; start or end on the end of an open path to carry it on", Icon: Pencil },
  { id: "brush", group: "pen", name: "Brush", hint: "paint a filled shape at the brush size; overlapping shapes join it (hold Alt as you let go to keep it apart). [ and ] change the size", Icon: Paintbrush },
  { id: "shapeBuilder", group: "shape", name: "Shape Builder", hint: "drag across the areas of overlapping shapes to join them; hold Alt to delete areas. Works on the selected shapes, or all of them", Icon: Combine },
  { id: "rectangle", group: "shape", name: "Rectangle", hint: "drag; Shift for a square, Alt from the center", Icon: Square },
  { id: "ellipse", group: "shape", name: "Ellipse", hint: "drag; Shift for a circle, Alt from the center", Icon: Circle },
  { id: "knife", group: "cut", name: "Knife", hint: "drag across shapes to cut them; Alt for a straight cut, Alt+Shift snaps to 45°", Icon: Slice },
  { id: "eraser", group: "cut", name: "Eraser", hint: "drag over a shape to erase that part; [ and ] change the size, Shift for a straight line", Icon: Eraser },
  { id: "freeTransform", group: "transform", name: "Free Transform", hint: "drag a handle to scale, outside a corner to rotate, Ctrl+edge to skew; Shift keeps proportions, Alt from the center", Icon: Scaling },
  { id: "rotate", group: "transform", name: "Rotate", hint: "drag to rotate around the reference point; Shift snaps to 45°, Alt+click moves the point", Icon: RotateCw },
  { id: "reflect", group: "transform", name: "Reflect", hint: "drag to mirror across an axis through the reference point; Shift snaps to 45°, Alt+click moves the point", Icon: FlipHorizontal2 },
  { id: "scale", group: "transform", name: "Scale", hint: "drag to scale from the reference point; Shift keeps proportions, Alt+click moves the point", Icon: Scale3d },
  { id: "measure", group: "view", name: "Measure", hint: "drag to read distance and angle; every crossing with the outline is marked, so a line across a stem reads its thickness. Shift snaps to 45°", Icon: Ruler },
  { id: "hand", group: "view", name: "Hand", hint: "drag to pan; hold Space in any tool", Icon: Hand },
  { id: "zoom", group: "view", name: "Zoom", hint: "click to zoom in, Alt+click to zoom out", Icon: ZoomIn },
];

const PATHFINDER_ICONS: Partial<Record<PathOp, LucideIcon>> = {
  unite: SquaresUnite,
  minusFront: SquaresSubtract,
  intersect: SquaresIntersect,
  exclude: SquaresExclude,
};

const ALIGN_BUTTONS: { edge: AlignEdge; name: string; Icon: LucideIcon }[] = [
  { edge: "left", name: "Align left", Icon: AlignStartVertical },
  { edge: "hcenter", name: "Align centers horizontally", Icon: AlignCenterVertical },
  { edge: "right", name: "Align right", Icon: AlignEndVertical },
  { edge: "top", name: "Align top", Icon: AlignStartHorizontal },
  { edge: "vcenter", name: "Align centers vertically", Icon: AlignCenterHorizontal },
  { edge: "bottom", name: "Align bottom", Icon: AlignEndHorizontal },
];

const HIT = 7; // px
const RULER = 18; // px, the rulers along the top and left of the canvas
const RULER_STEPS = [5, 10, 20, 50, 100, 200, 500, 1000, 2000];

/** Distance in screen pixels from a screen point to a guide line. */
function guideDistance(g: Guide, fx: number, fy: number, scale: number): number {
  const r = (g.angle * Math.PI) / 180;
  return Math.abs((fx - g.x) * Math.sin(r) - (fy - g.y) * Math.cos(r)) * scale;
}

/** The guide moved so it passes through (fx, fy), keeping its angle; whole units for straight guides. */
function guideThrough(g: Guide, fx: number, fy: number): Guide {
  if (g.angle === 0) return { x: 0, y: Math.round(fy), angle: 0 };
  if (g.angle === 90) return { x: Math.round(fx), y: 0, angle: 90 };
  return { x: Math.round(fx), y: Math.round(fy), angle: g.angle };
}
const ERASER_SIZES = [5, 10, 20, 30, 40, 60, 80, 120, 160, 240]; // font units
const BRUSH_SIZES = [5, 10, 20, 30, 40, 50, 60, 80, 100, 120, 160, 200, 240]; // font units
const REDUCE_SIZES = [8, 12, 16, 24, 32, 48, 64, 96, 128]; // screen pixels

/** The next size up or down in a list of steps. */
function stepSize(sizes: number[], now: number, dir: 1 | -1): number {
  const i = sizes.findIndex((s) => s >= now);
  const at = i < 0 ? sizes.length - 1 : i;
  return sizes[Math.max(0, Math.min(sizes.length - 1, at + dir))];
}
const NO_PEN: PenState = { contour: -1, out: null };

// An off-screen canvas for contour hit tests; its identity transform keeps them in CSS pixels.
let hitCanvasEl: HTMLCanvasElement | null = null;
const hitCanvas = () => (hitCanvasEl ??= document.createElement("canvas"));

/** Images read for backgrounds, by file: glyph updates don't read the same file again. */
const imageCache = new Map<string, string>();

function css(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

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
    const canvas = canvasRef.current;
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
      hair: css("--hair"), rule: css("--rule"), select: css("--select"), fill: css("--glyph-fill"), guide: css("--guideline"), chrome: css("--chrome"),
      ref: css("--reference"), danger: css("--error-ink"),
    };
    const { scale, ox, oy } = view;
    const X = (x: number) => ox + x * scale;
    const Y = (y: number) => oy - y * scale;
    const tx = (x: number, y: number): [number, number] => [X(x), Y(y)];

    ctx.fillStyle = c.canvas;
    ctx.fillRect(0, 0, size.w, size.h);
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

    // Vertical metrics.
    const metrics: [string, number | null][] = [
      ["Ascender", ascent], ["Cap height", capHeight], ["x-height", xHeight], ["Baseline", 0], ["Descender", -descent],
    ];
    ctx.lineWidth = 1;
    for (const [label, v] of metrics) {
      if (v == null) continue;
      const y = Math.round(Y(v)) + 0.5;
      ctx.strokeStyle = v === 0 ? c.rule : c.hair;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size.w, y);
      ctx.stroke();
      ctx.fillStyle = c.faint;
      ctx.fillText(`${label} ${v}`, RULER + 6, y - 2);
    }
    // Advance width.
    for (const x of [0, width]) {
      const sx = Math.round(X(x)) + 0.5;
      ctx.strokeStyle = drag?.kind === "width" && x === width ? c.select : c.rule;
      ctx.beginPath();
      ctx.moveTo(sx, Y(ascent + unitsPerEm * 0.1));
      ctx.lineTo(sx, Y(-descent - unitsPerEm * 0.1));
      ctx.stroke();
    }

    // Other layers (reference) and components.
    if (otherLayerContours.length) {
      ctx.beginPath();
      otherLayerContours.forEach((ct) => traceContour(ctx, ct, tx));
      ctx.strokeStyle = c.ref;
      ctx.stroke();
    }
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

    // The outline.
    ctx.beginPath();
    contours.forEach((ct) => traceContour(ctx, ct, tx));
    ctx.fillStyle = c.fill;
    ctx.fill("nonzero");
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 1.25;
    ctx.stroke();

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
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = c.muted;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(last.x), Y(last.y));
      if (pen.out) ctx.bezierCurveTo(X(pen.out.x), Y(pen.out.y), X(cursor.x), Y(cursor.y), X(cursor.x), Y(cursor.y));
      else ctx.lineTo(X(cursor.x), Y(cursor.y));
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

    // Tunni lines: handle tip to handle tip, dashed, with a grip at the middle; faint lines to the Tunni point.
    if (tunniOn && (tool === "selection" || tool === "direct")) {
      ctx.lineWidth = 1;
      contours.forEach((ct) => {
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
          ctx.fillStyle = c.canvas;
          ctx.beginPath();
          ctx.arc(X(t.mid.x), Y(t.mid.y), 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      });
    }

    // Handles and points.
    ctx.lineWidth = 1;
    contours.forEach((ct, ci) => {
      ct.points.forEach((p, pi) => {
        if (isOn(p)) return;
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
      ct.points.forEach((p, pi) => {
        const selected = sel.has(key(ci, pi));
        const x = X(p.x);
        const y = Y(p.y);
        ctx.fillStyle = selected ? c.select : c.canvas;
        ctx.strokeStyle = selected ? c.select : isOn(p) ? c.ink : c.muted;
        ctx.beginPath();
        if (!isOn(p)) ctx.arc(x, y, 2.75, 0, Math.PI * 2);
        else if (p.smooth) ctx.arc(x, y, 3.75, 0, Math.PI * 2);
        else ctx.rect(x - 3.5, y - 3.5, 7, 7);
        ctx.fill();
        ctx.stroke();
        if (pi === 0 && isOn(p)) {
          // Start point: a ring marks where the contour begins.
          ctx.beginPath();
          ctx.arc(x, y, 6.5, 0, Math.PI * 2);
          ctx.strokeStyle = selected ? c.select : c.faint;
          ctx.stroke();
        }
      });
    });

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
    if (box && TRANSFORM_TOOLS.has(tool)) {
      ctx.strokeStyle = c.select;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(X(box[0])) + 0.5, Math.round(Y(box[3])) + 0.5, Math.round((box[2] - box[0]) * scale), Math.round((box[3] - box[1]) * scale));
      if (tool === "freeTransform") {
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
        ctx.strokeStyle = altDown || builderRemove.current ? c.danger : c.select;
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
          ctx.fillStyle = altDown || (drag?.kind === "trail" && builderRemove.current) ? c.danger : c.select;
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
    if ((tool === "eraser" || tool === "pointReduce" || tool === "brush") && cursor && !spaceDown) {
      ctx.strokeStyle = c.select;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const r = tool === "eraser" ? (eraserSize * scale) / 2 : tool === "brush" ? (brushSize * scale) / 2 : reduceSize / 2;
      ctx.arc(X(cursor.x), Y(cursor.y), Math.max(2, r), 0, Math.PI * 2);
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

    // Rulers along the top and left, in font units.
    {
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
              transform: onePoint ? (
                <>
                  <div className="dock-sub">{isOn(onePoint.p) ? "Point" : "Handle"}</div>
                <div className="transform-grid">
                  <NumberField label="X" value={Math.round(onePoint.p.x)} onCommit={(v) => setPointField("x", v)} title="Horizontal position" />
                  <NumberField label="Y" value={Math.round(onePoint.p.y)} onCommit={(v) => setPointField("y", v)} title="Vertical position" />
                </div>
                {onePoint.handles ? (
                  <div className="segmented point-kind" role="group" aria-label="Point type">
                    <button className={onePoint.p.smooth ? "" : "on"} aria-pressed={!onePoint.p.smooth} onClick={() => setPointSmooth(false)} title="Corner: the handles move on their own">
                      Corner
                    </button>
                    <button className={onePoint.p.smooth ? "on" : ""} aria-pressed={!!onePoint.p.smooth} onClick={() => setPointSmooth(true)} title="Smooth: the handles stay in line">
                      Smooth
                    </button>
                  </div>
                ) : null}
                </>
              ) : selBox ? (
                <>
                <div className="transform-grid">
                  <NumberField label="X" value={Math.round(selBox[0])} onCommit={(v) => setBoxField("x", v)} title="Left edge" />
                  <NumberField label="Y" value={Math.round(selBox[1])} onCommit={(v) => setBoxField("y", v)} title="Bottom edge" />
                  <NumberField label="W" value={Math.round(selBox[2] - selBox[0])} onCommit={(v) => setBoxField("w", v)} title="Width" />
                  <NumberField label="H" value={Math.round(selBox[3] - selBox[1])} onCommit={(v) => setBoxField("h", v)} title="Height" />
                </div>
                <div className="path-row transform-row">
                  <NumberField label="Rotate" value={0} onCommit={rotateBy} title="Rotate by degrees, counter-clockwise" />
                  <button onClick={() => flip(90)} aria-label="Flip horizontal" title="Flip horizontal">
                    <FlipHorizontal2 size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                  <button onClick={() => flip(0)} aria-label="Flip vertical" title="Flip vertical">
                    <FlipVertical2 size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>
                </>
              ) : (
                <p className="dock-hint">Select points or shapes to see their position and size.</p>
              ),
              align: selBox ? (
                <>
                <div className="path-row">
                  {ALIGN_BUTTONS.map(({ edge, name, Icon }) => (
                    <button
                      key={edge}
                      onClick={() => alignTo(edge, name)}
                      aria-label={name}
                      title={alignCount > 1 ? `${name}, to the selection` : `${name}, to the glyph's width and cap height`}
                    >
                      <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  ))}
                </div>
                <div className="path-row align-row">
                  <button
                    onClick={() => distribute("x")}
                    disabled={alignCount < 3}
                    aria-label="Distribute horizontally"
                    title={alignCount < 3 ? "Distribute horizontally: select three or more shapes or points" : "Distribute horizontally: even gaps"}
                  >
                    <AlignHorizontalSpaceAround size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                  <button
                    onClick={() => distribute("y")}
                    disabled={alignCount < 3}
                    aria-label="Distribute vertically"
                    title={alignCount < 3 ? "Distribute vertically: select three or more shapes or points" : "Distribute vertically: even gaps"}
                  >
                    <AlignVerticalSpaceAround size={18} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>
                </>
              ) : (
                <p className="dock-hint">Select shapes or points to align them.</p>
              ),
              pathfinder: (
                <>
            <div className="path-row">
              {PATHFINDER_OPS.map((p) => {
                const Icon = PATHFINDER_ICONS[p.op]!;
                return (
                <button
                  key={p.op}
                  onClick={() => runPathOp(p.op)}
                  disabled={!canPathfind}
                  aria-label={p.name}
                  title={canPathfind ? `${p.name}: ${p.hint}` : `${p.name}: select two or more closed contours first`}
                >
                  <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
                </button>
                );
              })}
            </div>
                  {canPathfind ? null : <p className="dock-hint">Select two or more closed shapes.</p>}
                </>
              ),
              offset: contours.length ? (
                <>
            <div className="offset-row">
              <NumberField
                label="Distance"
                value={offsetDistance}
                onCommit={(v) => setOffsetDistance(Math.max(-500, Math.min(500, Math.round(v))))}
                title="Font units. Offset path grows the shapes by it, or shrinks them when negative; Outline stroke uses it as the width"
              />
              <div className="segmented" role="group" aria-label="Corners">
                {(["round", "miter", "bevel"] as const).map((j) => (
                  <button key={j} className={offsetJoin === j ? "on" : ""} onClick={() => setOffsetJoin(j)} title={`${j[0].toUpperCase()}${j.slice(1)} corners`}>
                    {j === "round" ? "Round" : j === "miter" ? "Miter" : "Bevel"}
                  </button>
                ))}
              </div>
            </div>
            <div className="path-menu">
              <button onClick={() => runOffset(false)} disabled={!contours.length} title={pickedContours.length ? "Selected shapes" : "All shapes of this layer"}>
                Offset path
              </button>
              <button onClick={() => runOffset(true)} disabled={!contours.length} title="Turn the paths into filled outlines, Distance wide">
                Outline stroke
              </button>
            </div>
                </>
              ) : (
                <p className="dock-hint">Draw a shape to offset it.</p>
              ),
              corners: sel.size ? (
                <>
            <div className="offset-row">
              <NumberField
                label="Size"
                value={cornerSize}
                onCommit={(v) => setCornerSize(Math.max(1, Math.min(500, Math.round(v))))}
                title="Font units along each side of the corner: the radius of a rounded corner, the opening of an ink trap"
              />
              <NumberField
                label="Depth"
                value={trapDepth}
                onCommit={(v) => setTrapDepth(Math.max(1, Math.min(500, Math.round(v))))}
                title="How far an ink trap cuts into the shape, in font units"
              />
            </div>
            <div className="path-menu">
              <button onClick={() => runCorners(false)} disabled={!sel.size} title="Round the selected corner points">
                Round corners
              </button>
              <button onClick={() => runCorners(true)} disabled={!sel.size} title="Cut a notch into the selected inner corners">
                Ink trap
              </button>
            </div>
                </>
              ) : (
                <p className="dock-hint">Select corner points to round them or cut an ink trap.</p>
              ),
              path: contours.length ? (
                <>
            <div className="path-menu">
              {PATH_MENU_OPS.map((p) => (
                <button key={p.op} onClick={() => runPathOp(p.op)} title={pickedContours.length ? "Selected contours" : "All contours of this layer"}>
                  {p.name}
                </button>
              ))}
            </div>
                </>
              ) : (
                <p className="dock-hint">Draw a shape to clean up its path.</p>
              ),
              components: (
                <>
            {data?.components.length ? (
              <ul className="comp-list">
                {data.components.map((cp, i) => (
                  <li key={i}>
                    <button className={selComp === i ? "on" : ""} onClick={() => { setSelComp(i); setSelAnchor(null); setSel(new Set()); }} title="Select this component">
                      {cp.glyph}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {selComp !== null && data?.components[selComp] ? (
              <>
                <div className="transform-grid">
                  <NumberField label="X" value={Math.round(data.components[selComp].transform[4])} onCommit={(v) => placeComponent(selComp, "x", v)} title="Horizontal offset of the component" />
                  <NumberField label="Y" value={Math.round(data.components[selComp].transform[5])} onCommit={(v) => placeComponent(selComp, "y", v)} title="Vertical offset of the component" />
                </div>
                {(() => {
                  const s = readShape(data.components[selComp].transform);
                  const pct = (v: number) => Math.round(v * 1000) / 10;
                  return (
                    <>
                      <div className="transform-grid">
                        <NumberField label="W%" value={pct(s.scaleX)} onCommit={(v) => v !== 0 && reshapeComponent(selComp, { scaleX: v / 100 })} title="Horizontal scale, percent" />
                        <NumberField label="H%" value={pct(s.scaleY)} onCommit={(v) => v !== 0 && reshapeComponent(selComp, { scaleY: v / 100 })} title="Vertical scale, percent; negative when flipped" />
                      </div>
                      <div className="path-row transform-row">
                        <NumberField label="Rotate" value={Math.round(s.rotate * 10) / 10} onCommit={(v) => reshapeComponent(selComp, { rotate: v })} title="Rotation in degrees, counter-clockwise" />
                        <button onClick={() => flipComponent(selComp, "x")} aria-label="Flip component horizontally" title="Flip horizontally">
                          <FlipHorizontal2 size={18} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                        <button onClick={() => flipComponent(selComp, "y")} aria-label="Flip component vertically" title="Flip vertically">
                          <FlipVertical2 size={18} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </div>
                      {s.scaleX !== 1 || s.scaleY !== 1 || s.rotate !== 0 ? (
                        <div className="path-menu">
                          <button onClick={() => reshapeComponent(selComp, { scaleX: 1, scaleY: 1, rotate: 0 })} title="Back to the original size and angle, in place">
                            Reset scale and angle
                          </button>
                        </div>
                      ) : null}
                    </>
                  );
                })()}
                <div className="path-menu">
                  <button onClick={() => decompose(selComp)} title="Turn this component into ordinary contours you can edit">Decompose</button>
                  <button onClick={() => removeComponent(selComp)} title="Remove this component (Delete)">Remove</button>
                </div>
              </>
            ) : data?.components.length ? (
              <div className="path-menu">
                <button onClick={() => decompose(null)} title="Turn every component into ordinary contours">Decompose all</button>
              </div>
            ) : null}
            <form className="add-row" onSubmit={(e) => { e.preventDefault(); addComponent(); }}>
              <input
                list="component-glyphs"
                value={newComponent}
                onChange={(e) => setNewComponent(e.target.value)}
                placeholder="Glyph name"
                aria-label="Glyph to add as a component"
              />
              <datalist id="component-glyphs">
                {(doc.grid?.glyphs ?? []).filter((gl) => gl.name !== glyphName).map((gl) => <option key={gl.name} value={gl.name} />)}
              </datalist>
              <button type="submit" disabled={!newComponent.trim()} title="Add the glyph as a component; an accent attaches by anchor">Add</button>
            </form>
                </>
              ),
              anchors: (
                <>
            {data?.anchors.length ? (
              <ul className="comp-list">
                {data.anchors.map((a, i) => (
                  <li key={i}>
                    <button className={selAnchor === i ? "on" : ""} onClick={() => { setSelAnchor(i); setSelComp(null); setSel(new Set()); }} title={`${a.type} anchor`}>
                      {a.name} <span className="faint">{a.type}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {selAnchor !== null && data?.anchors[selAnchor] ? (
              <>
                <div className="transform-grid">
                  <NumberField label="X" value={Math.round(data.anchors[selAnchor].x)} onCommit={(v) => changeAnchor(selAnchor, { ...data.anchors[selAnchor], x: Math.round(v) })} title="Horizontal position" />
                  <NumberField label="Y" value={Math.round(data.anchors[selAnchor].y)} onCommit={(v) => changeAnchor(selAnchor, { ...data.anchors[selAnchor], y: Math.round(v) })} title="Vertical position" />
                </div>
                <div className="path-menu">
                  <button onClick={() => removeAnchor(selAnchor)} title="Remove this anchor (Delete)">Remove</button>
                </div>
              </>
            ) : null}
            <form className="add-row" onSubmit={(e) => { e.preventDefault(); addGlyphAnchor(); }}>
              <input value={newAnchor.name} onChange={(e) => setNewAnchor({ ...newAnchor, name: e.target.value })} placeholder="Name" aria-label="Anchor name" />
              <select value={newAnchor.type} onChange={(e) => setNewAnchor({ ...newAnchor, type: e.target.value })} aria-label="Anchor type" title="Base: on a letter, where accents attach. Mark: on an accent, the point that attaches">
                <option value="base">Base</option>
                <option value="mark">Mark</option>
              </select>
              <button type="submit" disabled={!newAnchor.name.trim()} title="Add an anchor">Add</button>
            </form>
                </>
              ),
              background: (
                <>
            {bg ? (
              <>
                <div className="transform-grid">
                  <NumberField label="X" value={Math.round(bg.x)} onCommit={(v) => setBg({ ...bg, x: Math.round(v) })} title="Left edge of the image" />
                  <NumberField label="Y" value={Math.round(bg.y)} onCommit={(v) => setBg({ ...bg, y: Math.round(v) })} title="Bottom edge of the image" />
                  <NumberField label="H" value={Math.round(bg.height)} onCommit={(v) => v > 0 && setBg({ ...bg, height: Math.round(v) })} title="Height of the image; the width follows" />
                  <NumberField label="%" value={Math.round(bg.opacity * 100)} onCommit={(v) => setBg({ ...bg, opacity: Math.max(0.05, Math.min(1, v / 100)) })} title="Opacity of the image" />
                </div>
                <div className="offset-row">
                  <NumberField
                    label="Threshold"
                    value={bg.threshold}
                    onCommit={(v) => setBg({ ...bg, threshold: Math.max(1, Math.min(254, Math.round(v))) })}
                    title="Pixels darker than this (0 to 255) are traced as ink"
                  />
                </div>
                <div className="path-menu">
                  <button onClick={traceImage} disabled={!bgImg} title="Trace the dark areas of the image into outlines">Auto-trace</button>
                  {!bg.file ? (
                    <button onClick={() => placeImage(true)} title={`Not found: ${bg.path}. Pick the image again; its place and size stay`}>
                      Find missing image
                    </button>
                  ) : null}
                  <button onClick={() => placeImage()} title="Place another image">Replace image</button>
                  <button onClick={() => setBg(null)} title="Remove the image">Remove image</button>
                </div>
              </>
            ) : (
              <div className="path-menu">
                <button onClick={() => placeImage()} title="Place a picture behind the glyph to draw over or trace. The font keeps a link to the file, not the image">
                  Place image
                </button>
              </div>
            )}
                </>
              ),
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
