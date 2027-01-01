// Canonical start point and canonical contours for glyphs picked in the grid (M18.3); the editor does the same on
// the open glyph by itself.
import { engine, type PathOp } from "./engine";
import { PATH_MENU_OPS } from "./editorBus";
import { useApp } from "./store";

export async function canonical(glyphs: string[], start: boolean, order: boolean) {
  const { activeId, docs, run, setHistory } = useApp.getState();
  const doc = activeId ? docs[activeId] : null;
  if (!doc || !glyphs.length) return;
  const r = await run(order ? "Canonical contours" : "Canonical start point", () => engine.canonicalContours(doc.summary.id, glyphs, start, order));
  if (r) setHistory(doc.summary.id, r.history);
}

/** A path clean-up on whole glyphs from the grid (M18.5): the picked ones, or every glyph when `glyphs` is undefined. */
export async function glyphsCleanup(glyphs: string[] | undefined, op: PathOp) {
  const { activeId, docs, run, setHistory } = useApp.getState();
  const doc = activeId ? docs[activeId] : null;
  if (!doc) return;
  const name = PATH_MENU_OPS.find((o) => o.op === op)?.name ?? op;
  const r = await run(name, () => engine.glyphsPathOp(doc.summary.id, glyphs, op));
  if (!r) return;
  setHistory(doc.summary.id, r.history);
  if (!r.changed.length) useApp.setState({ error: `${name}: nothing to change.` });
}
