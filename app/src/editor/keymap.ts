// Glyph editor shortcuts. The default preset follows Adobe Illustrator so its users feel at home;
// bindings a user sets are stored under `bilic.keymap` and override the preset.
// The full list of tools and keys is in docs/tools-and-shortcuts.md.

export type ToolId =
  | "selection"
  | "direct"
  | "pen"
  | "addAnchor"
  | "deleteAnchor"
  | "anchorPoint"
  | "pointReduce"
  | "smooth"
  | "pencil"
  | "brush"
  | "width"
  | "shapeBuilder"
  | "rectangle"
  | "ellipse"
  | "knife"
  | "scissors"
  | "eraser"
  | "freeTransform"
  | "rotate"
  | "reflect"
  | "scale"
  | "measure"
  | "hand"
  | "zoom";

export type ActionId =
  | `tool.${ToolId}`
  | "view.zoomIn"
  | "view.zoomOut"
  | "view.fit"
  | "view.actualSize"
  | "view.snap"
  | "view.grid"
  | "view.tunni"
  | "view.comb"
  | "view.sample"
  | "view.preview"
  | "view.boundingBox"
  | "path.toggleStroke"
  | "edit.selectAll"
  | "edit.copy"
  | "edit.cut"
  | "edit.paste"
  | "path.join"
  | "edit.group"
  | "edit.ungroup"
  | "edit.hide"
  | "edit.lock"
  | "edit.showAll"
  | "edit.unlockAll"
  | "path.balance"
  | "path.harmonize"
  | "path.toCorner"
  | "path.toSmooth"
  | "path.removeAnchors"
  | "path.cutAtAnchors"
  | "path.makeFirst"
  | "path.hvCurve"
  | "path.tangent"
  | "path.makeLine"
  | "path.makeArc"
  | "path.centerHandles"
  | "path.insertPoint"
  | "path.findIntersections"
  | "path.mergeToLine"
  | "edit.nextPoint"
  | "edit.prevPoint"
  | "edit.selectOpen"
  | "path.orderFirst"
  | "path.orderEarlier"
  | "path.orderLater"
  | "path.orderLast"
  | "path.clockwise"
  | "path.counterClockwise"
  | "path.canonicalStart"
  | "path.canonicalContours"
  | "path.average"
  | "edit.repeatTransform"
  | "path.averageH"
  | "path.averageV"
  | "path.namePoint"
  | "hint.addH"
  | "hint.addV"
  | "hint.addD"
  | "edit.findReplace"
  | "path.nameContour"
  | "edit.deselect"
  | "edit.invert"
  | "edit.selectContour"
  | "transform.rotate"
  | "transform.scale"
  | "transform.reflect"
  | "view.handles";

/** A key combination such as "v", "Shift+c" or "Ctrl+=". Ctrl also matches Cmd on macOS. */
export type Combo = string;

export const ILLUSTRATOR: Record<ActionId, Combo[]> = {
  "tool.selection": ["v"],
  "tool.direct": ["a"],
  "tool.pen": ["p"],
  // "=" is the unshifted "+" key on most layouts.
  "tool.addAnchor": ["+", "="],
  "tool.deleteAnchor": ["-"],
  "tool.anchorPoint": ["Shift+c"],
  "tool.pointReduce": ["Shift+b"],
  "tool.smooth": [],
  "tool.pencil": ["n"],
  "tool.brush": ["b"],
  "tool.width": ["Shift+w"],
  "tool.shapeBuilder": ["Shift+m"],
  "tool.rectangle": ["m"],
  "tool.ellipse": ["l"],
  "tool.knife": ["c"],
  "tool.scissors": ["k"],
  "tool.eraser": ["Shift+e"],
  "tool.freeTransform": ["e"],
  "tool.rotate": ["r"],
  "tool.reflect": ["o"],
  "tool.scale": ["s"],
  "tool.measure": ["i"],
  "tool.hand": ["h"],
  "tool.zoom": ["z"],
  "view.zoomIn": ["Ctrl+=", "Ctrl++"],
  "view.zoomOut": ["Ctrl+-"],
  "view.fit": ["Ctrl+0"],
  "view.actualSize": ["Ctrl+1"],
  "view.snap": ["Ctrl+u"],
  "view.grid": ["Ctrl+'"],
  "view.tunni": [],
  "view.comb": [],
  "view.sample": [],
  // Ctrl+Y is redo here, so Preview gets the key above Tab.
  "view.preview": ["`"],
  "view.boundingBox": ["Ctrl+Shift+b"],
  // Shape/Stroke: picked closed contours swap between outline and stroke skeleton; with none picked, the drawing mode.
  "path.toggleStroke": ["Shift+x"],
  "edit.selectAll": ["Ctrl+a"],
  "edit.copy": ["Ctrl+c"],
  "edit.cut": ["Ctrl+x"],
  "edit.paste": ["Ctrl+v"],
  "path.join": ["Ctrl+j"],
  // As in Illustrator; View > Go to glyph moved to Ctrl+Alt+G for it.
  "edit.group": ["Ctrl+g"],
  "edit.ungroup": ["Ctrl+Shift+g"],
  // Hide and lock the selection, show and unlock everything, with Illustrator's keys.
  "edit.hide": ["Ctrl+3"],
  "edit.lock": ["Ctrl+2"],
  "edit.showAll": ["Ctrl+Alt+3"],
  "edit.unlockAll": ["Ctrl+Alt+2"],
  "path.balance": [],
  "path.harmonize": [],
  "path.toCorner": [],
  "path.toSmooth": [],
  "path.removeAnchors": [],
  "path.cutAtAnchors": [],
  "view.handles": [],
  "path.makeFirst": [],
  "path.hvCurve": [],
  "path.tangent": [],
  "path.makeLine": [],
  "path.makeArc": [],
  "path.centerHandles": [],
  "path.insertPoint": [],
  "path.findIntersections": [],
  "path.mergeToLine": [],
  "edit.nextPoint": ["."],
  "edit.prevPoint": [","],
  "edit.selectOpen": [],
  "path.orderFirst": [],
  "path.orderEarlier": [],
  "path.orderLater": [],
  "path.orderLast": [],
  "path.clockwise": [],
  "path.counterClockwise": [],
  "path.canonicalStart": [],
  "path.canonicalContours": [],
  "path.average": ["Ctrl+Alt+j"],
  "edit.repeatTransform": ["Ctrl+d"],
  "path.averageH": [],
  "path.averageV": [],
  "path.namePoint": [],
  "hint.addH": [],
  "hint.addV": [],
  "hint.addD": [],
  "edit.findReplace": [],
  "path.nameContour": [],
  "edit.deselect": ["Ctrl+Shift+a"],
  "edit.invert": [],
  "edit.selectContour": [],
  "transform.rotate": [],
  "transform.scale": [],
  "transform.reflect": [],
};

const STORAGE_KEY = "bilic.keymap";

function userBindings(): Partial<Record<ActionId, Combo[]>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<ActionId, Combo[]>>) : {};
  } catch {
    return {};
  }
}

let active: Record<ActionId, Combo[]> | null = null;

export function keymap(): Record<ActionId, Combo[]> {
  active ??= { ...ILLUSTRATOR, ...userBindings() };
  return active;
}

/** Normalised combo for a keyboard event, e.g. "Ctrl+Shift+z". */
export function comboOf(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): Combo {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  // Shift is part of the character for symbols ("+" is Shift+=), so only name it for letters and named keys.
  if (e.shiftKey && (/^[a-z]$/.test(k) || k.length > 1)) parts.push("Shift");
  parts.push(k);
  return parts.join("+");
}

/** The action bound to a keyboard event, if any. */
export function actionFor(e: Parameters<typeof comboOf>[0]): ActionId | null {
  const combo = comboOf(e);
  const map = keymap();
  for (const id of Object.keys(map) as ActionId[]) if (map[id].includes(combo)) return id;
  return null;
}

/** First binding of an action, for tooltips: "V", "Shift+C", "Ctrl+0". */
export function label(id: ActionId): string {
  const c = keymap()[id]?.[0];
  if (!c) return "";
  return c
    .split("+")
    .map((p, i, all) => (i === all.length - 1 && p.length === 1 ? p.toUpperCase() : p))
    .join("+")
    .replace(/\+\+$/, "++");
}

function saveUserBindings(u: Partial<Record<ActionId, Combo[]>>) {
  if (Object.keys(u).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(u));
  else localStorage.removeItem(STORAGE_KEY);
  active = null;
}

/** The user changed this action's keys (Edit > Preferences > Shortcuts). */
export function isCustom(id: ActionId): boolean {
  return id in userBindings();
}

/**
 * Give an action one key, or none (`null`). Any other action that had the key loses it, so a key never does two
 * things.
 */
export function setBinding(id: ActionId, combo: Combo | null) {
  const u = userBindings();
  const map = keymap();
  if (combo) {
    for (const other of Object.keys(map) as ActionId[]) {
      if (other !== id && map[other].includes(combo)) u[other] = map[other].filter((c) => c !== combo);
    }
  }
  u[id] = combo ? [combo] : [];
  saveUserBindings(u);
}

/** Back to the preset's keys for one action, or for all of them. */
export function resetBinding(id?: ActionId) {
  if (!id) return saveUserBindings({});
  const u = userBindings();
  delete u[id];
  // The preset's keys come back to this action: any other action that took one gives it up.
  const map = keymap();
  for (const combo of ILLUSTRATOR[id] ?? []) {
    for (const other of Object.keys(map) as ActionId[]) {
      if (other !== id && map[other].includes(combo)) u[other] = map[other].filter((c) => c !== combo);
    }
  }
  saveUserBindings(u);
}

/** The action that has this key now, if any. */
export function actionWith(combo: Combo): ActionId | null {
  const map = keymap();
  for (const id of Object.keys(map) as ActionId[]) if (map[id].includes(combo)) return id;
  return null;
}
