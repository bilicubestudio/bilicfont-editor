// The Hints menu: PostScript stem hints and TrueType instructions for the selected glyphs (or the open one, or every
// glyph when none is selected), and the Hinting values dialog for the font's blue zones and stem widths.

import { create } from "zustand";
import { engine, type GlyphHints, type HintReport } from "./engine";
import { diagonalFromPoints, stemFromPoints, withStem } from "./editor/hintMath";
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
  if (res.skipped?.length) {
    const who = res.skipped.length === 1 ? res.skipped[0] : `${res.skipped.length} glyphs`;
    useApp.setState({ error: `AutoHint left ${who} alone: marked Don't autohint (Hints menu).` });
  }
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

export const clearHintsOf = (dir: "h" | "v" | "d") =>
  hintCommand(`Clearing ${{ h: "horizontal", v: "vertical", d: "diagonal" }[dir]} hints`, (id, names) => engine.clearHints(id, names, [dir]));

/** The open glyph's hints, as the glyph editor last read them (the Hints menu shows Don't autohint from it). */
export const useOpenHints = create<{ fontId: string | null; glyph: string | null; hints: GlyphHints | null }>(() => ({
  fontId: null, glyph: null, hints: null,
}));

/** Sets the open glyph's hints by hand, as one undo step, and has its editor read them again. */
export async function setGlyphHints(fontId: string, glyph: string, hints: Partial<Pick<GlyphHints, "h" | "v" | "d" | "manual">>, label = "Setting hints") {
  const { run, setHistory, bumpRevisions } = useApp.getState();
  const res = await run(label, () => engine.setHints(fontId, glyph, hints));
  if (!res) return null;
  setHistory(fontId, res.history);
  useOpenHints.setState({ fontId, glyph, hints: res.hints });
  bumpRevisions(fontId, [glyph]);
  // Hints just made are shown, so the new band can be seen.
  if (!useEditorBus.getState().hints) useEditorBus.getState().toggleHints();
  return res;
}

/** Hints → Add horizontal / vertical / diagonal hint, from the points picked in the glyph editor. */
export async function addHintFromPoints(fontId: string, glyph: string, current: GlyphHints, dir: "h" | "v" | "d", pts: { x: number; y: number }[]) {
  if (dir === "d") {
    const d = diagonalFromPoints(pts);
    if (typeof d === "string") return useApp.setState({ error: d });
    return setGlyphHints(fontId, glyph, { d: [...current.d, d] }, "Adding a diagonal hint");
  }
  const stem = stemFromPoints(dir, pts);
  if (typeof stem === "string") return useApp.setState({ error: stem });
  const next = withStem(current[dir], stem);
  if (next === current[dir]) return useApp.setState({ error: "That hint is there already." });
  return setGlyphHints(fontId, glyph, { [dir]: next }, dir === "h" ? "Adding a horizontal hint" : "Adding a vertical hint");
}

/** Hints → Don't autohint: on for the open glyph or the selected ones when any of them is not marked yet. */
export async function toggleDontAutohint() {
  const { activeId, run, setHistory, bumpRevisions } = useApp.getState();
  const names = hintTargets();
  if (!activeId || !names?.length) return;
  const open = useOpenHints.getState();
  const manual = !(names.length === 1 && open.glyph === names[0] && open.hints?.manual);
  const res = await run(manual ? "Don't autohint" : "Allow autohint", () => engine.setManualHints(activeId, names, manual));
  if (!res) return;
  setHistory(activeId, res.history);
  if (res.changed.length) bumpRevisions(activeId, res.changed);
}

/** Hints → Review hints: the open glyph's hints in a list to edit. */
export const useHintReview = create<{ open: boolean; show: (open: boolean) => void }>((set) => ({
  open: false,
  show: (open) => set({ open }),
}));

/** Hints → Remove instruction tables: fpgm, prep, cvt and every glyph's instructions, as one undo step. */
export async function removeInstructionTables(): Promise<void> {
  const { activeId, run, setHistory, bumpRevisions } = useApp.getState();
  if (!activeId) return;
  const res = await run("Removing instruction tables", () => engine.removeInstrTables(activeId));
  if (!res) return;
  setHistory(activeId, res.history);
  if (res.changed.length) bumpRevisions(activeId, res.changed);
}
