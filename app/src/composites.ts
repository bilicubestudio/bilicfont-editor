// The report after building accented glyphs from components, in a few plain lines.

export interface CompositeReport {
  built: string[];
  noAnchor: string[];
  /** Built with accents that have nothing drawn yet: they show up once the accent is drawn. */
  blankAccent?: { glyph: string; accents: string[] }[];
  missing: { glyph: string; needs: string[] }[];
  skipped: { glyph: string; reason: string }[];
}

const list = (names: string[], max = 8) =>
  names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
const glyphs = (n: number) => `${n} glyph${n === 1 ? "" : "s"}`;

export function compositeReport(r: CompositeReport): string {
  const lines: string[] = [];
  if (r.built.length) lines.push(`Built ${glyphs(r.built.length)}: ${list(r.built)}.`);
  else lines.push("Nothing was built.");
  if (r.noAnchor.length)
    lines.push(`No anchors to place the accent in ${glyphs(r.noAnchor.length)}, so it was centred: ${list(r.noAnchor)}. Add top or bottom anchors to the letter and the accent, then build again.`);
  const blank = r.blankAccent ?? [];
  if (blank.length) {
    const accents = [...new Set(blank.flatMap((b) => b.accents))];
    lines.push(`${glyphs(blank.length)} ${blank.length === 1 ? "uses" : "use"} accents that aren't drawn yet (${list(accents, 6)}), so they show the letter only until you draw them: ${list(blank.map((b) => b.glyph))}.`);
  }
  if (r.missing.length) {
    const needs = [...new Set(r.missing.flatMap((m) => m.needs))];
    lines.push(`${glyphs(r.missing.length)} need glyphs the font doesn't have yet (${list(needs, 6)}): ${list(r.missing.map((m) => m.glyph))}.`);
  }
  const drawn = r.skipped.filter((s) => s.reason === "has its own outline").map((s) => s.glyph);
  if (drawn.length) lines.push(`Left alone because they have their own outline: ${list(drawn)}.`);
  return lines.join("\n\n");
}
