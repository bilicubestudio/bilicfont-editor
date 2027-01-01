// Lets the menu bar drive the open glyph editor, and shows the menu what the editor can do right now.
import { create } from "zustand";
import { readQa, type QaFlags, type QaKey } from "./editor/qa";
import type { PathOp, PathOpOptions } from "./engine";
import type { ActionId, ToolId } from "./editor/keymap";

export type EditorCommand =
  | { kind: "action"; id: ActionId }
  | { kind: "pathOp"; op: PathOp; options?: PathOpOptions }
  | { kind: "offset" }
  | { kind: "outlineStroke" };

export const PATHFINDER_OPS: { op: PathOp; name: string; hint: string }[] = [
  { op: "unite", name: "Unite", hint: "merge the selected contours into one shape" },
  { op: "minusFront", name: "Minus front", hint: "cut the front (last drawn) contour out of the others" },
  { op: "intersect", name: "Intersect", hint: "keep only the area the selected contours share" },
  { op: "exclude", name: "Exclude overlap", hint: "keep the areas covered once, cutting out the overlap" },
];

export const PATH_MENU_OPS: { op: PathOp; name: string }[] = [
  { op: "removeOverlap", name: "Remove overlap" },
  { op: "addExtrema", name: "Add extrema" },
  { op: "simplify", name: "Simplify" },
  { op: "correctDirection", name: "Correct direction" },
  { op: "reverse", name: "Reverse direction" },
  { op: "round", name: "Round to integers" },
  { op: "roundHundredths", name: "Round to hundredths" },
  { op: "addInflections", name: "Add points of inflection" },
  { op: "cleanup", name: "Cleanup glyph" },
  { op: "cluster", name: "Cluster" },
];

/** The clean-ups that also work on whole glyphs picked in the grid (glyphs.pathOp). */
export const GLYPH_CLEANUPS: PathOp[] = ["removeOverlap", "simplify", "cleanup", "addExtrema", "addInflections", "round", "roundHundredths", "cluster", "correctDirection"];

/** What the open glyph editor tells the status bar. */
export interface EditorStatus {
  tool: string;
  hint: string;
  /** The pointer in font units, while it is over the canvas. */
  cursor: { x: number; y: number } | null;
  /** What is selected, in words, e.g. "3 points" or "Component acutecomb". */
  selection: string | null;
  /** Size of the selected points' bounds, in font units, when more than one point is selected. */
  size: { w: number; h: number } | null;
  /** Screen pixels per font unit, as a percentage. */
  zoom: number;
}

interface EditorBus {
  /** Set while a glyph editor is mounted. */
  handler: ((c: EditorCommand) => void) | null;
  tool: ToolId | null;
  canPathfind: boolean;
  hasContours: boolean;
  /** How many points are selected in the open glyph (the canvas context menu follows it). */
  selectedPoints: number;
  status: EditorStatus | null;
  /** Snap dragged points to guides, metrics and other points; kept across glyphs and sessions. */
  snap: boolean;
  toggleSnap: () => void;
  /** Snap to a grid of `gridStep` font units, drawn on the canvas; kept across glyphs and sessions. */
  grid: boolean;
  gridStep: number;
  toggleGrid: () => void;
  setGridStep: (step: number) => void;
  /** Show the handles (off-curve points) of curves; View > Show > Handles. */
  handles: boolean;
  setHandles: (on: boolean) => void;
  /** Show Tunni lines on curve segments, with a grip to drag both handles at once. */
  tunni: boolean;
  toggleTunni: () => void;
  /** Show the curvature comb on every curve. */
  comb: boolean;
  toggleComb: () => void;
  /** Show the glyph's PostScript stem hints as bands; kept across sessions. */
  hints: boolean;
  toggleHints: () => void;
  /** The glyph's character in a system font, outlined faintly behind the outline, to judge the size; kept across sessions. */
  sample: boolean;
  toggleSample: () => void;
  /** Preview: the glyph drawn solid as in text, without points, handles or other editing marks. Not kept. */
  preview: boolean;
  togglePreview: () => void;
  /** Bounding box with resize handles around a selection made with the Selection tool; kept across sessions. */
  boundingBox: boolean;
  toggleBoundingBox: () => void;
  /** Stroke mode: closed shapes drawn from now on (Pen, Rectangle, Ellipse) are stroke skeletons; kept across sessions. */
  strokeMode: boolean;
  toggleStrokeMode: () => void;
  /** Preview cards with a picture of the tool at work when the pointer rests on a tool in the rail; kept across sessions. */
  toolPreviews: boolean;
  toggleToolPreviews: () => void;
  /** QA marks in the editor (View → Show, M19.5); kept across sessions. */
  qa: QaFlags;
  toggleQa: (k: QaKey) => void;
}


const SNAP_KEY = "bilic.snap";
const TUNNI_KEY = "bilic.tunni";
const COMB_KEY = "bilic.comb";
const HINTS_KEY = "bilic.hints";
const SAMPLE_KEY = "bilic.sample";
const STROKE_MODE_KEY = "bilic.strokeMode";
const GRID_KEY = "bilic.grid";
const BOX_KEY = "bilic.boundingBox";
const TOOL_PREVIEWS_KEY = "bilic.toolPreviews";
const GRID_STEP_KEY = "bilic.gridStep";
const QA_KEY = "bilic.qaMarks";

export const useEditorBus = create<EditorBus>((set, get) => ({
  handler: null,
  tool: null,
  canPathfind: false,
  hasContours: false,
  selectedPoints: 0,
  status: null,
  snap: localStorage.getItem(SNAP_KEY) !== "off",
  handles: localStorage.getItem("bilic.handles") !== "hidden",
  tunni: localStorage.getItem(TUNNI_KEY) === "on",
  comb: localStorage.getItem(COMB_KEY) === "on",
  hints: localStorage.getItem(HINTS_KEY) === "on",
  sample: localStorage.getItem(SAMPLE_KEY) !== "off",
  toggleSample: () => {
    const sample = !get().sample;
    localStorage.setItem(SAMPLE_KEY, sample ? "on" : "off");
    set({ sample });
  },
  grid: localStorage.getItem(GRID_KEY) === "on",
  gridStep: Math.max(1, Number(localStorage.getItem(GRID_STEP_KEY)) || 10),
  toggleGrid: () => {
    const grid = !get().grid;
    localStorage.setItem(GRID_KEY, grid ? "on" : "off");
    set({ grid });
  },
  setGridStep: (step) => {
    const gridStep = Math.max(1, Math.min(1000, Math.round(step)));
    localStorage.setItem(GRID_STEP_KEY, String(gridStep));
    set({ gridStep });
  },
  preview: false,
  togglePreview: () => set({ preview: !get().preview }),
  boundingBox: localStorage.getItem(BOX_KEY) !== "off",
  toggleBoundingBox: () => {
    const boundingBox = !get().boundingBox;
    localStorage.setItem(BOX_KEY, boundingBox ? "on" : "off");
    set({ boundingBox });
  },
  toolPreviews: localStorage.getItem(TOOL_PREVIEWS_KEY) !== "off",
  toggleToolPreviews: () => {
    const toolPreviews = !get().toolPreviews;
    localStorage.setItem(TOOL_PREVIEWS_KEY, toolPreviews ? "on" : "off");
    set({ toolPreviews });
  },
  strokeMode: localStorage.getItem(STROKE_MODE_KEY) === "on",
  toggleStrokeMode: () => {
    const strokeMode = !get().strokeMode;
    localStorage.setItem(STROKE_MODE_KEY, strokeMode ? "on" : "off");
    set({ strokeMode });
  },
  qa: readQa(localStorage.getItem(QA_KEY)),
  toggleQa: (k) => {
    const qa = { ...get().qa, [k]: !get().qa[k] };
    localStorage.setItem(QA_KEY, JSON.stringify(qa));
    set({ qa });
  },
  toggleComb: () => {
    const comb = !get().comb;
    localStorage.setItem(COMB_KEY, comb ? "on" : "off");
    set({ comb });
  },
  toggleHints: () => {
    const hints = !get().hints;
    localStorage.setItem(HINTS_KEY, hints ? "on" : "off");
    set({ hints });
  },
  setHandles: (handles) => {
    localStorage.setItem("bilic.handles", handles ? "shown" : "hidden");
    set({ handles });
  },
  toggleTunni: () => {
    const tunni = !get().tunni;
    localStorage.setItem(TUNNI_KEY, tunni ? "on" : "off");
    set({ tunni });
  },
  toggleSnap: () => {
    const snap = !get().snap;
    localStorage.setItem(SNAP_KEY, snap ? "on" : "off");
    set({ snap });
  },
}));

export function sendEditorCommand(c: EditorCommand) {
  useEditorBus.getState().handler?.(c);
}
