// Managing glyphs as a whole: new glyph, rename, Unicode value, duplicate, delete. Used by the Glyph menu, the
// glyph grid's keys, the Glyph panel and the New/Rename dialog.

import { ask, message } from "@tauri-apps/plugin-dialog";
import { compositeReport } from "./composites";
import { engine, EngineError } from "./engine";
import { contoursToSvg, isOwnSvg, placePasted } from "./editor/clipboard";
import { useApp, type OpenDoc } from "./store";

import { formatUnicode } from "./glyphNames";
import { renameAll, renameTab, replaceTab } from "./glyphTabs";
import { stepTo } from "./gridSelection";
import { useGridReveal } from "./gridReveal";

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

/** The glyphs the Glyph menu acts on together: the one being edited, else every glyph selected in the grid. */
export function targetGlyphs(): string[] {
  const doc = activeDoc();
  if (!doc) return [];
  if (doc.editing) return [doc.editing];
  const { selection, selectedGlyph } = useApp.getState();
  return selection.length ? selection : selectedGlyph ? [selectedGlyph] : [];
}

/**
 * View → Next / Prev glyph: in the editor opens the glyph after (or before) the open one in the grid's order,
 * wrapping round; in the grid moves the selection the same way.
 */
export function stepGlyph(by: 1 | -1, definedOnly = false) {
  const doc = activeDoc();
  const glyphs = doc?.grid?.glyphs ?? [];
  if (!doc || !glyphs.length) return;
  // View → Next / Previous defined glyph skips the empty ones: something to draw is an outline or components.
  const defined = new Set(glyphs.filter((g) => !definedOnly || g.svgPath || g.hasComponents).map((g) => g.name));
  const next = stepTo(glyphs.map((g) => g.name), doc.editing ?? useApp.getState().selectedGlyph, by, (n) => defined.has(n));
  if (next) showGlyph(doc, next);
}

/** Show a glyph where the user is: in the editor's active tab, or selected (and scrolled to) in the grid. */
export function showGlyph(doc: OpenDoc, next: string) {
  useGridReveal.getState().reveal(next);
  if (doc.editing) {
    // Quick switching shows the glyph in the active tab instead of opening a tab for each one.
    useApp.setState((s) => ({
      selectedGlyph: next, selection: [next], selectionAnchor: next,
      docs: { ...s.docs, [doc.summary.id]: { ...doc, editing: next, tabs: replaceTab(doc.tabs, doc.editing, next) } },
    }));
  }
  else useApp.setState({ selectedGlyph: next, selection: [next], selectionAnchor: next });
}

/** Point the selection and the open editor at a glyph's new name, or away from a glyph that is gone. */
function follow(fontId: string, from: string, to: string | null) {
  const swap = (n: string | null) => (n === from ? to : n);
  useApp.setState((s) => {
    const doc = s.docs[fontId];
    if (!doc) return s;
    return {
      selectedGlyph: swap(s.selectedGlyph),
      selectionAnchor: swap(s.selectionAnchor),
      selection: s.selection.flatMap((n) => (n === from ? (to ? [to] : []) : [n])),
      docs: { ...s.docs, [fontId]: { ...doc, editing: swap(doc.editing), tabs: renameTab(doc.tabs, from, to) } },
    };
  });
}

/** The selection and the open editor follow many renames at once (Rename many, Name by Unicode). */
export function followRenames(fontId: string, pairs: { from: string; to: string }[]) {
  if (!pairs.length) return;
  const map = new Map(pairs.map((p) => [p.from, p.to]));
  const swap = (n: string | null) => (n ? (map.get(n) ?? n) : n);
  useApp.setState((s) => {
    const doc = s.docs[fontId];
    if (!doc) return s;
    return {
      selectedGlyph: swap(s.selectedGlyph),
      selectionAnchor: swap(s.selectionAnchor),
      selection: renameAll(s.selection, map),
      docs: { ...s.docs, [fontId]: { ...doc, editing: swap(doc.editing), tabs: renameAll(doc.tabs, map) } },
    };
  });
}

const several = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} glyphs`);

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

/**
 * Build accented glyphs (Á, ấ, ç ...) from their letter and accent as components, placed by anchors: the given glyphs,
 * or every empty accented glyph. One undo step; a short report says what was built and what is still missing.
 */
export async function buildAccented(names?: string[]): Promise<void> {
  const doc = activeDoc();
  if (!doc) return;
  const res = await useApp.getState().run("Building accented glyphs", () => engine.buildComposites(doc.summary.id, names));
  if (!res) return;
  useApp.getState().setHistory(doc.summary.id, res.history);
  if (res.built.length) useApp.getState().setGridSelection({ selection: res.built, primary: res.built[0], anchor: res.built[0] });
  await message(compositeReport(res), { title: "Build accented glyphs", kind: res.built.length ? "info" : "warning" });
}

/** Duplicate the glyphs in one undo step; the copies become the selection. */
export async function duplicateGlyphs(names = targetGlyphs()): Promise<void> {
  const doc = activeDoc();
  if (!doc || !names.length) return;
  const res = await apply("Duplicating", () => engine.duplicateGlyphs(doc.summary.id, names));
  if (res) useApp.getState().setGridSelection({ selection: res.names, primary: res.names[res.names.length - 1], anchor: res.names[0] });
}

/** Delete glyphs. If others use them as components, offer to decompose those first. Undo brings it all back. */
export async function deleteGlyphs(names = targetGlyphs()): Promise<void> {
  const doc = activeDoc();
  if (!doc || !names.length) return;
  const id = doc.summary.id;
  const { run, setHistory } = useApp.getState();
  await run("Deleting", async () => {
    let res;
    try {
      res = await engine.deleteGlyphs(id, names);
    } catch (err) {
      if (!(err instanceof EngineError) || err.code !== "glyph_in_use") throw err;
      const usedBy = (err.data as { usedBy?: Record<string, string[]> } | null)?.usedBy ?? {};
      const lines = Object.entries(usedBy).map(([g, users]) => `${g} is used in ${users.join(", ")}.`).join("\n");
      const go = await ask(`${lines}\nTurn those components into outlines, then delete ${several(names)}?`, {
        title: "Glyph in use",
        kind: "warning",
        okLabel: "Decompose and delete",
        cancelLabel: "Cancel",
      });
      if (!go) return;
      res = await engine.deleteGlyphs(id, names, true);
    }
    setHistory(id, res.history);
    for (const n of names) follow(id, n, null);
  });
}

/** Mark colours offered in the Glyph panel; any #rrggbb works through the engine. */
export const MARK_COLORS = [
  { name: "Red", value: "#e05a4f" },
  { name: "Orange", value: "#ec9a3a" },
  { name: "Yellow", value: "#e3c843" },
  { name: "Green", value: "#5fb25a" },
  { name: "Teal", value: "#3fb0a9" },
  { name: "Blue", value: "#4f86d9" },
  { name: "Purple", value: "#9a6bd1" },
  { name: "Grey", value: "#9a9a9a" },
] as const;

export async function setMarkColor(color: string | null, names = targetGlyphs()): Promise<void> {
  const doc = activeDoc();
  if (!doc || !names.length) return;
  await apply(color ? "Coloring" : "Clearing color", () => engine.setGlyphColor(doc.summary.id, names, color));
}

/** Copy a glyph's outline, components turned into contours, as SVG: it pastes into other glyphs and vector apps. */
export async function copyGlyphOutline(name = targetGlyphs()[0]): Promise<string | null> {
  const doc = activeDoc();
  if (!doc || !name) return null;
  const g = await engine.glyph(doc.summary.id, name);
  const contours = [...g.contours, ...g.componentContours];
  return contours.length ? contoursToSvg(contours) : null;
}

/** Copy the selected glyph's outline to the clipboard (the async API, so it works from the menu too). */
export async function copyGlyphsToClipboard(name = targetGlyphs()[0]): Promise<void> {
  const { run } = useApp.getState();
  await run("Copying", async () => {
    const svg = await copyGlyphOutline(name);
    if (!svg) throw new Error(`${name} has no outline to copy.`);
    await navigator.clipboard.writeText(svg);
  });
}

/** Paste the clipboard's SVG into every selected glyph (from the menu). */
export async function pasteClipboardIntoGlyphs(): Promise<void> {
  let text: string;
  try {
    text = await navigator.clipboard.readText();
  } catch (err) {
    useApp.setState({ error: `Could not read the clipboard: ${err instanceof Error ? err.message : String(err)}. Press Ctrl+V instead.` });
    return;
  }
  await pasteIntoGlyphs(text);
}

/** Paste SVG into every selected glyph, replacing its outline and components; one undo step. */
export async function pasteIntoGlyphs(text: string, names = targetGlyphs()): Promise<void> {
  const doc = activeDoc();
  if (!doc || !names.length) return;
  const at = text.indexOf("<svg");
  if (at < 0) {
    useApp.setState({ error: "Nothing to paste: copy a glyph or shapes here, or copy SVG code in Illustrator or another vector app." });
    return;
  }
  await apply(`Pasting into ${several(names)}`, async () => {
    const quadratic = (await engine.layers(doc.summary.id)).find((l) => l.name === "Fore")?.quadratic ?? false;
    const { contours } = await engine.svgToContours(text.slice(at), quadratic);
    if (!contours.length) throw new Error("The SVG has no shapes to paste.");
    return engine.pasteOutline(doc.summary.id, names, placePasted(contours, isOwnSvg(text)));
  });
}

export const openNewGlyph = () => activeDoc() && useApp.getState().setGlyphDialog({ mode: "new" });
export const openAddGlyphs = () => activeDoc() && useApp.getState().setGlyphDialog({ mode: "add" });
export function openRenameGlyph(name = targetGlyph()) {
  if (activeDoc() && name) useApp.getState().setGlyphDialog({ mode: "rename", name });
}
