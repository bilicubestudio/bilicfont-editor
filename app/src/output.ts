// File > Save all, Export collection (.ttc) and Proof / Print (M19.3): the words and checks, kept apart from React
// so they can be tested.

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function saveAllMessage(dirty: number, saved: number): string {
  if (!dirty) return "Save all: every open font is saved already.";
  if (saved === dirty) return `Saved ${plural(saved, "font")}.`;
  return `Saved ${saved} of ${plural(dirty, "font")}; the rest still have unsaved changes.`;
}

/** Point sizes as typed ("12, 18 36"), or why not. */
export function parseSizes(text: string): { sizes: number[]; problem: null } | { sizes: null; problem: string } {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return { sizes: null, problem: "Type one or more sizes in points, such as 12, 24, 48." };
  const sizes = parts.map(Number);
  if (sizes.some((n) => !Number.isInteger(n) || n < 4 || n > 200)) return { sizes: null, problem: "Sizes are whole points from 4 to 200." };
  if (sizes.length > 30) return { sizes: null, problem: "Up to 30 sizes." };
  return { sizes, problem: null };
}

/** The file name offered for a collection: the family the fonts share, else the first font's. */
export function collectionName(families: string[]): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, "") || "Collection";
  if (!families.length) return "Collection.ttc";
  const same = families.every((f) => f === families[0]);
  return `${clean(families[0])}${same ? "" : "-Collection"}.ttc`;
}

export function ttcMessage(r: { fonts: string[]; size: number; warnings: string[] }, path: string): string {
  const kb = Math.max(1, Math.round(r.size / 1024));
  const file = path.split(/[\\/]/).pop();
  return `Exported ${plural(r.fonts.length, "font")} as ${file} (${kb} KB).${r.warnings.length ? " " + r.warnings[0] : ""}`;
}

export const PROOF_TEXT = "The quick brown fox jumps over the lazy dog. 0123456789\nHamburgefonstiv — Sphinx of black quartz, judge my vow.";
