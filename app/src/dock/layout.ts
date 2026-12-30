// The panel dock's layout as plain data: panels sit in groups (shown as tabs), groups stack top to bottom; some
// panels are closed, some groups folded, and the dock may show as an icon strip. Pure functions, so the rules are
// testable without React.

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
  background: "Background",
};

export interface DockLayout {
  /** Groups top to bottom; each lists its panels in tab order. */
  groups: PanelId[][];
  /** The chosen tab of each group: the first of its panels found here. */
  active: PanelId[];
  /** Closed with ×; brought back from the Window menu. */
  hidden: PanelId[];
  /** A group is folded to its tab row when any of its panels is listed. */
  folded: PanelId[];
  /** The dock shows as a strip of icons; a click opens a group beside it. */
  icons: boolean;
}

export const DEFAULT_LAYOUT: DockLayout = {
  groups: [
    ["transform", "align", "pathfinder"],
    ["path", "offset", "corners"],
    ["components", "anchors"],
    ["background"],
    ["glyph"],
    ["font", "metrics"],
  ],
  active: [],
  hidden: [],
  folded: [],
  icons: false,
};

const DEFAULT_ORDER = DEFAULT_LAYOUT.groups.flat();
const ALL = new Set<PanelId>(DEFAULT_ORDER);
const isPanel = (x: unknown): x is PanelId => typeof x === "string" && ALL.has(x as PanelId);
const only = (list: unknown): PanelId[] => (Array.isArray(list) ? [...new Set(list.filter(isPanel))] : []);

/**
 * A stored layout made safe: unknown panels dropped, each panel in one group, panels added since it was saved
 * put back in their default group (or a group of their own). A layout from before groups (a flat `order`) takes
 * the default groups and folding, and keeps which panels were closed and the icon mode.
 */
export function normalize(stored: unknown): DockLayout {
  const s = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>;
  const seen = new Set<PanelId>();
  const take = (list: unknown) => only(list).filter((p) => !seen.has(p) && seen.add(p));
  let groups: PanelId[][];
  if (Array.isArray(s.groups)) groups = s.groups.map(take).filter((g) => g.length);
  else groups = DEFAULT_LAYOUT.groups.map(take);
  for (const id of DEFAULT_ORDER) {
    if (seen.has(id)) continue;
    // Beside a panel it shares a group with by default, else after the last group.
    const mates = DEFAULT_LAYOUT.groups.find((g) => g.includes(id))!;
    const home = groups.find((g) => g.some((p) => mates.includes(p)));
    if (home) home.push(id);
    else groups = [...groups, [id]];
    seen.add(id);
  }
  return {
    groups,
    active: s.active === undefined ? [...DEFAULT_LAYOUT.active] : only(s.active),
    hidden: s.hidden === undefined ? [...DEFAULT_LAYOUT.hidden] : only(s.hidden),
    // Folding was per panel before groups; per group now, so an old list would fold whole groups.
    folded: s.folded === undefined || !Array.isArray(s.groups) ? [...DEFAULT_LAYOUT.folded] : only(s.folded),
    icons: typeof s.icons === "boolean" ? s.icons : DEFAULT_LAYOUT.icons,
  };
}

const groupOf = (groups: PanelId[][], id: PanelId) => groups.find((g) => g.includes(id));

/** Where a dragged panel or group lands: into the group holding `join` before tab `before`, or in the gap above
 *  the group holding `gap` (null: at the bottom). */
export type DropTarget = { join: PanelId; before: PanelId | null } | { gap: PanelId | null };

/** One panel taken out of its group and dropped at `to`; a group it leaves empty disappears. */
export function movePanel(groups: PanelId[][], id: PanelId, to: DropTarget): PanelId[][] {
  if ("join" in to && to.before === id) return groups;
  const anchor = "join" in to ? to.join : to.gap;
  const rest = groups.map((g) => g.filter((p) => p !== id));
  // Find the target group before empty groups are dropped; if it was the panel's own (now empty), stay there.
  let at = anchor ? rest.findIndex((g, i) => g.includes(anchor) || (anchor === id && groups[i].includes(id))) : -1;
  if ("join" in to) {
    if (at < 0) return groups;
    const g = rest[at];
    const b = to.before ? g.indexOf(to.before) : -1;
    rest[at] = b < 0 ? [...g, id] : [...g.slice(0, b), id, ...g.slice(b)];
    return rest.filter((x) => x.length);
  }
  if (at < 0) at = rest.length;
  const out = [...rest.slice(0, at), [id], ...rest.slice(at)];
  return out.filter((x) => x.length);
}

/** The whole group holding `id` moved into the gap above the group holding `gap` (null: to the bottom). */
export function moveGroup(groups: PanelId[][], id: PanelId, gap: PanelId | null): PanelId[][] {
  const g = groupOf(groups, id);
  if (!g || (gap && g.includes(gap))) return groups;
  const rest = groups.filter((x) => x !== g);
  const at = gap ? rest.findIndex((x) => x.includes(gap)) : -1;
  return at < 0 ? [...rest, g] : [...rest.slice(0, at), g, ...rest.slice(at)];
}

export const toggleIn = (list: PanelId[], id: PanelId, on: boolean): PanelId[] =>
  on ? (list.includes(id) ? list : [...list, id]) : list.filter((p) => p !== id);

/** `id` becomes its group's chosen tab. */
export function activate(l: Pick<DockLayout, "groups" | "active">, id: PanelId): PanelId[] {
  const g = groupOf(l.groups, id) ?? [id];
  return [...l.active.filter((p) => !g.includes(p)), id];
}

/** A group as shown: its visible panels, the chosen one, whether it is folded. */
export interface ShownGroup {
  panels: PanelId[];
  active: PanelId;
  folded: boolean;
}

/** The groups to show: closed panels left out, editor panels only while a glyph is open, empty groups dropped. */
export function visibleGroups(l: DockLayout, editing: boolean): ShownGroup[] {
  const out: ShownGroup[] = [];
  for (const g of l.groups) {
    const panels = g.filter((id) => !l.hidden.includes(id) && (editing || !EDITOR_PANELS.has(id)));
    if (!panels.length) continue;
    const active = l.active.find((p) => panels.includes(p)) ?? panels[0];
    out.push({ panels, active, folded: g.some((p) => l.folded.includes(p)) });
  }
  return out;
}

/** The fold state of a whole group set at once. */
export function setGroupFolded(l: Pick<DockLayout, "groups" | "folded">, id: PanelId, folded: boolean): PanelId[] {
  const g = groupOf(l.groups, id) ?? [id];
  const rest = l.folded.filter((p) => !g.includes(p));
  return folded ? [...rest, ...g] : rest;
}
