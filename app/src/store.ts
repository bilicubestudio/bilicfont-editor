import { create } from "zustand";
import { engine, EngineError, type FontSummary, type GlyphGrid } from "./engine";

export interface OpenDoc {
  summary: FontSummary;
  grid: GlyphGrid | null;
}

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

  setEngine: (status: AppState["engineStatus"], message?: string | null, version?: string | null) => void;
  addDoc: (summary: FontSummary) => Promise<void>;
  refreshDoc: (fontId: string, withGrid?: boolean) => Promise<void>;
  removeDoc: (fontId: string) => void;
  setActive: (fontId: string) => void;
  selectGlyph: (name: string | null) => void;
  run: <T>(label: string, task: () => Promise<T>) => Promise<T | undefined>;
  clearError: () => void;
}

export const useApp = create<AppState>((set, get) => ({
  engineStatus: "starting",
  engineMessage: null,
  fontforgeVersion: null,
  docs: {},
  order: [],
  activeId: null,
  selectedGlyph: null,
  busy: null,
  error: null,

  setEngine: (engineStatus, engineMessage = null, fontforgeVersion) =>
    set((s) => ({ engineStatus, engineMessage, fontforgeVersion: fontforgeVersion ?? s.fontforgeVersion })),

  addDoc: async (summary) => {
    set((s) => ({
      docs: { ...s.docs, [summary.id]: { summary, grid: null } },
      order: s.order.includes(summary.id) ? s.order : [...s.order, summary.id],
      activeId: summary.id,
      selectedGlyph: null,
    }));
    await get().refreshDoc(summary.id, true);
  },

  refreshDoc: async (fontId, withGrid = false) => {
    const [summary, grid] = await Promise.all([
      engine.fontInfo(fontId),
      withGrid ? engine.glyphs(fontId) : Promise.resolve(null),
    ]);
    set((s) => {
      const current = s.docs[fontId];
      if (!current) return s;
      return { docs: { ...s.docs, [fontId]: { summary, grid: grid ?? current.grid } } };
    });
  },

  removeDoc: (fontId) =>
    set((s) => {
      const { [fontId]: _removed, ...docs } = s.docs;
      const order = s.order.filter((id) => id !== fontId);
      const activeId = s.activeId === fontId ? (order[order.length - 1] ?? null) : s.activeId;
      return { docs, order, activeId, selectedGlyph: s.activeId === fontId ? null : s.selectedGlyph };
    }),

  setActive: (activeId) => set({ activeId, selectedGlyph: null }),
  selectGlyph: (selectedGlyph) => set({ selectedGlyph }),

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
}));
