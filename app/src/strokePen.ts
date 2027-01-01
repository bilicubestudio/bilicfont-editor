// The editor's stroke pen goes to the engine, which draws stroked paths with it in the glyph grid and glyph tabs, so a
// glyph's card looks as the editor shows it before Expand stroke. Cards that depend on the pen are redrawn.
import { engine } from "./engine";
import type { StrokeStyle } from "./editor/stroke";
import { useApp } from "./store";

export async function syncStrokePen(s: StrokeStyle): Promise<void> {
  const { width, cap, join, nib, angle, ratio } = s;
  try {
    const r = await engine.setStrokePen({ width, cap, join, nib, angle, ratio });
    const { docs, updateCells } = useApp.getState();
    for (const [fontId, names] of Object.entries(r.changed)) if (docs[fontId]) await updateCells(fontId, names);
  } catch {
    // An older engine, or one still starting: the cards keep their pictures.
  }
}
