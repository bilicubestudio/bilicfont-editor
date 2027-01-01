// The shortcut sheet (Ctrl+/): read from the active keymap, so it always matches the keys that work.
import { keymap, type ActionId, type Combo } from "./editor/keymap";
import { TOOLS } from "./components/glyphEditor/tools";

const NAMES: Record<Exclude<ActionId, `tool.${string}`>, string> = {
  "view.zoomIn": "Zoom in",
  "view.zoomOut": "Zoom out",
  "view.fit": "Fit glyph",
  "view.actualSize": "Actual size",
  "view.snap": "Snapping",
  "view.grid": "Snap to grid",
  "view.tunni": "Tunni lines",
  "view.comb": "Curvature comb",
  "view.sample": "Sample letter",
  "view.preview": "Glyph preview",
  "view.boundingBox": "Bounding box",
  "view.handles": "Handles",
  "path.toggleStroke": "Shape ↔ stroke",
  "edit.selectAll": "Select all",
  "edit.copy": "Copy",
  "edit.cut": "Cut",
  "edit.paste": "Paste",
  "edit.deselect": "Deselect",
  "edit.invert": "Invert selection",
  "edit.selectContour": "Select whole contour",
  "edit.repeatTransform": "Repeat transform",
  "path.join": "Join",
  "edit.group": "Group",
  "edit.ungroup": "Ungroup",
  "edit.hide": "Hide selection",
  "edit.lock": "Lock selection",
  "edit.showAll": "Show all",
  "edit.unlockAll": "Unlock all",
  "path.balance": "Balance handles",
  "path.harmonize": "Harmonize",
  "path.toCorner": "Convert to corner",
  "path.toSmooth": "Convert to smooth",
  "path.removeAnchors": "Remove selected anchors",
  "path.cutAtAnchors": "Cut at selected anchors",
  "path.makeFirst": "Make first",
  "path.hvCurve": "HV curve",
  "path.tangent": "Tangent",
  "path.makeLine": "Make line",
  "path.makeArc": "Make arc",
  "path.centerHandles": "Center between control points",
  "path.insertPoint": "Insert point at",
  "path.findIntersections": "Find intersections",
  "path.mergeToLine": "Merge to line",
  "edit.nextPoint": "Next point",
  "edit.prevPoint": "Previous point",
  "edit.selectOpen": "Select open contours",
  "path.orderFirst": "Bring contours to first",
  "path.orderEarlier": "Move contours earlier",
  "path.orderLater": "Move contours later",
  "path.orderLast": "Send contours to last",
  "path.clockwise": "Clockwise",
  "path.counterClockwise": "Counter-clockwise",
  "path.canonicalStart": "Canonical start point",
  "path.canonicalContours": "Canonical contours",
  "path.average": "Average points",
  "path.averageH": "Average points, horizontal",
  "path.averageV": "Average points, vertical",
  "path.namePoint": "Name point…",
  "hint.addH": "Add horizontal hint",
  "hint.addV": "Add vertical hint",
  "hint.addD": "Add diagonal hint",
  "edit.findReplace": "Find / replace…",
  "path.nameContour": "Name contour…",
  "transform.rotate": "Rotate…",
  "transform.scale": "Scale…",
  "transform.reflect": "Reflect…",
};

/** Shortcuts that live outside the glyph editor's keymap (the app and the font window). */
export const GENERAL: [string, Combo[]][] = [
  ["Command palette", ["Ctrl+K"]],
  ["Keyboard shortcuts", ["Ctrl+/"]],
  ["New font", ["Ctrl+N"]],
  ["Open…", ["Ctrl+O"]],
  ["Save", ["Ctrl+S"]],
  ["Save as…", ["Ctrl+Shift+S"]],
  ["Export…", ["Ctrl+E"]],
  ["Proof / Print…", ["Ctrl+P"]],
  ["Undo", ["Ctrl+Z"]],
  ["Redo", ["Ctrl+Y", "Ctrl+Shift+Z"]],
  ["Close glyph tab, or the font", ["Ctrl+W"]],
  ["Next / previous glyph", ["]", "[", "Ctrl+]", "Ctrl+["]],
  ["Back to the font window", ["Esc"]],
  ["Rename glyph", ["F2"]],
  ["Duplicate glyphs (grid)", ["Ctrl+D"]],
  ["Delete glyphs (grid)", ["Del"]],
];

/** "Shift+c" → "Shift+C", "Ctrl+=" stays. */
export function prettyCombo(c: Combo): string {
  return c
    .split("+")
    .map((p, i, all) => (i === all.length - 1 && p.length === 1 ? p.toUpperCase() : p))
    .join("+")
    .replace(/\+\+$/, "++");
}

export interface ShortcutGroup {
  title: string;
  rows: { name: string; keys: string[] }[];
}

/** The sheet's groups; actions without a key are left out. */
export function shortcutGroups(map: Record<ActionId, Combo[]> = keymap()): ShortcutGroup[] {
  const tools = TOOLS.filter((t) => map[`tool.${t.id}` as ActionId]?.length).map((t) => ({
    name: t.name,
    keys: map[`tool.${t.id}` as ActionId].map(prettyCombo),
  }));
  const of = (prefixes: string[]) =>
    (Object.keys(NAMES) as (keyof typeof NAMES)[])
      .filter((id) => prefixes.some((p) => id.startsWith(p)) && map[id]?.length)
      .map((id) => ({ name: NAMES[id], keys: map[id].map(prettyCombo) }));
  return [
    { title: "General", rows: GENERAL.map(([name, keys]) => ({ name, keys })) },
    { title: "Tools", rows: tools },
    { title: "Edit and points", rows: of(["edit.", "path.", "transform."]) },
    { title: "View", rows: of(["view."]) },
  ].filter((g) => g.rows.length);
}

/** Keys the app itself uses (Save, Undo…): the editor's actions can't take them. */
export function appCombo(c: Combo): string | null {
  const norm = (k: string) => k.toLowerCase();
  for (const [name, keys] of GENERAL) if (keys.some((k) => norm(k) === norm(c))) return name;
  return null;
}

export interface EditableAction {
  id: ActionId;
  name: string;
  group: string;
}

/** Every glyph-editor action, with or without a key, for the shortcut editor in Preferences. */
export function editableActions(): EditableAction[] {
  const tools = TOOLS.map((t) => ({ id: `tool.${t.id}` as ActionId, name: t.name, group: "Tools" }));
  const rest = (Object.keys(NAMES) as (keyof typeof NAMES)[]).map((id) => ({
    id: id as ActionId,
    name: NAMES[id],
    group: id.startsWith("view.") ? "View" : "Edit and points",
  }));
  return [...tools, ...rest.filter((a) => a.group === "Edit and points"), ...rest.filter((a) => a.group === "View")];
}
