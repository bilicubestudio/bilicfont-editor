// Live state of the panel dock: the saved layout, plus what only lasts while the app runs (the open flyout,
// where each panel's content goes, item counts).
import { create } from "zustand";
import { DEFAULT_LAYOUT, moveTo, normalize, toggleIn, type DockLayout, type PanelId } from "./layout";

const KEY = "bilic.dock";

function load(): DockLayout {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return normalize(null);
  }
}

interface DockStore extends DockLayout {
  /** In icon mode, the panel open beside the strip. */
  flyout: PanelId | null;
  /** The element each shown panel's content renders into (the glyph editor portals its panels there). */
  slots: Partial<Record<PanelId, HTMLElement>>;
  /** Item counts shown beside a title, e.g. how many components. */
  counts: Partial<Record<PanelId, number>>;
  move: (id: PanelId, before: PanelId | null) => void;
  setHidden: (id: PanelId, hidden: boolean) => void;
  setFolded: (id: PanelId, folded: boolean) => void;
  /** Make a panel visible: shown, unfolded, and in icon mode opened beside the strip. */
  reveal: (id: PanelId, openFlyout?: boolean) => void;
  setIcons: (icons: boolean) => void;
  setFlyout: (id: PanelId | null) => void;
  setSlot: (id: PanelId, el: HTMLElement | null) => void;
  setCount: (id: PanelId, n: number) => void;
  reset: () => void;
}

export const useDock = create<DockStore>((set, get) => {
  const save = (patch: Partial<DockLayout>) => {
    set(patch);
    const { order, hidden, folded, icons } = get();
    localStorage.setItem(KEY, JSON.stringify({ order, hidden, folded, icons }));
  };
  return {
    ...load(),
    flyout: null,
    slots: {},
    counts: {},
    move: (id, before) => save({ order: moveTo(get().order, id, before) }),
    setHidden: (id, hidden) => {
      save({ hidden: toggleIn(get().hidden, id, hidden) });
      if (hidden && get().flyout === id) set({ flyout: null });
    },
    setFolded: (id, folded) => save({ folded: toggleIn(get().folded, id, folded) }),
    reveal: (id, openFlyout = false) => {
      save({ hidden: toggleIn(get().hidden, id, false), folded: toggleIn(get().folded, id, false) });
      if (openFlyout && get().icons) set({ flyout: id });
    },
    setIcons: (icons) => {
      save({ icons });
      set({ flyout: null });
    },
    setFlyout: (flyout) => set({ flyout }),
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
    reset: () => {
      save({ ...DEFAULT_LAYOUT });
      set({ flyout: null });
    },
  };
});
