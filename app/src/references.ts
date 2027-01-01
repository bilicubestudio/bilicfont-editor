// References between glyphs (M18.1): Copy reference, then Paste as component or Same glyph as; Build duplicate.
import { message } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";
import { engine } from "./engine";
import { targetGlyphs } from "./glyphOps";
import { useApp } from "./store";
import { duplicateReport } from "./referenceText";

export { duplicateReport, some } from "./referenceText";

/** The glyphs Copy reference took, kept in the app (the system clipboard keeps its outline or text). */
export const useCopiedRefs = create<{ fontId: string | null; names: string[] }>(() => ({ fontId: null, names: [] }));

const active = () => {
  const { activeId, docs } = useApp.getState();
  return activeId ? docs[activeId] : null;
};

/** The copied glyphs when they come from the active font. */
export function copiedHere(): string[] {
  const doc = active();
  const c = useCopiedRefs.getState();
  return doc && c.fontId === doc.summary.id ? c.names.filter((n) => doc.grid?.glyphs.some((g) => g.name === n) ?? true) : [];
}

export function copyReference(names = targetGlyphs()) {
  const doc = active();
  if (doc && names.length) useCopiedRefs.setState({ fontId: doc.summary.id, names });
}

/** Paste the copied glyphs as components: in the editor one is added; in the grid they replace the selected glyphs. */
export async function pasteAsComponent(targets = targetGlyphs()) {
  const doc = active();
  const sources = copiedHere();
  if (!doc || !sources.length || !targets.length) return;
  const { run, setHistory } = useApp.getState();
  const r = await run("Pasting components", () => engine.pasteReference(doc.summary.id, sources, targets, !doc.editing));
  if (r) setHistory(doc.summary.id, r.history);
}

export async function sameGlyphAs(targets = targetGlyphs()) {
  const doc = active();
  const [source] = copiedHere();
  if (!doc || !source || !targets.length) return;
  const { run, setHistory } = useApp.getState();
  const r = await run(`Making them the same as ${source}`, () => engine.sameAs(doc.summary.id, source, targets));
  if (r) {
    setHistory(doc.summary.id, r.history);
    useApp.getState().setGridSelection({ selection: [source], primary: source, anchor: source });
  }
}

/** Build duplicate: the selected glyphs, or every missing duplicate when none is selected. */
export async function buildDuplicates(names?: string[]) {
  const doc = active();
  if (!doc) return;
  const { run, setHistory, setGridSelection } = useApp.getState();
  const r = await run("Building duplicates", () => engine.buildDuplicates(doc.summary.id, names?.length ? names : undefined));
  if (!r) return;
  setHistory(doc.summary.id, r.history);
  if (r.built.length) setGridSelection({ selection: r.built.map((b) => b.glyph), primary: r.built[0].glyph, anchor: r.built[0].glyph });
  await message(duplicateReport(r), { title: "Build duplicate", kind: r.built.length ? "info" : "warning" });
}

/** Show dependents: the dialog's glyph (null when closed). */
export const useDependents = create<{ name: string | null; show: (name: string | null) => void }>((set) => ({
  name: null,
  show: (name) => set({ name }),
}));
