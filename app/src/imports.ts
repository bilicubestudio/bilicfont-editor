// File > Import outlines, File > Merge feature info and CID > Insert font (M19.2): the words shown, kept apart from
// React so they can be tested.
import type { ImportFile } from "./engine";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** The line above the file list: how many files go where. */
export function planSummary(files: ImportFile[]): string {
  const go = files.filter((f) => f.glyph);
  const created = go.filter((f) => f.create).length;
  const skipped = files.length - go.length;
  if (!go.length) return `None of the ${plural(files.length, "file")} can be imported.`;
  let text = `${plural(go.length, "file")} will be imported`;
  if (created) text += `, ${created === go.length ? (created === 1 ? "into a new glyph" : "all into new glyphs") : `${created} into new glyphs`}`;
  text += ".";
  if (skipped) text += ` ${plural(skipped, "file")} cannot be.`;
  return text;
}

/** After importing. */
export function importMessage(r: { files: ImportFile[]; imported?: string[]; created?: string[] }): string {
  const done = r.imported ?? [];
  const failed = r.files.filter((f) => !f.glyph);
  if (!done.length) {
    const why = failed[0]?.why;
    return `Nothing was imported${failed.length === 1 && why ? `: ${fileName(failed[0].path)}, ${why}` : ""}.`;
  }
  let text = `Imported ${plural(done.length, "outline")}`;
  if (r.created?.length) text += `, with ${plural(r.created.length, "new glyph")}`;
  text += ".";
  if (failed.length) text += ` ${plural(failed.length, "file")} could not be imported: ${failed.slice(0, 3).map((f) => fileName(f.path)).join(", ")}${failed.length > 3 ? "…" : ""}.`;
  return text;
}

/** After Insert font. */
export function insertFontMessage(r: { added: number; renamed: Record<string, string>; subfont: string }): string {
  let text = `Inserted ${r.subfont} as a new subfont with ${plural(r.added, "glyph")}; its features were not brought.`;
  const renamed = Object.entries(r.renamed);
  if (renamed.length) {
    const some = renamed.slice(0, 4).map(([a, b]) => `${a} → ${b}`).join(", ");
    text += ` ${plural(renamed.length, "glyph")} got a new name, since another subfont has the name: ${some}${renamed.length > 4 ? "…" : ""}.`;
  }
  return text;
}
