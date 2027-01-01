// View → Go to glyph: find a glyph by name, character or code point, and open or select it.

import { create } from "zustand";
import { useGridReveal } from "./gridReveal";
import { useApp } from "./store";

export { findGlyph, suggestGlyphs } from "./gotoMatch";

export const useGotoDialog = create<{ open: boolean; show: (open: boolean) => void }>((set) => ({
  open: false,
  show: (open) => set({ open }),
}));

export const openGoto = () => {
  const { activeId, docs } = useApp.getState();
  if (activeId && docs[activeId]?.grid?.glyphs.length) useGotoDialog.getState().show(true);
};

/** In the editor the glyph opens there; in the font window it is selected in the grid. */
export function goToGlyph(name: string) {
  const { activeId, docs, openGlyph, selectGlyph, setView } = useApp.getState();
  const doc = activeId ? docs[activeId] : null;
  if (!doc) return;
  if (doc.editing) openGlyph(name);
  else {
    if (doc.view !== "glyphs") setView("glyphs");
    selectGlyph(name);
    useGridReveal.getState().reveal(name);
  }
}
