// How the glyph grid shows each glyph (M19.6): the caption under it (character and name, name, Unicode value or
// glyph index) and which metric lines the cell draws. Kept between sessions.
import { create } from "zustand";

export type GridLabel = "character" | "name" | "unicode" | "index";
export type GridLine = "baseline" | "advance" | "xHeight" | "capHeight" | "width";

export const GRID_LABELS: [GridLabel, string][] = [
  ["character", "Character and name"],
  ["name", "Glyph name"],
  ["unicode", "Unicode value"],
  ["index", "Glyph index"],
];

export const GRID_LINES: [GridLine, string][] = [
  ["baseline", "Baseline"],
  ["advance", "Advance width"],
  ["xHeight", "X-height"],
  ["capHeight", "Cap height"],
  ["width", "Width value"],
];

type Lines = Record<GridLine, boolean>;
const KEY = "bilic.gridView";
const DEFAULT_LINES: Lines = { baseline: true, advance: true, xHeight: false, capHeight: false, width: false };

function stored(): { label: GridLabel; lines: Lines } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const label = GRID_LABELS.some(([id]) => id === v.label) ? (v.label as GridLabel) : "character";
    const lines = { ...DEFAULT_LINES };
    for (const [id] of GRID_LINES) if (typeof v.lines?.[id] === "boolean") lines[id] = v.lines[id];
    return { label, lines };
  } catch {
    return { label: "character", lines: { ...DEFAULT_LINES } };
  }
}

export const useGridView = create<{
  label: GridLabel;
  lines: Lines;
  setLabel: (l: GridLabel) => void;
  toggleLine: (l: GridLine) => void;
  reset: () => void;
}>((set, get) => {
  const keep = () => localStorage.setItem(KEY, JSON.stringify({ label: get().label, lines: get().lines }));
  return {
    ...(typeof localStorage === "undefined" ? { label: "character" as GridLabel, lines: { ...DEFAULT_LINES } } : stored()),
    setLabel: (label) => (set({ label }), keep()),
    toggleLine: (l) => (set({ lines: { ...get().lines, [l]: !get().lines[l] } }), keep()),
    reset: () => (set({ label: "character", lines: { ...DEFAULT_LINES } }), localStorage.removeItem(KEY)),
  };
});

export function codepoint(u: number | null): string {
  return u == null ? "" : "U+" + u.toString(16).toUpperCase().padStart(4, "0");
}

/** The caption text for a cell: [left, right]. The character mode shows the character with the name beside it
 *  when they differ; a glyph without Unicode shows its name where the value would be. */
export function gridCaption(label: GridLabel, cell: { name: string; unicode: number | null }, char: string | null, index: number): [string, string] {
  switch (label) {
    case "name":
      return [cell.name, ""];
    case "unicode":
      return cell.unicode == null ? [cell.name, ""] : [codepoint(cell.unicode), ""];
    case "index":
      return [String(index), cell.name];
    default:
      return [char ?? "", char === cell.name ? "" : cell.name];
  }
}
