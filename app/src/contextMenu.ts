// Right-click menus: which entries of the menu bar they show. The entries are taken from the menu bar itself, so
// commands, labels and shortcuts stay the same; entries that do not apply now are left out.
import { create } from "zustand";
import type { Item, Menu } from "./components/MenuBar";

export type ContextKind = "canvas" | "grid";

interface ContextMenuState {
  open: { x: number; y: number; kind: ContextKind } | null;
  show: (x: number, y: number, kind: ContextKind) => void;
  hide: () => void;
}

export const useContextMenu = create<ContextMenuState>((set) => ({
  open: null,
  show: (x, y, kind) => set({ open: { x, y, kind } }),
  hide: () => set({ open: null }),
}));

/** A menu bar entry: menu title, then labels down the submenus. A label matches its start ("Rename" matches "Rename a…"). */
type Path = [menu: string, ...labels: string[]];

function find(menus: Menu[], [title, ...labels]: Path): Item | null {
  let list: Item[] | undefined = menus.find((m) => m.title === title)?.items;
  let found: Item | null = null;
  for (const l of labels) {
    found = list?.find((it) => it !== "sep" && it.label.startsWith(l)) ?? null;
    if (!found || found === "sep") return null;
    list = "sub" in found ? found.sub : undefined;
  }
  return found;
}

/** Leave out what is disabled, empty submenus and doubled or dangling separators. */
export function usable(items: Item[]): Item[] {
  const out: Item[] = [];
  for (const it of items) {
    if (it === "sep") {
      if (out.length && out[out.length - 1] !== "sep") out.push(it);
      continue;
    }
    if (it.disabled) continue;
    if ("sub" in it) {
      const sub = usable(it.sub);
      if (sub.length) out.push({ ...it, sub });
      continue;
    }
    out.push(it);
  }
  while (out[out.length - 1] === "sep") out.pop();
  return out;
}

const CANVAS_SELECTED: (Path | "sep")[] = [
  ["Edit", "Cut"], ["Edit", "Copy"], ["Edit", "Paste"],
  "sep",
  ["Element", "Group"], ["Element", "Ungroup"], ["Element", "Hide selection"], ["Element", "Lock selection"],
  "sep",
  ["Point", "Convert to corner"], ["Point", "Convert to smooth"], ["Point", "Join"],
  ["Point", "Cut at selected anchors"], ["Point", "Remove selected anchors"], ["Point", "Make first"], ["Point", "Average points"],
  "sep",
  ["Element", "Overlap"], ["Element", "Reverse direction"], ["Element", "Correct direction"],
  "sep",
  ["Element", "Transformations"], ["Element", "Shape ↔ stroke"],
];

const CANVAS_EMPTY: (Path | "sep")[] = [
  ["Edit", "Paste"], ["Edit", "Select"],
  "sep",
  ["Element", "Show all"], ["Element", "Unlock all"],
  "sep",
  ["Element", "Overlap", "Remove overlap"], ["Element", "Correct direction"], ["Element", "Add extrema"], ["Element", "Simplify"],
  "sep",
  ["Element", "Shape ↔ stroke"], ["View", "Fit glyph"],
];

const GRID: (Path | "sep")[] = [
  ["Glyph", "Rename"], ["Glyph", "Duplicate"], ["Glyph", "Delete"],
  "sep",
  ["Glyph", "Copy outline"], ["Glyph", "Paste into"],
  "sep",
  ["Glyph", "Mark color"], ["Glyph", "Build accented glyphs"],
];

/** The entries for a right-click: on the canvas with or without selected points, or on the glyph grid. */
export function contextItems(menus: Menu[], kind: ContextKind, selectedPoints: number): Item[] {
  const plan = kind === "grid" ? GRID : selectedPoints ? CANVAS_SELECTED : CANVAS_EMPTY;
  return usable(plan.map((p) => (p === "sep" ? "sep" : find(menus, p) ?? "sep")));
}
