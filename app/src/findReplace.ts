// Edit → Find / Replace shapes and Element → Replace with reference.

import { message } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";
import { engine, type Contour } from "./engine";
import { targetGlyphs } from "./glyphOps";
import { useApp } from "./store";

/** The dialog, opened with the shape picked in the editor (its whole contours) or with none. */
export const useFindReplace = create<{
  open: boolean;
  /** Contours picked in the glyph editor when the dialog opened, and the glyph they came from. */
  picked: { glyph: string; contours: Contour[] } | null;
  show: (picked: { glyph: string; contours: Contour[] } | null) => void;
  close: () => void;
}>((set) => ({
  open: false,
  picked: null,
  show: (picked) => set({ open: true, picked }),
  close: () => set({ open: false }),
}));

/** Element → Replace with reference: copies of the glyphs the menu acts on (or of every glyph) become components. */
export async function replaceWithReference() {
  const { activeId, run, setHistory, bumpRevisions } = useApp.getState();
  if (!activeId) return;
  const names = targetGlyphs();
  const res = await run("Replacing with references", () => engine.replaceWithReference(activeId, names.length ? names : undefined));
  if (!res) return;
  setHistory(activeId, res.history);
  bumpRevisions(activeId, res.glyphs);
  const from = names.length === 1 ? names[0] : names.length ? `the ${names.length} selected glyphs` : "any glyph";
  await message(
    res.glyphs.length
      ? `Outline copies of ${from} became components in ${res.glyphs.length === 1 ? res.glyphs[0] : `${res.glyphs.length} glyphs: ${res.glyphs.slice(0, 12).join(", ")}${res.glyphs.length > 12 ? ", …" : ""}`}.`
      : `No other glyph holds an outline copy of ${from}.`,
    { title: "Replace with reference", kind: "info" },
  );
}
