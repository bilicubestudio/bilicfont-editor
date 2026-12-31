// The Hints menu: PostScript stem hints and TrueType instructions for the selected glyphs (or the open one, or every
// glyph when none is selected), and the Hinting values dialog for the font's blue zones and stem widths.

import { create } from "zustand";
import { engine, type HintReport } from "./engine";
import { useEditorBus } from "./editorBus";
import { useApp } from "./store";

/** The glyphs a Hints command acts on: the open glyph, else the grid selection, else every glyph (undefined). */
export function hintTargets(): string[] | undefined {
  const { activeId, docs, selection } = useApp.getState();
  const doc = activeId ? docs[activeId] : null;
  if (doc?.editing) return [doc.editing];
  return selection.length ? selection : undefined;
}

/** "the open glyph", "3 selected glyphs" or "all glyphs": what a Hints command will act on, for menus and notes. */
export function hintScope(): string {
  const { activeId, docs, selection } = useApp.getState();
  const doc = activeId ? docs[activeId] : null;
  if (doc?.editing) return doc.editing;
  if (selection.length === 1) return selection[0];
  return selection.length ? `${selection.length} glyphs` : "all glyphs";
}

async function hintCommand(label: string, task: (fontId: string, names?: string[]) => Promise<HintReport>): Promise<void> {
  const { activeId, run, setHistory } = useApp.getState();
  if (!activeId) return;
  const res = await run(label, () => task(activeId, hintTargets()));
  if (!res) return;
  setHistory(activeId, res.history);
  // The open glyph editor reloads the glyphs whose hints changed, so the bands show the new hints.
  if (res.changed.length) useApp.getState().bumpRevisions(activeId, res.changed);
  // Hints made in the editor are shown there, so the result can be seen.
  if (task === engine.autoHint && useApp.getState().docs[activeId]?.editing && !useEditorBus.getState().hints) {
    useEditorBus.getState().toggleHints();
  }
}

export const autoHint = () => hintCommand("AutoHint", engine.autoHint);
export const autoInstruct = () => hintCommand("AutoInstr", engine.autoInstruct);
export const clearHints = () => hintCommand("Clearing hints", engine.clearHints);
export const clearInstructions = () => hintCommand("Clearing instructions", engine.clearInstructions);

export const useHintsDialog = create<{ open: boolean; show: (open: boolean) => void }>((set) => ({
  open: false,
  show: (open) => set({ open }),
}));
