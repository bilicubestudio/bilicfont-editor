// The glyph editor's view of a colour glyph's other layers (M16.2): while one layer (or the colour glyph itself) is
// open, the rest of its stack is drawn behind it, each in its palette colour, so a layer is drawn in place.
import { useEffect, useState } from "react";
import { cssColor, layerOwner } from "../../colorLayers";
import { engine, type Contour } from "../../engine";
import { useApp } from "../../store";

/** A layer drawn behind the outline; color null is the text colour. */
export interface StackLayer {
  glyph: string;
  contours: Contour[];
  color: string | null;
}

/** The other layers of the colour glyph `glyphName` belongs to (or is), bottom to top, refetched on every change. */
export function useColorStack(fontId: string, glyphName: string): StackLayer[] {
  const changes = useApp((s) => s.docs[fontId]?.changes ?? 0);
  const [layers, setLayers] = useState<StackLayer[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      const info = await engine.colorInfo(fontId);
      const owner = layerOwner(info, glyphName);
      const stack = owner ? info.layers[owner.base] : info.layers[glyphName];
      if (!stack?.length) return [];
      const palette = info.palettes[0] ?? [];
      const others = stack.filter((l, i) => !l.missing && !(owner && i === owner.index));
      return Promise.all(
        others.map(async (l) => ({
          glyph: l.glyph,
          contours: (await engine.glyph(fontId, l.glyph)).contours,
          color: l.color === null ? null : cssColor(palette[l.color] ?? ""),
        })),
      );
    })()
      .then((list) => live && setLayers(list))
      .catch(() => live && setLayers([]));
    return () => {
      live = false;
    };
  }, [fontId, glyphName, changes]);
  return layers;
}
