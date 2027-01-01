// The CID menu: CID-keyed fonts, the format of large Chinese, Japanese and Korean fonts. Each font's CID state
// (its character collection and subfonts) is kept here and reloaded when the font changes.

import { ask, open } from "@tauri-apps/plugin-dialog";
import { insertFontMessage } from "./imports";
import { create } from "zustand";
import { engine, type CidInfo } from "./engine";
import { useApp } from "./store";

export const useCidInfo = create<{ byFont: Record<string, CidInfo>; load: (fontId: string) => Promise<void>; put: (fontId: string, info: CidInfo) => void }>(
  (set) => ({
    byFont: {},
    load: async (fontId) => {
      try {
        const info = await engine.cidInfo(fontId);
        set((s) => ({ byFont: { ...s.byFont, [fontId]: info } }));
      } catch {
        /* the font closed meanwhile */
      }
    },
    put: (fontId, info) => set((s) => ({ byFont: { ...s.byFont, [fontId]: info } })),
  }),
);

/** Character collections FontForge knows: Identity for a font with its own glyph order, the Adobe ones for CJK. */
export const ORDERINGS: { ordering: string; label: string; supplement: number }[] = [
  { ordering: "Identity", label: "Identity (the font's own order)", supplement: 0 },
  { ordering: "Japan1", label: "Japan1 (Japanese)", supplement: 7 },
  { ordering: "GB1", label: "GB1 (Simplified Chinese)", supplement: 5 },
  { ordering: "CNS1", label: "CNS1 (Traditional Chinese)", supplement: 7 },
  { ordering: "Korea1", label: "Korea1 (Korean)", supplement: 2 },
];

/** Which dialog is open: converting an ordinary font, or changing a CID font's info. */
export const useCidDialog = create<{ mode: "convert" | "info" | null; show: (mode: "convert" | "info" | null) => void }>((set) => ({
  mode: null,
  show: (mode) => set({ mode }),
}));

async function cidCommand(label: string, task: (fontId: string) => Promise<{ cid: CidInfo; history: Parameters<ReturnType<typeof useApp.getState>["setHistory"]>[1] }>) {
  const { activeId, run, setHistory } = useApp.getState();
  if (!activeId) return false;
  const res = await run(label, () => task(activeId));
  if (!res) return false;
  setHistory(activeId, res.history);
  useCidInfo.getState().put(activeId, res.cid);
  // The glyphs shown may be others now; the grid reloads on the engine's font.changed.
  useApp.setState({ selectedGlyph: null, selection: [], selectionAnchor: null });
  return true;
}

export const convertToCid = (registry: string, ordering: string, supplement: number) =>
  cidCommand("Converting to CID", (id) => engine.cidConvert(id, registry, ordering, supplement));
export const setCidInfo = (registry: string, ordering: string, supplement: number) =>
  cidCommand("Changing CID font info", (id) => engine.cidSetInfo(id, registry, ordering, supplement));
export const flattenCid = () => cidCommand("Flattening", (id) => engine.cidFlatten(id));
/** CID > Convert by CMap / Flatten by CMap, once the dialog has shown how the glyphs go. */
export const byCMap = (mode: "convert" | "flatten", path: string) =>
  cidCommand(mode === "convert" ? "Converting by CMap" : "Flattening by CMap", (id) => engine.cidByCMap(id, mode, path));
export const addSubfont = () => cidCommand("Adding a subfont", (id) => engine.cidAddSubfont(id));
export const selectSubfont = (index: number) => cidCommand("Showing a subfont", (id) => engine.cidSelectSubfont(id, index));

/** CID > Insert font: a font file's glyphs become a new subfont. */
export async function insertFont(): Promise<void> {
  const path = await open({
    multiple: false,
    directory: false,
    title: "Insert a font as a subfont",
    filters: [{ name: "Fonts", extensions: ["sfd", "otf", "ttf", "woff", "woff2", "ufo", "pfa", "pfb"] }, { name: "All files", extensions: ["*"] }],
  });
  if (!path || Array.isArray(path)) return;
  let message = "";
  const ok = await cidCommand("Inserting font", async (id) => {
    const r = await engine.cidInsertFont(id, path);
    message = insertFontMessage(r);
    return r;
  });
  if (ok) useApp.setState({ error: message });
}

export async function removeSubfont(): Promise<void> {
  const { activeId } = useApp.getState();
  const info = activeId ? useCidInfo.getState().byFont[activeId] : null;
  if (!info?.isCid) return;
  const sub = info.subfonts[info.current];
  if (sub?.glyphs) {
    const go = await ask(`Remove the subfont ${sub.name} with its ${sub.glyphs} glyph${sub.glyphs === 1 ? "" : "s"}? Edit → Undo brings it back.`, {
      title: "Remove subfont",
      kind: "warning",
      okLabel: "Remove",
      cancelLabel: "Cancel",
    });
    if (!go) return;
  }
  await cidCommand("Removing a subfont", (id) => engine.cidRemoveSubfont(id, info.current));
}
