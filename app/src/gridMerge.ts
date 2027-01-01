import type { GlyphCell, GlyphGrid } from "./engine";

/** The same cell as before: kept as the old object, so the grid's memoised cells skip drawing it again. */
function sameCell(a: GlyphCell, b: GlyphCell) {
  return a.name === b.name && a.unicode === b.unicode && a.width === b.width &&
    a.hasComponents === b.hasComponents && a.color === b.color && a.svgPath === b.svgPath;
}

const sameMetrics = (a: GlyphGrid, b: GlyphGrid) =>
  a.unitsPerEm === b.unitsPerEm && a.ascent === b.ascent && a.descent === b.descent;

/** A freshly fetched grid, with every cell that did not change kept as the old object. */
export function keepUnchanged(old: GlyphGrid | null, fresh: GlyphGrid): GlyphGrid {
  if (!old || !sameMetrics(old, fresh)) return fresh;
  const before = new Map(old.glyphs.map((g) => [g.name, g]));
  let all = old.glyphs.length === fresh.glyphs.length;
  const glyphs = fresh.glyphs.map((g, i) => {
    const prev = before.get(g.name);
    const keep = prev && sameCell(prev, g) ? prev : g;
    if (keep !== old.glyphs[i]) all = false;
    return keep;
  });
  return all ? old : { ...fresh, glyphs };
}

/**
 * The glyphs whose outlines must be fetched after glyphs came, went or were renamed: the ones the change names and
 * any the old grid did not have. `list` is the font's glyph list without outlines. Null means fetch the whole grid:
 * the em or the vertical metrics changed, so every outline did.
 */
export function outlinesToFetch(old: GlyphGrid, list: GlyphGrid, changed: string[]): string[] | null {
  if (!sameMetrics(old, list)) return null;
  const known = new Set(old.glyphs.map((g) => g.name));
  const named = new Set(changed);
  return list.glyphs.filter((g) => named.has(g.name) || !known.has(g.name)).map((g) => g.name);
}

/** The new grid from the glyph list (font order), the fetched cells, and the old grid's outlines for the rest. */
export function mergeGrid(old: GlyphGrid, list: GlyphGrid, fetched: GlyphCell[]): GlyphGrid {
  const fresh = new Map(fetched.map((g) => [g.name, g]));
  const before = new Map(old.glyphs.map((g) => [g.name, g]));
  const glyphs = list.glyphs.map((g) => fresh.get(g.name) ?? { ...g, svgPath: before.get(g.name)?.svgPath });
  return keepUnchanged(old, { ...list, glyphs });
}
