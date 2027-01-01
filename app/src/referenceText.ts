// Words for the reference commands (M18.1): menu labels and the Build duplicate report.

/** How a list of glyph names reads in a menu label: one name, or a count. */
export const some = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} glyphs`);

export interface DuplicateReport {
  built: { glyph: string; unicode: number; component: string }[];
  skipped: { glyph: string; why: string }[];
}

const hex = (u: number) => `U+${u.toString(16).toUpperCase().padStart(4, "0")}`;

/** What Build duplicate did, in a sentence or two. */
export function duplicateReport(r: DuplicateReport): string {
  const built = r.built.length
    ? `Built ${r.built.length === 1 ? "1 glyph" : `${r.built.length} glyphs`} as a component of the original: ${r.built.slice(0, 8).map((b) => `${b.glyph} (${hex(b.unicode)}) from ${b.component}`).join(", ")}${r.built.length > 8 ? ", …" : ""}.`
    : "Nothing to build: the font has no original for the duplicates it lacks.";
  const skipped = r.skipped.length ? ` Skipped ${r.skipped.slice(0, 6).map((s) => `${s.glyph} (${s.why})`).join(", ")}${r.skipped.length > 6 ? ", …" : ""}.` : "";
  return built + skipped;
}

