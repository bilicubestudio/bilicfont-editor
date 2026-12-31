// The glyph editor's view of a colour glyph's other layers (M16.2): while one layer (or the colour glyph itself) is
// open, the rest of its stack is drawn behind it, each in its palette colour, so a layer is drawn in place.
import { useEffect, useState } from "react";
import { cssColor, layerOwner, resolvePaint, type CssPaint } from "../../colorLayers";
import { engine, type Contour } from "../../engine";
import { useApp } from "../../store";
import { useColorView } from "../../colorView";

/** A layer drawn behind the outline; color null is the text colour. */
export interface StackLayer {
  glyph: string;
  contours: Contour[];
  color: string | null;
  /** A gradient in place of the colour. */
  paint?: CssPaint;
  /** The layer open in the editor: drawn from the editor's own outline, so `contours` is empty. */
  current?: boolean;
}

/**
 * The layers of the colour glyph `glyphName` belongs to (or is), bottom to top, in the palette chosen in the Colors
 * panel; the open layer is in the list as `current`. Refetched on every change.
 */
export function useColorStack(fontId: string, glyphName: string): StackLayer[] {
  const changes = useApp((s) => s.docs[fontId]?.changes ?? 0);
  const palette = useColorView((s) => s.palette);
  const [layers, setLayers] = useState<StackLayer[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      const info = await engine.colorInfo(fontId);
      const owner = layerOwner(info, glyphName);
      const stack = owner ? info.layers[owner.base] : info.layers[glyphName];
      if (!stack?.length) return [];
      const colors = info.palettes[palette] ?? info.palettes[0] ?? [];
      return Promise.all(
        stack
          .filter((l) => !l.missing)
          .map(async (l) => {
            const current = l.glyph === glyphName;
            return {
              glyph: l.glyph,
              contours: current ? [] : (await engine.glyph(fontId, l.glyph)).contours,
              color: l.color === null ? null : cssColor(colors[l.color] ?? ""),
              ...(l.paint ? { paint: resolvePaint(l.paint, colors) } : {}),
              current,
            };
          }),
      );
    })()
      .then((list) => live && setLayers(list))
      .catch(() => live && setLayers([]));
    return () => {
      live = false;
    };
  }, [fontId, glyphName, changes, palette]);
  return layers;
}
