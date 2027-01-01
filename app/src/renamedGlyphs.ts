// The note shown after opening a font whose glyph names were not unique.

export interface RenamedGlyph {
  from: string;
  to: string;
  gid: number;
}

/** What to tell the user when the engine renamed glyphs whose names were taken (FontForge allows duplicates; we don't). */
export function renamedGlyphsText(renamed: readonly RenamedGlyph[] | undefined): string | null {
  if (!renamed?.length) return null;
  const lines = renamed.slice(0, 10).map((r) => `${r.from} → ${r.to}`);
  if (renamed.length > 10) lines.push(`…and ${renamed.length - 10} more`);
  const one = renamed.length === 1;
  return (
    `${one ? "One glyph" : `${renamed.length} glyphs`} had the same name as another glyph in this font, ` +
    `so ${one ? "it was" : "they were"} renamed:\n\n${lines.join("\n")}\n\n` +
    "The font keeps the new names when you save or export it."
  );
}
