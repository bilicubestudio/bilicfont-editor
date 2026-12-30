// Lets the menu bar drive the open glyph editor, and shows the menu what the editor can do right now.
import { create } from "zustand";
import type { PathOp } from "./engine";
import type { ActionId, ToolId } from "./editor/keymap";

export type EditorCommand =
  | { kind: "action"; id: ActionId }
  | { kind: "pathOp"; op: PathOp }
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
];

interface EditorBus {
  /** Set while a glyph editor is mounted. */
  handler: ((c: EditorCommand) => void) | null;
  tool: ToolId | null;
  canPathfind: boolean;
  hasContours: boolean;
  /** Snap dragged points to guides, metrics and other points; kept across glyphs and sessions. */
  snap: boolean;
  toggleSnap: () => void;
}

const SNAP_KEY = "bilic.snap";

export const useEditorBus = create<EditorBus>((set, get) => ({
  handler: null,
  tool: null,
  canPathfind: false,
  hasContours: false,
  snap: localStorage.getItem(SNAP_KEY) !== "off",
  toggleSnap: () => {
    const snap = !get().snap;
    localStorage.setItem(SNAP_KEY, snap ? "on" : "off");
    set({ snap });
  },
}));

export function sendEditorCommand(c: EditorCommand) {
  useEditorBus.getState().handler?.(c);
}
