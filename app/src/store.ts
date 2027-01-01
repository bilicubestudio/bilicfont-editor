import { create } from "zustand";
import { prune, type GridSelection } from "./gridSelection";
import { keepUnchanged, mergeGrid, outlinesToFetch } from "./gridMerge";
import { closeTab, openTab } from "./glyphTabs";
import { engine, EngineError, type FontSummary, type GlyphGrid, type History } from "./engine";

export interface OpenDoc {
  summary: FontSummary;
  grid: GlyphGrid | null;
  /** Glyph open in the editor, or null for the font window views. */
  editing: string | null;
  /** Glyphs open as tabs above the editor, in order; they stay while the font window is shown. */
  tabs: string[];
  view: FontView;
  history: History;
  /** Counts font.changed events from any caller (the app or an AI app), so views can reload. */
  changes: number;
}

export type FontView = "glyphs" | "metrics" | "preview" | "features" | "validation" | "design";

const NO_HISTORY: History = { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null };

const CLEAR = { selectedGlyph: null, selection: [] as string[], selectionAnchor: null };

export type GlyphDialog = { mode: "new" } | { mode: "rename"; name: string } | { mode: "add" };

interface AppState {
  engineStatus: "starting" | "ready" | "down";
  engineMessage: string | null;
  fontforgeVersion: string | null;
  docs: Record<string, OpenDoc>;
  order: string[];
  activeId: string | null;
  selectedGlyph: string | null;
  busy: string | null;
  error: string | null;
  /** Bumped when a glyph changes outside the editor (undo, redo, other callers), so the editor reloads it. */
  revisions: Record<string, number>;

  setEngine: (status: AppState["engineStatus"], message?: string | null, version?: string | null) => void;
  addDoc: (summary: FontSummary) => Promise<void>;
  /**
   * Read the font summary again, and with withGrid its glyph grid. `changed` names the glyphs a change added, removed,
   * renamed or redrew: then only their outlines are fetched and the rest are kept. Without it the whole grid is.
   */
  refreshDoc: (fontId: string, withGrid?: boolean, changed?: string[]) => Promise<void>;
  removeDoc: (fontId: string) => void;
  setActive: (fontId: string) => void;
  selectGlyph: (name: string | null) => void;
  /** Glyphs selected in the grid, in grid order; selectedGlyph is the one clicked last. */
  selection: string[];
  /** Where a Shift+click range in the grid starts. */
  selectionAnchor: string | null;
  setGridSelection: (selection: GridSelection) => void;
  /** The New glyph / Rename glyph dialog, when open. */
  glyphDialog: GlyphDialog | null;
  setGlyphDialog: (dialog: GlyphDialog | null) => void;
  run: <T>(label: string, task: () => Promise<T>) => Promise<T | undefined>;
  clearError: () => void;
  openGlyph: (name: string) => void;
  setView: (view: FontView) => void;
  exportOpen: boolean;
  setExportOpen: (open: boolean) => void;
  /** Close the active glyph tab (Ctrl+W); the next tab opens, or the font window when none is left. */
  closeGlyph: () => void;
  /** Close one glyph tab. */
  closeTab: (name: string) => void;
  /** Back to the font window, glyph tabs kept (Esc, the back arrow). */
  showGrid: () => void;
  setHistory: (fontId: string, history: History) => void;
  noteChange: (fontId: string) => void;
  updateCells: (fontId: string, names: string[]) => Promise<void>;
  bumpRevisions: (fontId: string, names: string[]) => void;
  /** Last thing an AI app did over MCP, for the status bar. */
  aiActivity: { client: string; text: string; at: number } | null;
  aiRunning: boolean;
  aiOpen: boolean;
  setAiActivity: (client: string, text: string) => void;
  setAiRunning: (running: boolean) => void;
  setAiOpen: (open: boolean) => void;
  /** The AI designer panel, in place of the inspector. */
  aiPanel: boolean;
  setAiPanel: (open: boolean) => void;
}

export const revisionKey = (fontId: string, glyph: string) => `${fontId}/${glyph}`;

/**
 * The glyph grid after a change. With the changed glyphs named, the glyph list comes without outlines (a few
 * milliseconds even for thousands of glyphs) and only the named and new glyphs' outlines are fetched.
 */
async function fetchGrid(fontId: string, old: GlyphGrid | null, changed?: string[]): Promise<GlyphGrid> {
  if (!old || !changed?.length) return engine.glyphs(fontId);
  const list = await engine.glyphs(fontId, undefined, false);
  const need = outlinesToFetch(old, list, changed);
  if (need === null) return engine.glyphs(fontId);
  const fetched = need.length ? (await engine.glyphs(fontId, need)).glyphs : [];
  return mergeGrid(old, list, fetched);
}

export const useApp = create<AppState>((set, get) => ({
  engineStatus: "starting",
  engineMessage: null,
  fontforgeVersion: null,
  docs: {},
  order: [],
  activeId: null,
  selectedGlyph: null,
  selection: [],
  selectionAnchor: null,
  setGridSelection: ({ selection, primary, anchor }) => set({ selection, selectedGlyph: primary, selectionAnchor: anchor }),
  glyphDialog: null,
  setGlyphDialog: (glyphDialog) => set({ glyphDialog }),
  busy: null,
  error: null,
  revisions: {},
  exportOpen: false,
  setExportOpen: (exportOpen) => set({ exportOpen }),
  aiActivity: null,
  aiRunning: false,
  aiOpen: false,
  setAiActivity: (client, text) => set({ aiActivity: { client, text, at: Date.now() } }),
  setAiRunning: (aiRunning) => set({ aiRunning }),
  setAiOpen: (aiOpen) => set({ aiOpen }),
  aiPanel: localStorage.getItem("bilic.aiPanel") === "1",
  setAiPanel: (aiPanel) => {
    localStorage.setItem("bilic.aiPanel", aiPanel ? "1" : "0");
    set({ aiPanel });
  },

  setEngine: (engineStatus, engineMessage = null, fontforgeVersion) =>
    set((s) => ({ engineStatus, engineMessage, fontforgeVersion: fontforgeVersion ?? s.fontforgeVersion })),

  addDoc: async (summary) => {
    if (get().docs[summary.id]) {
      set({ activeId: summary.id });
      return;
    }
    set((s) => ({
      docs: { ...s.docs, [summary.id]: { summary, grid: null, editing: null, tabs: [], view: "glyphs", history: NO_HISTORY, changes: 0 } },
      order: s.order.includes(summary.id) ? s.order : [...s.order, summary.id],
      activeId: summary.id,
      ...CLEAR,
    }));
    await get().refreshDoc(summary.id, true);
  },

  refreshDoc: async (fontId, withGrid = false, changed) => {
    const [summary, fetched] = await Promise.all([
      engine.fontInfo(fontId),
      withGrid ? fetchGrid(fontId, get().docs[fontId]?.grid ?? null, changed) : Promise.resolve(null),
    ]);
    set((s) => {
      const current = s.docs[fontId];
      if (!current) return s;
      // Cells that did not change stay the same objects, so the grid draws only the new and changed ones.
      const grid = fetched ? keepUnchanged(current.grid, fetched) : null;
      const names = grid ? new Set(grid.glyphs.map((g) => g.name)) : null;
      // A glyph renamed or deleted (also by undo or an AI app) is no longer open or selected.
      const has = (n: string | null) => !names || !n || names.has(n);
      const editing = has(current.editing) ? current.editing : null;
      const tabs = current.tabs.filter((n) => has(n));
      const picked =
        s.activeId === fontId && grid
          ? prune({ selection: s.selection, primary: s.selectedGlyph, anchor: s.selectionAnchor }, (n) => has(n))
          : { selection: s.selection, primary: s.selectedGlyph, anchor: s.selectionAnchor };
      return { selection: picked.selection, selectedGlyph: picked.primary, selectionAnchor: picked.anchor, docs: { ...s.docs, [fontId]: { ...current, summary, grid: grid ?? current.grid, editing, tabs } } };
    });
  },

  removeDoc: (fontId) =>
    set((s) => {
      const { [fontId]: _removed, ...docs } = s.docs;
      const order = s.order.filter((id) => id !== fontId);
      const activeId = s.activeId === fontId ? (order[order.length - 1] ?? null) : s.activeId;
      return { docs, order, activeId, ...(s.activeId === fontId ? CLEAR : {}) };
    }),

  setActive: (activeId) => set({ activeId, ...CLEAR }),
  selectGlyph: (name) => set({ selectedGlyph: name, selection: name ? [name] : [], selectionAnchor: name }),

  run: async (label, task) => {
    set({ busy: label, error: null });
    try {
      return await task();
    } catch (err) {
      const message = err instanceof EngineError || err instanceof Error ? err.message : String(err);
      set({ error: message });
      return undefined;
    } finally {
      set({ busy: null });
    }
  },

  clearError: () => set({ error: null }),

  openGlyph: (name) =>
    set((s) => {
      const doc = s.activeId ? s.docs[s.activeId] : null;
      if (!doc) return s;
      return { selectedGlyph: name, selection: [name], selectionAnchor: name, docs: { ...s.docs, [doc.summary.id]: { ...doc, editing: name, tabs: openTab(doc.tabs, doc.editing, name) } } };
    }),

  setView: (view) =>
    set((s) => {
      const doc = s.activeId ? s.docs[s.activeId] : null;
      if (!doc) return s;
      return { docs: { ...s.docs, [doc.summary.id]: { ...doc, view, editing: null } } };
    }),

  closeGlyph: () => {
    const doc = get().activeId ? get().docs[get().activeId!] : null;
    if (doc?.editing) get().closeTab(doc.editing);
  },

  closeTab: (name) =>
    set((s) => {
      const doc = s.activeId ? s.docs[s.activeId] : null;
      if (!doc) return s;
      const shown = doc.editing;
      const next = closeTab(doc.tabs, doc.editing, name);
      // From the font window, closing a tab keeps the font window.
      const editing = shown ? next.active : null;
      return { docs: { ...s.docs, [doc.summary.id]: { ...doc, tabs: next.tabs, editing } } };
    }),

  showGrid: () =>
    set((s) => {
      const doc = s.activeId ? s.docs[s.activeId] : null;
      if (!doc) return s;
      return { docs: { ...s.docs, [doc.summary.id]: { ...doc, view: "glyphs", editing: null } } };
    }),

  setHistory: (fontId, history) =>
    set((s) => {
      const doc = s.docs[fontId];
      if (!doc) return s;
      const h = doc.history;
      const same = h.canUndo === history.canUndo && h.canRedo === history.canRedo &&
        h.undoLabel === history.undoLabel && h.redoLabel === history.redoLabel;
      // Views reload when the history object changes; skip identical updates from the event and the reply.
      return same ? s : { docs: { ...s.docs, [fontId]: { ...doc, history } } };
    }),

  noteChange: (fontId) =>
    set((s) => (s.docs[fontId] ? { docs: { ...s.docs, [fontId]: { ...s.docs[fontId], changes: s.docs[fontId].changes + 1 } } } : s)),

  updateCells: async (fontId, names) => {
    const doc = get().docs[fontId];
    if (!doc?.grid || names.length === 0) return;
    const fresh = await engine.glyphs(fontId, names);
    const known = new Set(doc.grid.glyphs.map((g) => g.name));
    if (fresh.glyphs.length !== names.length || names.some((n) => !known.has(n))) {
      // Glyphs were added or removed: read the glyph list again to keep the font's order.
      await get().refreshDoc(fontId, true, names);
      return;
    }
    const byName = new Map(fresh.glyphs.map((g) => [g.name, g]));
    set((s) => {
      const current = s.docs[fontId];
      if (!current?.grid) return s;
      const glyphs = current.grid.glyphs.map((g) => byName.get(g.name) ?? g);
      return { docs: { ...s.docs, [fontId]: { ...current, grid: { ...current.grid, glyphs } } } };
    });
  },

  bumpRevisions: (fontId, names) =>
    set((s) => {
      const revisions = { ...s.revisions };
      for (const n of names) revisions[revisionKey(fontId, n)] = (revisions[revisionKey(fontId, n)] ?? 0) + 1;
      return { revisions };
    }),
}));
