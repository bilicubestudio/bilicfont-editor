// File → Revert to saved and Revert glyph. Both are one undo step, so Undo brings the changes back.

import { ask, message } from "@tauri-apps/plugin-dialog";
import { engine } from "./engine";
import { targetGlyphs } from "./glyphOps";
import { useApp } from "./store";

function activeDoc() {
  const { activeId, docs } = useApp.getState();
  return activeId ? docs[activeId] : null;
}

/** Whether the active font has a file to go back to. */
export const canRevert = () => !!activeDoc()?.summary.path;

export async function revertFont() {
  const doc = activeDoc();
  if (!doc?.summary.path) return;
  const name = doc.summary.familyName;
  if (doc.summary.dirty) {
    const ok = await ask(`Throw away the changes to "${name}" since it was last saved, and read it again from its file? Undo brings the changes back.`, {
      title: "Revert to saved",
      kind: "warning",
      okLabel: "Revert",
      cancelLabel: "Cancel",
    });
    if (!ok) return;
  }
  const { run, setHistory, bumpRevisions } = useApp.getState();
  const id = doc.summary.id;
  const res = await run("Reverting", () => engine.revertFont(id));
  if (!res) return;
  setHistory(id, res.history);
  // The grid reloads on the engine's font.changed; open editors read their glyph again.
  bumpRevisions(id, doc.tabs.length ? doc.tabs : doc.editing ? [doc.editing] : []);
}

export async function revertGlyphs(names = targetGlyphs()) {
  const doc = activeDoc();
  if (!doc?.summary.path || !names.length) return;
  const { run, setHistory, bumpRevisions } = useApp.getState();
  const id = doc.summary.id;
  const res = await run(names.length === 1 ? `Reverting ${names[0]}` : `Reverting ${names.length} glyphs`, () => engine.revertGlyphs(id, names));
  if (!res) return;
  setHistory(id, res.history);
  bumpRevisions(id, res.reverted);
  if (res.skipped.length) {
    await message(`Not in the saved file, so left as they are: ${res.skipped.join(", ")}.`, { title: "Revert glyph", kind: "info" });
  }
}
