// Edit → Select in the glyph grid: all, invert, none, and glyphs by mark colour, name pattern or what they hold
// (the engine's glyph.select). View → Former glyph goes back to the glyph shown before.

import { message } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";
import { engine, type SelectKind } from "./engine";
import { showGlyph } from "./glyphOps";
import { useGridReveal } from "./gridReveal";
import { invertIn, NO_SELECTION, pickNames, trackFormer, type FormerTrack } from "./gridSelection";
import { useApp } from "./store";

const activeDoc = () => {
  const { activeId, docs } = useApp.getState();
  return activeId ? docs[activeId] : null;
};
const order = () => activeDoc()?.grid?.glyphs.map((g) => g.name) ?? [];
const current = () => {
  const s = useApp.getState();
  return { selection: s.selection, primary: s.selectedGlyph, anchor: s.selectionAnchor };
};

export const selectAllGlyphs = () => useApp.getState().setGridSelection(pickNames(order(), order()));
export const deselectGlyphs = () => useApp.getState().setGridSelection(NO_SELECTION);
export const invertGlyphs = () => useApp.getState().setGridSelection(invertIn(order(), current()));

/** What the menu item says, for the message when nothing matches. */
export const SELECT_KINDS: { kind: Exclude<SelectKind, "color" | "name">; label: string; none: string }[] = [
  { kind: "defined", label: "Glyphs with something to draw", none: "Every glyph is empty." },
  { kind: "empty", label: "Empty glyphs", none: "No glyph is empty." },
  { kind: "changed", label: "Changed glyphs", none: "No glyph changed since the font was opened or saved." },
  { kind: "outlines", label: "Only outlines", none: "No glyph has outlines and no components." },
  { kind: "components", label: "Only components", none: "No glyph is made only of components." },
  { kind: "both", label: "Outlines and components", none: "No glyph has both outlines and components." },
  { kind: "unhinted", label: "Outlines without hints", none: "Every glyph with outlines has hints." },
];

/**
 * Select the glyphs that match in the grid (the whole font, or only among the selected ones with `within`),
 * scrolled to the first. With none, says so and leaves the selection as it was.
 */
export async function selectBy(kind: SelectKind, value?: string, within?: boolean): Promise<number> {
  const doc = activeDoc();
  const { run, setGridSelection, selection } = useApp.getState();
  if (!doc) return 0;
  const res = await run("Selecting", () => engine.selectGlyphs(doc.summary.id, kind, value, within ? selection : undefined));
  if (!res) return 0;
  if (!res.glyphs.length) {
    const said = SELECT_KINDS.find((k) => k.kind === kind)?.none;
    await message(said ?? (kind === "color" ? "No glyph has that mark color." : "No glyph name matches."), { title: "Select", kind: "info" });
    return 0;
  }
  const picked = pickNames(order(), res.glyphs);
  setGridSelection(picked);
  if (picked.primary) useGridReveal.getState().reveal(picked.primary);
  return res.glyphs.length;
}

/** The Select by name dialog. */
export const useSelectByName = create<{ open: boolean; show: (open: boolean) => void }>((set) => ({
  open: false,
  show: (open) => set({ open }),
}));

// -- View → Former glyph ---------------------------------------------------------------------------------------
// The glyph being looked at is the one open in the editor, or in the grid the only one selected.

const formers = new Map<string, FormerTrack>();
useApp.subscribe((s) => {
  for (const [id, doc] of Object.entries(s.docs)) {
    const here = doc.editing ?? (id === s.activeId && s.selection.length === 1 ? s.selectedGlyph : null);
    formers.set(id, trackFormer(formers.get(id) ?? { current: null, former: null }, here));
  }
});

export function formerGlyph(): string | null {
  const doc = activeDoc();
  const name = doc ? formers.get(doc.summary.id)?.former : null;
  return name && doc?.grid?.glyphs.some((g) => g.name === name) ? name : null;
}

export function goToFormerGlyph() {
  const doc = activeDoc();
  const name = formerGlyph();
  if (doc && name) showGlyph(doc, name);
}
