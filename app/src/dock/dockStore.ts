// Live state of the panel dock: the saved layout and workspaces, plus what only lasts while the app runs (the open
// flyout, where each panel's content goes, item counts, the save-workspace dialog).
import { create } from "zustand";
import {
  activate,
  BUILTIN_WORKSPACES,
  DEFAULT_LAYOUT,
  moveGroup,
  movePanel,
  normalize,
  normalizeWorkspaces,
  place,
  raise,
  setGroupFolded,
  toggleIn,
  type DockLayout,
  type DropTarget,
  type PanelId,
  type PlaceTarget,
  type Workspace,
} from "./layout";

const KEY = "bilic.dock";
const WORKSPACES_KEY = "bilic.workspaces";
const CURRENT_KEY = "bilic.workspace";

function read<T>(key: string, fix: (v: unknown) => T): T {
  try {
    return fix(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return fix(null);
  }
}

const copy = (l: DockLayout): DockLayout => normalize(JSON.parse(JSON.stringify(l)));

interface DockStore extends DockLayout {
  /** In icon mode, the panel whose group is open beside the strip. */
  flyout: PanelId | null;
  /** The element each shown panel's content renders into (the glyph editor portals its panels there). */
  slots: Partial<Record<PanelId, HTMLElement>>;
  /** Item counts shown beside a tab's name, e.g. how many components. */
  counts: Partial<Record<PanelId, number>>;
  /** Workspaces the user saved, after the built-in ones. */
  workspaces: Workspace[];
  /** The workspace last chosen or saved; the layout may have changed since. */
  workspace: string;
  /** The Save workspace dialog is open. */
  savingWorkspace: boolean;
  movePanel: (id: PanelId, to: DropTarget) => void;
  moveGroup: (id: PanelId, gap: PanelId | null) => void;
  /** A panel or its whole group put in the dock or floating. */
  place: (kind: "tab" | "group", id: PanelId, to: PlaceTarget) => void;
  /** The floating group holding `id` brought to the top. */
  raise: (id: PanelId) => void;
  /** Show this tab in its group. */
  choose: (id: PanelId) => void;
  setHidden: (id: PanelId, hidden: boolean) => void;
  setFolded: (id: PanelId, folded: boolean) => void;
  /** Make a panel visible: shown, its tab chosen, its group unfolded, and in icon mode opened beside the strip. */
  reveal: (id: PanelId, openFlyout?: boolean) => void;
  setIcons: (icons: boolean) => void;
  setFlyout: (id: PanelId | null) => void;
  setSlot: (id: PanelId, el: HTMLElement | null) => void;
  setCount: (id: PanelId, n: number) => void;
  /** Back to the Default workspace. */
  reset: () => void;
  useWorkspace: (name: string) => void;
  /** Save the current layout under a name, replacing a saved workspace of that name. */
  saveWorkspace: (name: string) => void;
  deleteWorkspace: (name: string) => void;
  setSavingWorkspace: (open: boolean) => void;
}

export const useDock = create<DockStore>((set, get) => {
  const save = (patch: Partial<DockLayout>) => {
    set(patch);
    const { groups, active, hidden, folded, icons, floats } = get();
    localStorage.setItem(KEY, JSON.stringify({ groups, active, hidden, folded, icons, floats }));
  };
  const saveWorkspaces = (workspaces: Workspace[], workspace: string) => {
    set({ workspaces, workspace });
    localStorage.setItem(WORKSPACES_KEY, JSON.stringify(workspaces));
    localStorage.setItem(CURRENT_KEY, workspace);
  };
  return {
    ...read(KEY, normalize),
    flyout: null,
    slots: {},
    counts: {},
    workspaces: read(WORKSPACES_KEY, normalizeWorkspaces),
    workspace: localStorage.getItem(CURRENT_KEY) ?? "Default",
    savingWorkspace: false,
    movePanel: (id, to) => {
      const groups = movePanel(get().groups, id, to);
      save({ groups, active: activate({ groups, floats: get().floats, active: get().active }, id) });
    },
    moveGroup: (id, gap) => save({ groups: moveGroup(get().groups, id, gap) }),
    place: (kind, id, to) => {
      const next = place(get(), kind, id, to);
      save({ ...next, active: activate({ ...next, active: get().active }, id) });
    },
    raise: (id) => {
      const floats = raise(get().floats, id);
      if (floats !== get().floats) save({ floats });
    },
    choose: (id) => {
      save({ active: activate(get(), id) });
      if (get().flyout) set({ flyout: id });
    },
    setHidden: (id, hidden) => {
      save({ hidden: toggleIn(get().hidden, id, hidden) });
      if (hidden && get().flyout === id) set({ flyout: null });
    },
    setFolded: (id, folded) => save({ folded: setGroupFolded(get(), id, folded) }),
    reveal: (id, openFlyout = false) => {
      save({ hidden: toggleIn(get().hidden, id, false), active: activate(get(), id), folded: setGroupFolded(get(), id, false) });
      if (openFlyout && get().icons && !get().floats.some((f) => f.panels.includes(id))) set({ flyout: id });
    },
    setIcons: (icons) => {
      save({ icons });
      set({ flyout: null });
    },
    setFlyout: (flyout) => {
      if (flyout) save({ active: activate(get(), flyout) });
      set({ flyout });
    },
    setSlot: (id, el) => {
      const cur = get().slots[id];
      if (cur === (el ?? undefined)) return;
      const slots = { ...get().slots };
      if (el) slots[id] = el;
      else delete slots[id];
      set({ slots });
    },
    setCount: (id, n) => {
      if (get().counts[id] !== n) set({ counts: { ...get().counts, [id]: n } });
    },
    reset: () => get().useWorkspace("Default"),
    useWorkspace: (name) => {
      const w = [...BUILTIN_WORKSPACES, ...get().workspaces].find((x) => x.name === name);
      save(copy(w?.layout ?? DEFAULT_LAYOUT));
      set({ flyout: null });
      saveWorkspaces(get().workspaces, w?.name ?? "Default");
    },
    saveWorkspace: (raw) => {
      const name = raw.trim().slice(0, 40);
      if (!name || BUILTIN_WORKSPACES.some((w) => w.name.toLowerCase() === name.toLowerCase())) return;
      const { groups, active, hidden, folded, icons, floats } = get();
      const layout = copy({ groups, active, hidden, folded, icons, floats });
      const rest = get().workspaces.filter((w) => w.name.toLowerCase() !== name.toLowerCase());
      saveWorkspaces([...rest, { name, layout }], name);
    },
    deleteWorkspace: (name) => {
      const rest = get().workspaces.filter((w) => w.name !== name);
      saveWorkspaces(rest, get().workspace === name ? "Default" : get().workspace);
    },
    setSavingWorkspace: (savingWorkspace) => set({ savingWorkspace }),
  };
});
