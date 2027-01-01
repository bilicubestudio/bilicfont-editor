// View → Go to glyph: which glyph a typed name, character or code point means.

import type { GlyphCell } from "./engine.ts";
import { parseUnicode } from "./glyphNames.ts";

/**
 * The glyph a Go to text means: its exact name; else the character typed (é), or a code point written U+00E9,
 * uni00E9, u00E9 or 0xE9; else a name that differs only in case. Null when no glyph matches.
 */
export function findGlyph(glyphs: GlyphCell[], text: string): GlyphCell | null {
  const t = text.trim();
  if (!t) return null;
  const exact = glyphs.find((g) => g.name === t);
  if (exact) return exact;
  const uni = /^uni([0-9A-Fa-f]{4,6})$/.exec(t);
  const code = uni ? parseInt(uni[1], 16) : parseUnicode(t);
  if (code != null) {
    const byCode = glyphs.find((g) => g.unicode === code);
    if (byCode) return byCode;
  }
  const lower = t.toLowerCase();
  return glyphs.find((g) => g.name.toLowerCase() === lower) ?? null;
}

/** Up to `limit` glyph names that start with the text (case ignored), then ones that contain it. */
export function suggestGlyphs(glyphs: GlyphCell[], text: string, limit = 8): string[] {
  const t = text.trim().toLowerCase();
  if (!t) return [];
  const starts: string[] = [];
  const contains: string[] = [];
  for (const g of glyphs) {
    const n = g.name.toLowerCase();
    if (n.startsWith(t)) starts.push(g.name);
    else if (n.includes(t)) contains.push(g.name);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}
