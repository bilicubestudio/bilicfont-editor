// How colour glyphs are shown (M16.3): in colour or as plain outlines, and with which palette; and each open font's
// palettes and layers, loaded once and shared by the grid, the Colors panel and the glyph editor.
import { create } from "zustand";
import { engine, type ColorInfo } from "./engine";

const KEY = "bilic.colorView";

function stored(): { on: boolean; palette: number } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { on: v.on !== false, palette: Number.isInteger(v.palette) && v.palette >= 0 ? v.palette : 0 };
  } catch {
    return { on: true, palette: 0 };
  }
}

export const useColorView = create<{ on: boolean; palette: number; setOn: (on: boolean) => void; setPalette: (p: number) => void }>((set, get) => {
  const keep = () => localStorage.setItem(KEY, JSON.stringify({ on: get().on, palette: get().palette }));
  return {
    ...(typeof localStorage === "undefined" ? { on: true, palette: 0 } : stored()),
    setOn: (on) => (set({ on }), keep()),
    setPalette: (palette) => (set({ palette }), keep()),
  };
});

export const useColorInfo = create<{ byFont: Record<string, ColorInfo>; load: (fontId: string) => Promise<void>; put: (fontId: string, info: ColorInfo) => void }>((set) => ({
  byFont: {},
  load: async (fontId) => {
    try {
      const info = await engine.colorInfo(fontId);
      set((s) => ({ byFont: { ...s.byFont, [fontId]: info } }));
    } catch {
      /* the font closed meanwhile */
    }
  },
  put: (fontId, info) => set((s) => ({ byFont: { ...s.byFont, [fontId]: info } })),
}));
