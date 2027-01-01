// Glyph → Rename many, Name by Unicode and Detach Unicode: renaming many glyphs at once, one undo step each.

import { message } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";
import { engine } from "./engine";
import { followRenames, targetGlyphs } from "./glyphOps";
import type { MassRename } from "./renamePlan";
import { useApp } from "./store";

/** The Rename many dialog, opened with the glyphs it renames. */
export const useMassRename = create<{ open: boolean; names: string[]; show: (names: string[]) => void; close: () => void }>((set) => ({
  open: false,
  names: [],
  show: (names) => set({ open: true, names }),
  close: () => set({ open: false }),
}));

export const openMassRename = () => {
  const names = targetGlyphs();
  if (names.length) useMassRename.getState().show(names);
};

const list = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} glyphs`);

export async function massRename(names: string[], o: MassRename, detach: boolean): Promise<boolean> {
  const { activeId, run, setHistory } = useApp.getState();
  if (!activeId) return false;
  const res = await run(`Renaming ${list(names)}`, () => engine.massRename(activeId, names, { ...o, detach }));
  if (!res) return false;
  setHistory(activeId, res.history);
  followRenames(activeId, res.renamed);
  return true;
}

/** Standard (AGL) or uniXXXX names for the selected glyphs, or for every glyph when none is selected. */
export async function nameByUnicode(namelist: "agl" | "uni") {
  const { activeId, run, setHistory } = useApp.getState();
  if (!activeId) return;
  const names = targetGlyphs();
  const res = await run("Naming glyphs", () => engine.applyNamelist(activeId, namelist, names.length ? names : undefined));
  if (!res) return;
  setHistory(activeId, res.history);
  followRenames(activeId, res.renamed);
  const kind = namelist === "agl" ? "standard names" : "uniXXXX names";
  const shown = res.renamed.slice(0, 8).map((r) => `${r.from} → ${r.to}`).join(", ");
  await message(
    res.renamed.length
      ? `Renamed ${res.renamed.length === 1 ? "1 glyph" : `${res.renamed.length} glyphs`}: ${shown}${res.renamed.length > 8 ? ", …" : ""}. Undo takes it back.`
      : `The glyphs already have ${kind}.`,
    { title: "Name by Unicode", kind: "info" },
  );
}

/** The glyphs the Glyph menu acts on lose their Unicode values. */
export async function detachUnicode() {
  const { activeId, run, setHistory, bumpRevisions } = useApp.getState();
  const names = targetGlyphs();
  if (!activeId || !names.length) return;
  const res = await run("Detaching Unicode", () => engine.detachUnicode(activeId, names));
  if (!res) return;
  setHistory(activeId, res.history);
  bumpRevisions(activeId, res.detached);
  if (!res.detached.length) await message(`${list(names)} ${names.length === 1 ? "has" : "have"} no Unicode value.`, { title: "Detach Unicode", kind: "info" });
}
