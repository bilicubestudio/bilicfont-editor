// Asks the glyph grid to scroll a glyph into view: after Go to glyph, Next / Previous glyph and Edit → Select by …

import { create } from "zustand";

export const useGridReveal = create<{ name: string | null; n: number; reveal: (name: string) => void }>((set) => ({
  name: null,
  n: 0,
  reveal: (name) => set((s) => ({ name, n: s.n + 1 })),
}));
