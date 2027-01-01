// CID > Convert by CMap and Flatten by CMap (M20.6): what the dialog says about a CMap file and how it places glyphs.
import type { CMapInfo, CMapReport } from "./engine";

const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;

/** The CMap in one line: "UniJIS-UTF32-H · Adobe-Japan1-7 · 23,058 codes to 20,317 CIDs". */
export function cmapLine(c: CMapInfo): string {
  const ros = c.registry ? `${c.registry}-${c.ordering}-${c.supplement}` : "no character collection named";
  return `${c.name} · ${ros} · ${n(c.codes, "code")} to ${n(c.cids, "CID")}`;
}

/** What will happen, in a few sentences, for the dialog. */
export function cmapPlan(mode: "convert" | "flatten", r: CMapReport): string[] {
  const out: string[] = [];
  if (mode === "convert") {
    out.push(`${n(r.mapped, "glyph")} take the CID their Unicode value maps to; the font follows ${r.cmap.registry || "Adobe"}-${r.cmap.ordering || "Identity"}.`);
    if (r.unmapped) out.push(`${n(r.unmapped, "glyph")} the CMap doesn't map ${r.unmapped === 1 ? "is" : "are"} kept after the last CID: ${names(r)}.`);
  } else {
    out.push(`${n(r.mapped, "glyph")} get the Unicode values the CMap gives their CID.`);
    if (r.unmapped) out.push(`${n(r.unmapped, "glyph")} the CMap doesn't map keep the codes they had: ${names(r)}.`);
    if (r.rosMismatch) out.push(`This CMap is for ${r.rosMismatch}, and the font follows another collection: the codes may land on the wrong glyphs.`);
  }
  if (r.cmap.vertical) out.push("This is a vertical (-V) CMap: it maps to the vertical forms. For Unicode values use its -H one.");
  if (!r.mapped) out.push("The CMap maps none of the font's glyphs.");
  return out;
}

function names(r: CMapReport): string {
  const more = r.unmapped - r.unmappedNames.length;
  return r.unmappedNames.join(", ") + (more > 0 ? ` and ${more.toLocaleString("en-US")} more` : "");
}
