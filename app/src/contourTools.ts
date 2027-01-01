// Canonical start point and canonical contours for glyphs picked in the grid (M18.3); the editor does the same on
// the open glyph by itself.
import { engine } from "./engine";
import { useApp } from "./store";

export async function canonical(glyphs: string[], start: boolean, order: boolean) {
  const { activeId, docs, run, setHistory } = useApp.getState();
  const doc = activeId ? docs[activeId] : null;
  if (!doc || !glyphs.length) return;
  const r = await run(order ? "Canonical contours" : "Canonical start point", () => engine.canonicalContours(doc.summary.id, glyphs, start, order));
  if (r) setHistory(doc.summary.id, r.history);
}
