// Managing glyphs as a whole: new glyph, rename, Unicode value, duplicate, delete. Used by the Glyph menu, the
// glyph grid's keys, the Glyph panel and the New/Rename dialog.

import { ask } from "@tauri-apps/plugin-dialog";
import { engine, EngineError } from "./engine";
import { useApp, type OpenDoc } from "./store";

import { formatUnicode } from "./glyphNames";

export { formatUnicode, nameProblem, parseUnicode } from "./glyphNames";

function activeDoc(): OpenDoc | null {
  const { activeId, docs } = useApp.getState();
  return activeId ? docs[activeId] : null;
}

/** The glyph the Glyph menu acts on: the one being edited, else the one selected in the grid. */
export function targetGlyph(): string | null {
  const doc = activeDoc();
  if (!doc) return null;
  return doc.editing ?? useApp.getState().selectedGlyph;
}

/** Point the selection and the open editor at a glyph's new name, or away from a glyph that is gone. */
function follow(fontId: string, from: string, to: string | null) {
  useApp.setState((s) => {
    const doc = s.docs[fontId];
    if (!doc) return s;
    const editing = doc.editing === from ? to : doc.editing;
    return {
      selectedGlyph: s.selectedGlyph === from ? to : s.selectedGlyph,
      docs: { ...s.docs, [fontId]: { ...doc, editing } },
    };
  });
}

async function apply<T extends { history: unknown }>(label: string, task: () => Promise<T>): Promise<T | undefined> {
  const { run, setHistory } = useApp.getState();
  const doc = activeDoc();
  if (!doc) return undefined;
  const res = await run(label, task);
  if (res) setHistory(doc.summary.id, res.history as OpenDoc["history"]);
  return res;
}

export async function createGlyph(name: string, unicode: number | null): Promise<string | null> {
  const doc = activeDoc();
  if (!doc) return null;
  const res = await engine.createGlyph(doc.summary.id, name, unicode);
  useApp.getState().setHistory(doc.summary.id, res.history);
  useApp.getState().selectGlyph(res.name);
  return res.name;
}

export async function renameGlyph(name: string, newName: string): Promise<void> {
  const doc = activeDoc();
  if (!doc || name === newName) return;
  const res = await engine.renameGlyph(doc.summary.id, name, newName);
  useApp.getState().setHistory(doc.summary.id, res.history);
  follow(doc.summary.id, name, res.name);
}

/** Set a glyph's Unicode value; when another glyph has it, ask before moving it over. */
export async function setGlyphUnicode(name: string, unicode: number | null): Promise<boolean> {
  const doc = activeDoc();
  if (!doc) return false;
  try {
    const res = await engine.setUnicode(doc.summary.id, name, unicode);
    useApp.getState().setHistory(doc.summary.id, res.history);
    return true;
  } catch (err) {
    if (!(err instanceof EngineError) || err.code !== "unicode_in_use" || unicode == null) throw err;
    const owner = (err.data as { glyph?: string } | null)?.glyph ?? "another glyph";
    const move = await ask(`U+${formatUnicode(unicode)} belongs to ${owner}. Move it to ${name}? ${owner} is left without a Unicode value.`, {
      title: "Unicode value in use",
      kind: "warning",
      okLabel: "Move it",
      cancelLabel: "Cancel",
    });
    if (!move) return false;
    const res = await engine.setUnicode(doc.summary.id, name, unicode, true);
    useApp.getState().setHistory(doc.summary.id, res.history);
    return true;
  }
}

export async function duplicateGlyph(name = targetGlyph()): Promise<void> {
  const doc = activeDoc();
  if (!doc || !name) return;
  const res = await apply("Duplicating", () => engine.duplicateGlyph(doc.summary.id, name));
  if (res) useApp.getState().selectGlyph(res.name);
}

/** Delete a glyph. If others use it as a component, offer to decompose those first. Undo brings it all back. */
export async function deleteGlyph(name = targetGlyph()): Promise<void> {
  const doc = activeDoc();
  if (!doc || !name) return;
  const id = doc.summary.id;
  const { run, setHistory } = useApp.getState();
  await run("Deleting", async () => {
    let res;
    try {
      res = await engine.deleteGlyphs(id, [name]);
    } catch (err) {
      if (!(err instanceof EngineError) || err.code !== "glyph_in_use") throw err;
      const users = ((err.data as { usedBy?: Record<string, string[]> } | null)?.usedBy?.[name] ?? []).join(", ");
      const go = await ask(`${name} is used as a component in ${users}. Turn those components into outlines, then delete ${name}?`, {
        title: "Glyph in use",
        kind: "warning",
        okLabel: "Decompose and delete",
        cancelLabel: "Cancel",
      });
      if (!go) return;
      res = await engine.deleteGlyphs(id, [name], true);
    }
    setHistory(id, res.history);
    follow(id, name, null);
  });
}

export const openNewGlyph = () => activeDoc() && useApp.getState().setGlyphDialog({ mode: "new" });
export function openRenameGlyph(name = targetGlyph()) {
  if (activeDoc() && name) useApp.getState().setGlyphDialog({ mode: "rename", name });
}
