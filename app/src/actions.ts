// File-level actions shared by the toolbar, keyboard shortcuts and menus.

import type { ExportOptions } from "./exportOptions";
import { selectionAfterAdding } from "./gridSelection";
import { ask, message, open, save } from "@tauri-apps/plugin-dialog";
import { useFamily } from "./family";
import { dropCopy } from "./autosaveRunner";
import { engine, type ColorFormat, type FontSummary } from "./engine";
import { useApp } from "./store";
import { useRecent } from "./recentFonts";
import { savedAs, saveKind } from "./saveTarget";
import { renamedGlyphsText } from "./renamedGlyphs";
import { saveAllMessage } from "./output";

const FONT_FILTERS = [
  { name: "Fonts", extensions: ["bfp", "sfd", "otf", "ttf", "woff", "woff2", "ufo", "pfa", "pfb", "designspace"] },
  { name: "BilicFont projects", extensions: ["bfp"] },
  { name: "Families of masters", extensions: ["designspace"] },
  { name: "All files", extensions: ["*"] },
];

function active() {
  const { activeId, docs } = useApp.getState();
  return activeId ? docs[activeId] : null;
}

function baseName(doc: NonNullable<ReturnType<typeof active>>) {
  return doc.summary.fontName || doc.summary.familyName.replace(/\s+/g, "") || "Untitled";
}

export async function newFont() {
  const { run, addDoc } = useApp.getState();
  await run("Creating font", async () => addDoc(await engine.newFont("Untitled")));
}

export async function openFont() {
  const path = await open({ multiple: false, directory: false, filters: FONT_FILTERS });
  if (!path || Array.isArray(path)) return;
  await openFontAt(path);
}

/** Open the font or family at this path (a font already open comes to the front) and note it as recent. */
export async function openFontAt(path: string) {
  const { run, addDoc, docs, setActive } = useApp.getState();
  if (path.toLowerCase().endsWith(".designspace")) return openFamily(path);
  const already = Object.values(docs).find((d) => d.summary.sourcePath === path || d.summary.savePath === path);
  if (already) {
    setActive(already.summary.id);
    return;
  }
  const opened = await run("Opening font", async () => {
    const summary = await engine.open(path);
    await addDoc(summary);
    return summary;
  });
  if (opened) {
    useRecent.getState().note(path, opened.familyName);
    await noteRenamedGlyphs(opened);
  }
}

/** Tell the user when the engine had to rename glyphs whose names were taken. */
async function noteRenamedGlyphs(summary: FontSummary) {
  const text = renamedGlyphsText(summary.renamedGlyphs);
  if (text) await message(text, { title: "Duplicate glyph names", kind: "info" });
}

/** Open a .designspace family: every master becomes an open font, the default master in front. */
export async function openFamily(path: string) {
  const { run, addDoc, setActive } = useApp.getState();
  await run("Opening family", async () => {
    const fam = await engine.familyOpen(path);
    for (const f of fam.fonts) if (!useApp.getState().docs[f.id]) await addDoc(f);
    useFamily.getState().put(fam);
    if (fam.defaultFontId) setActive(fam.defaultFontId);
    useRecent.getState().note(path, fam.fonts[0]?.familyName ? `${fam.fonts[0].familyName} (family)` : undefined);
  });
}

/** Open fonts passed on the command line, once, after the engine is ready. */
let startupHandled = false;
export async function openStartupFiles() {
  if (startupHandled) return;
  startupHandled = true;
  const paths = await engine.startupPaths().catch(() => [] as string[]);
  const { run, addDoc } = useApp.getState();
  for (const path of paths) {
    if (path.toLowerCase().endsWith(".designspace")) {
      await openFamily(path);
      continue;
    }
    const opened = await run("Opening font", async () => {
      const summary = await engine.open(path);
      await addDoc(summary);
      return summary;
    });
    if (opened) await noteRenamedGlyphs(opened);
  }
}

export async function saveFontAs() {
  const doc = active();
  if (!doc) return;
  const kind = saveKind(doc.summary.savePath);
  const filters = [
    { name: "BilicFont project", extensions: ["bfp"] },
    { name: "FontForge source", extensions: ["sfd"] },
  ];
  const path = await save({
    defaultPath: `${baseName(doc)}.${kind}`,
    filters: kind === "sfd" ? [filters[1], filters[0]] : filters,
  });
  if (!path) return;
  const target = savedAs(path, kind);
  const { run, refreshDoc } = useApp.getState();
  await run("Saving", async () => {
    await engine.save(doc.summary.id, target);
    useRecent.getState().note(target, doc.summary.familyName);
    await refreshDoc(doc.summary.id);
    await dropCopy(doc.summary.id);
  });
}

export async function saveFont() {
  const doc = active();
  if (!doc) return;
  if (!doc.summary.savePath) return saveFontAs();
  const { run, refreshDoc } = useApp.getState();
  await run("Saving", async () => {
    await engine.save(doc.summary.id);
    await refreshDoc(doc.summary.id);
    await dropCopy(doc.summary.id);
  });
}

/** File > Save all: every open font with unsaved changes; one never saved asks where, as Save does. */
export async function saveAll() {
  const { order, docs, setActive } = useApp.getState();
  const before = useApp.getState().activeId;
  const dirty = order.filter((id) => docs[id]?.summary.dirty);
  let saved = 0;
  for (const id of dirty) {
    setActive(id);
    await saveFont();
    if (!useApp.getState().docs[id]?.summary.dirty) saved++;
  }
  if (before && useApp.getState().docs[before]) setActive(before);
  useApp.setState({ error: saveAllMessage(dirty.length, saved) });
}

/** Opens the export dialog; the dialog calls exportAs. */
export function exportFont() {
  if (active()) useApp.getState().setExportOpen(true);
}

export const EXPORT_FORMATS = [
  { ext: "otf", label: "OpenType CFF (.otf)", hint: "Desktop apps, print" },
  { ext: "ttf", label: "TrueType (.ttf)", hint: "Desktop apps, Windows" },
  { ext: "woff2", label: "WOFF2 (.woff2)", hint: "Websites" },
  { ext: "woff", label: "WOFF (.woff)", hint: "Older browsers" },
  { ext: "ufo", label: "UFO (.ufo)", hint: "Other font editors" },
] as const;

export async function exportAs(ext: string, opts: { autohint: boolean; round: boolean; colorFormat?: ColorFormat; svgGlyphs?: boolean } & Partial<ExportOptions>) {
  const doc = active();
  if (!doc) return null;
  const format = EXPORT_FORMATS.find((f) => f.ext === ext);
  const path = await save({
    defaultPath: `${baseName(doc)}.${ext}`,
    filters: [{ name: format?.label ?? ext, extensions: [ext] }],
  });
  if (!path) return null;
  const { run } = useApp.getState();
  return run("Exporting", () => engine.exportFont(doc.summary.id, path, opts));
}

export async function closeFont(fontId: string) {
  const { docs, run, removeDoc } = useApp.getState();
  const doc = docs[fontId];
  if (!doc) return;
  if (doc.summary.dirty) {
    const discard = await ask(`"${doc.summary.familyName}" has unsaved changes. Close it and discard them?`, {
      title: "Unsaved changes",
      kind: "warning",
      okLabel: "Discard and close",
      cancelLabel: "Keep open",
    });
    if (!discard) return;
  }
  await run("Closing", async () => {
    await engine.close(fontId, true);
    removeDoc(fontId);
    await dropCopy(fontId);
  });
}

export async function renameFamily(fontId: string, familyName: string) {
  const name = familyName.trim();
  if (!name) return;
  const { run, refreshDoc } = useApp.getState();
  await run("Updating", async () => {
    await engine.setInfo(fontId, { familyName: name, fullName: `${name} Regular` });
    await refreshDoc(fontId);
  });
}

/** Undo or redo the last change in the active font, wherever it was made. */
export async function stepHistory(forward: boolean) {
  const doc = active();
  if (!doc) return;
  const { history, summary } = doc;
  if (forward ? !history.canRedo : !history.canUndo) return;
  const { run, setHistory, bumpRevisions } = useApp.getState();
  const step = await run(forward ? "Redo" : "Undo", () => (forward ? engine.redo(summary.id) : engine.undo(summary.id)));
  if (!step) return;
  setHistory(summary.id, step.history);
  // A step that names no glyphs swapped the whole font (Revert to saved, CID): open editors read theirs again.
  bumpRevisions(summary.id, step.glyphs.length ? step.glyphs : doc.tabs.length ? doc.tabs : doc.editing ? [doc.editing] : []);
}

/**
 * Add empty glyphs for code points the font lacks (existing ones are skipped) and select the new ones in the grid
 * (none when the font had no glyphs before).
 * Returns the names added.
 */
export async function addGlyphs(unicodes: number[]): Promise<string[]> {
  const doc = active();
  if (!doc) return [];
  const { run, setHistory, setGridSelection } = useApp.getState();
  const res = await run("Adding glyphs", () => engine.addGlyphs(doc.summary.id, unicodes));
  if (!res) return [];
  setHistory(doc.summary.id, res.history);
  const names = res.added;
  const picked = selectionAfterAdding(doc.grid?.glyphs.length ?? 0, names);
  if (picked) setGridSelection(picked);
  return names;
}

/** Apply metrics keys (all glyphs, or these and the glyphs that follow them). */
export async function updateMetrics(glyphs?: string[]): Promise<void> {
  const doc = active();
  if (!doc) return;
  const { run, setHistory } = useApp.getState();
  const res = await run("Updating metrics", () => engine.updateMetrics(doc.summary.id, glyphs));
  if (res) setHistory(doc.summary.id, res.history);
}

/** Basic Latin (U+0020 to U+007E): the usual first glyph set for a new font. */
export const addBasicLatin = () => addGlyphs(Array.from({ length: 0x7f - 0x20 }, (_, i) => 0x20 + i));
