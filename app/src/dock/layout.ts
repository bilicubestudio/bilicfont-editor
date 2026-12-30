// The panel dock's layout as plain data: which panels there are, their order, which are closed or folded, and
// whether the dock shows as an icon strip. Pure functions, so the rules are testable without React.

export type PanelId =
  | "font"
  | "metrics"
  | "glyph"
  | "transform"
  | "align"
  | "pathfinder"
  | "offset"
  | "corners"
  | "path"
  | "components"
  | "anchors"
  | "background";

/** Panels that belong to the glyph editor: shown only while a glyph is open. */
export const EDITOR_PANELS: ReadonlySet<PanelId> = new Set([
  "transform",
  "align",
  "pathfinder",
  "offset",
  "corners",
  "path",
  "components",
  "anchors",
  "background",
]);

export const PANEL_TITLES: Record<PanelId, string> = {
  font: "Font",
  metrics: "Metrics",
  glyph: "Glyph",
  transform: "Transform",
  align: "Align",
  pathfinder: "Pathfinder",
  offset: "Offset",
  corners: "Corners",
  path: "Path",
  components: "Components",
  anchors: "Anchors",
  background: "Background image",
};

export interface DockLayout {
  order: PanelId[];
  /** Closed with ×; brought back from the Window menu. */
  hidden: PanelId[];
  /** Folded to just the title. */
  folded: PanelId[];
  /** The dock shows as a strip of icons; a click opens one panel beside it. */
  icons: boolean;
}

export const DEFAULT_LAYOUT: DockLayout = {
  order: ["transform", "align", "pathfinder", "offset", "corners", "path", "components", "anchors", "background", "glyph", "font", "metrics"],
  hidden: [],
  folded: ["offset", "corners", "components", "anchors", "background", "metrics"],
  icons: false,
};

const ALL = new Set<PanelId>(DEFAULT_LAYOUT.order);
const only = (list: unknown): PanelId[] =>
  Array.isArray(list) ? [...new Set(list.filter((x): x is PanelId => typeof x === "string" && ALL.has(x as PanelId)))] : [];

/** A stored layout made safe: unknown panels dropped, panels added since it was saved put back in their default place. */
export function normalize(stored: unknown): DockLayout {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<Record<keyof DockLayout, unknown>>;
  const order = only(s.order);
  for (const id of DEFAULT_LAYOUT.order) {
    if (order.includes(id)) continue;
    // After the panel it follows by default, or first.
    const before = DEFAULT_LAYOUT.order.slice(0, DEFAULT_LAYOUT.order.indexOf(id)).reverse().find((p) => order.includes(p));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  }
  return {
    order,
    hidden: s.hidden === undefined ? DEFAULT_LAYOUT.hidden : only(s.hidden),
    folded: s.folded === undefined ? DEFAULT_LAYOUT.folded : only(s.folded),
    icons: typeof s.icons === "boolean" ? s.icons : DEFAULT_LAYOUT.icons,
  };
}

/** `id` moved so it lands before `before` (or last when null). */
export function moveTo(order: PanelId[], id: PanelId, before: PanelId | null): PanelId[] {
  if (id === before) return order;
  const rest = order.filter((p) => p !== id);
  const at = before ? rest.indexOf(before) : -1;
  if (at < 0) return [...rest, id];
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

export const toggleIn = (list: PanelId[], id: PanelId, on: boolean): PanelId[] =>
  on ? (list.includes(id) ? list : [...list, id]) : list.filter((p) => p !== id);

/** The panels to show, in order: open ones, and editor panels only while a glyph is open. */
export function visiblePanels(l: DockLayout, editing: boolean): PanelId[] {
  return l.order.filter((id) => !l.hidden.includes(id) && (editing || !EDITOR_PANELS.has(id)));
}
