// Copy and paste metrics (M18.2): the width and sidebearings of one glyph, pasted onto others. Also Thirds in width
// and Remove kerning pairs for the Metrics menu.
import { ask, message } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";
import { engine } from "./engine";
import { targetGlyphs } from "./glyphOps";
import { useApp } from "./store";
import { removedText, type CopiedMetrics } from "./metricsBulk";

export const useCopiedMetrics = create<{ copied: CopiedMetrics | null }>(() => ({ copied: null }));

const active = () => {
  const { activeId, docs } = useApp.getState();
  return activeId ? docs[activeId] : null;
};

export async function copyMetrics(name = targetGlyphs()[0]) {
  const doc = active();
  if (!doc || !name) return;
  const g = await engine.glyph(doc.summary.id, name);
  useCopiedMetrics.setState({ copied: { name, width: g.width, left: g.leftSideBearing, right: g.rightSideBearing } });
}

export async function pasteMetrics(what: "width" | "left" | "right" | "both", glyphs = targetGlyphs()) {
  const doc = active();
  const c = useCopiedMetrics.getState().copied;
  if (!doc || !c || !glyphs.length) return;
  const id = doc.summary.id;
  const { run, setHistory } = useApp.getState();
  const r =
    what === "width"
      ? await run("Pasting width", () => engine.setGlyphWidths(id, glyphs, Math.round(c.width), "left", "set"))
      : await run("Pasting sidebearings", () =>
          engine.setBearings(id, glyphs, {
            ...(what !== "right" && c.left != null ? { left: Math.round(c.left) } : {}),
            ...(what !== "left" && c.right != null ? { right: Math.round(c.right) } : {}),
            mode: "set",
          }),
        );
  if (r) setHistory(id, r.history);
}

export async function thirdsInWidth(glyphs = targetGlyphs()) {
  const doc = active();
  if (!doc || !glyphs.length) return;
  const { run, setHistory } = useApp.getState();
  const r = await run("Thirds in width", () => engine.centerInWidth(doc.summary.id, glyphs, "thirds"));
  if (r) setHistory(doc.summary.id, r.history);
}

/** Remove kerning pairs: of the glyphs given, or every pair in the font. Asks first; Undo brings them back. */
export async function removeKerningPairs(glyphs?: string[]) {
  const doc = active();
  if (!doc) return;
  const what = glyphs?.length ? (glyphs.length === 1 ? `every kerning pair of ${glyphs[0]}` : `every kerning pair of ${glyphs.length} glyphs`) : "every kerning pair in the font";
  if (!(await ask(`Remove ${what}? Undo brings them back.`, { title: "Remove kerning pairs", kind: "warning", okLabel: "Remove" }))) return;
  const { run, setHistory } = useApp.getState();
  const r = await run("Removing kerning pairs", () => engine.removeAllKerning(doc.summary.id, glyphs?.length ? glyphs : undefined));
  if (!r) return;
  setHistory(doc.summary.id, r.history);
  await message(removedText(r.removed, r.classesKept), { title: "Remove kerning pairs", kind: "info" });
}
