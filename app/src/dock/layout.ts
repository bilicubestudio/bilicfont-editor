// The panel dock's layout as plain data: panels sit in groups (shown as tabs), groups stack top to bottom; some
// panels are closed, some groups folded, and the dock may show as an icon strip. Pure functions, so the rules are
// testable without React.

export type PanelId =
  | "font"
  | "metrics"
  | "kerning"
  | "masters"
  | "colors"
  | "glyph"
  | "transform"
  | "align"
  | "pathfinder"
  | "objects"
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
  "objects",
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
  kerning: "Kerning",
  masters: "Masters",
  colors: "Colors",
  glyph: "Glyph",
  transform: "Transform",
  align: "Align",
  pathfinder: "Pathfinder",
  objects: "Objects",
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
  /** Groups taken out of the dock, floating over the work area; the last one is on top. */
  floats: FloatGroup[];
}

/** A floating group: its panels in tab order and its top-left corner, in px from the top-left of the work area. */
export interface FloatGroup {
  panels: PanelId[];
  x: number;
  y: number;
}

export const DEFAULT_LAYOUT: DockLayout = {
  groups: [
    ["transform", "align", "pathfinder"],
    ["objects"],
    ["path", "offset", "corners"],
    ["components", "anchors"],
    ["background"],
    ["glyph", "colors"],
    ["font", "metrics", "kerning", "masters"],
  ],
  active: [],
  hidden: [],
  folded: [],
  icons: false,
  floats: [],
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
  // Floating groups first, so a panel listed in both stays where it floats.
  const floats: FloatGroup[] = Array.isArray(s.floats)
    ? s.floats.flatMap((f): FloatGroup[] => {
        const r = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
        const panels = take(r.panels);
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
        return panels.length ? [{ panels, x: num(r.x), y: num(r.y) }] : [];
      })
    : [];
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
    floats,
  };
}

const groupOf = (groups: PanelId[][], id: PanelId) => groups.find((g) => g.includes(id));
/** Every group, docked or floating. */
const everyGroup = (l: Pick<DockLayout, "groups" | "floats">) => [...l.groups, ...l.floats.map((f) => f.panels)];

/** Where a dragged panel or group lands: into the group holding `join` before tab `before`, or in the gap above
 *  the group holding `gap` (null: at the bottom). */
export type DropTarget = { join: PanelId; before: PanelId | null } | { gap: PanelId | null };

/** Where any drag can end: in the dock, or floating with its top-left corner at (x, y) in the work area. */
export type PlaceTarget = DropTarget | { float: { x: number; y: number } };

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

/**
 * A panel ("tab") or the whole group holding it ("group"), from the dock or a floating group, put at `to`: into a
 * docked group's tabs, into a gap of the dock, or floating at a place of its own. Groups left empty disappear.
 */
export function place(
  l: Pick<DockLayout, "groups" | "floats">,
  kind: "tab" | "group",
  id: PanelId,
  to: PlaceTarget,
): Pick<DockLayout, "groups" | "floats"> {
  const own = groupOf(everyGroup(l), id);
  if (!own) return l;
  const moving = kind === "tab" ? [id] : [...own];
  // A whole group into a gap of the dock, or a floating group to another place: keep it as one piece.
  const ownFloat = l.floats.find((f) => f.panels === own);
  if ("float" in to && kind === "group" && ownFloat) {
    return { groups: l.groups, floats: [...l.floats.filter((f) => f !== ownFloat), { ...ownFloat, ...to.float }] };
  }
  if ("gap" in to && kind === "group" && !ownFloat) return { groups: moveGroup(l.groups, id, to.gap), floats: l.floats };
  if ("join" in to && moving.includes(to.join)) return l;
  const joinsDock = "join" in to && l.groups.some((g) => g.includes(to.join));
  if (joinsDock && kind === "tab" && !ownFloat) return { groups: movePanel(l.groups, id, to as DropTarget), floats: l.floats };
  const out = (g: PanelId[]) => g.filter((p) => !moving.includes(p));
  let groups = l.groups.map(out);
  let floats = l.floats.map((f) => ({ ...f, panels: out(f.panels) }));
  if ("float" in to) {
    return { groups: groups.filter((g) => g.length), floats: [...floats.filter((f) => f.panels.length), { panels: moving, ...to.float }] };
  }
  if ("join" in to) {
    const into = (g: PanelId[]) => {
      if (!g.includes(to.join)) return g;
      const b = to.before && !moving.includes(to.before) ? g.indexOf(to.before) : -1;
      return b < 0 ? [...g, ...moving] : [...g.slice(0, b), ...moving, ...g.slice(b)];
    };
    groups = groups.map(into);
    floats = floats.map((f) => ({ ...f, panels: into(f.panels) }));
    return { groups: groups.filter((g) => g.length), floats: floats.filter((f) => f.panels.length) };
  }
  floats = floats.filter((f) => f.panels.length);
  const at = to.gap ? groups.findIndex((g) => g.includes(to.gap!)) : -1;
  groups = at < 0 ? [...groups, moving] : [...groups.slice(0, at), moving, ...groups.slice(at)];
  return { groups: groups.filter((g) => g.length), floats };
}

/** The floating group holding `id` brought to the top. */
export function raise(floats: FloatGroup[], id: PanelId): FloatGroup[] {
  const f = floats.find((x) => x.panels.includes(id));
  return !f || floats[floats.length - 1] === f ? floats : [...floats.filter((x) => x !== f), f];
}

/** `id` becomes its group's chosen tab. */
export function activate(l: Pick<DockLayout, "groups" | "floats" | "active">, id: PanelId): PanelId[] {
  const g = groupOf(everyGroup(l), id) ?? [id];
  return [...l.active.filter((p) => !g.includes(p)), id];
}

/** A group as shown: its visible panels, the chosen one, whether it is folded. */
export interface ShownGroup {
  panels: PanelId[];
  active: PanelId;
  folded: boolean;
}

function shownGroup(l: DockLayout, g: PanelId[], editing: boolean): ShownGroup | null {
  const panels = g.filter((id) => !l.hidden.includes(id) && (editing || !EDITOR_PANELS.has(id)));
  if (!panels.length) return null;
  const active = l.active.find((p) => panels.includes(p)) ?? panels[0];
  return { panels, active, folded: g.some((p) => l.folded.includes(p)) };
}

/** The docked groups to show: closed panels left out, editor panels only while a glyph is open, empty groups dropped. */
export function visibleGroups(l: DockLayout, editing: boolean): ShownGroup[] {
  return l.groups.flatMap((g) => shownGroup(l, g, editing) ?? []);
}

/** The floating groups to show, bottom to top, by the same rules. */
export function visibleFloats(l: DockLayout, editing: boolean): (ShownGroup & { x: number; y: number })[] {
  return l.floats.flatMap((f) => {
    const g = shownGroup(l, f.panels, editing);
    return g ? [{ ...g, x: f.x, y: f.y }] : [];
  });
}

/** The fold state of a whole group set at once. */
export function setGroupFolded(l: Pick<DockLayout, "groups" | "floats" | "folded">, id: PanelId, folded: boolean): PanelId[] {
  const g = groupOf(everyGroup(l), id) ?? [id];
  const rest = l.folded.filter((p) => !g.includes(p));
  return folded ? [...rest, ...g] : rest;
}

/** A saved arrangement of the panels. */
export interface Workspace {
  name: string;
  layout: DockLayout;
}

/** Workspaces that come with the app; they can be chosen but not changed or deleted. */
export const BUILTIN_WORKSPACES: Workspace[] = [
  { name: "Default", layout: DEFAULT_LAYOUT },
  {
    name: "Drawing",
    layout: {
      ...DEFAULT_LAYOUT,
      groups: [["transform", "align", "pathfinder"], ["objects"], ["path", "offset", "corners"], ["glyph"], ["components", "anchors", "background"], ["font", "metrics"]],
      hidden: ["components", "anchors", "background", "font", "metrics"],
    },
  },
  { name: "Compact", layout: { ...DEFAULT_LAYOUT, icons: true } },
];

/** Saved workspaces read back safely: named, unique by name, built-in names left to the app. */
export function normalizeWorkspaces(stored: unknown): Workspace[] {
  if (!Array.isArray(stored)) return [];
  const names = new Set(BUILTIN_WORKSPACES.map((w) => w.name.toLowerCase()));
  return stored.flatMap((w): Workspace[] => {
    const r = (w && typeof w === "object" ? w : {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim().slice(0, 40) : "";
    if (!name || names.has(name.toLowerCase())) return [];
    names.add(name.toLowerCase());
    return [{ name, layout: normalize(r.layout) }];
  });
}
