// Merge, Compare and Interpolate fonts (M19.1): the words the dialog shows, kept apart from React so they can be tested.
import type { CompareResult, FontSummary, MergeResult } from "./engine";

/** How an open font is named in the dialog's list: its full name, and its file when two fonts share a name. */
export function fontChoiceLabel(s: FontSummary, all: FontSummary[]): string {
  const name = s.fullName || s.familyName || "Untitled";
  const twin = all.some((o) => o.id !== s.id && (o.fullName || o.familyName || "Untitled") === name);
  if (!twin) return name;
  const file = s.path ? s.path.split(/[\\/]/).pop() : null;
  return file ? `${name} (${file})` : `${name} (unsaved)`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One sentence after a merge. */
export function mergeMessage(r: MergeResult): string {
  const parts = [];
  if (r.added.length) parts.push(`added ${plural(r.added.length, "glyph")}`);
  if (r.replaced.length) parts.push(`replaced ${plural(r.replaced.length, "glyph")}`);
  let text = `Merge: ${parts.join(" and ")}`;
  if (r.kerningPairs) text += `, with ${plural(r.kerningPairs, "kerning pair")}`;
  text += ".";
  if (r.scaled) text += " The other font's units per em were scaled to this font's.";
  if (r.kept.length) text += ` ${plural(r.kept.length, "glyph")} this font already has stayed as ${r.kept.length === 1 ? "it was" : "they were"}.`;
  if (r.unicodeDropped.length) {
    const some = r.unicodeDropped.slice(0, 5).join(", ") + (r.unicodeDropped.length > 5 ? "…" : "");
    text += ` Came in without a Unicode value, since another glyph here has it: ${some}.`;
  }
  return text;
}

/** The headline of a comparison. */
export function compareHeadline(r: CompareResult): string {
  const c = r.counts;
  const k = r.kerning?.counts;
  const kernDiffers = k ? k.onlyHere + k.onlyThere + k.differ : 0;
  if (!c.onlyHere && !c.onlyThere && !c.differ && !r.info.length && !kernDiffers) {
    return `The fonts match: ${plural(c.same, "glyph")}${k ? ` and ${plural(k.same, "kerning pair")}` : ""} are the same.`;
  }
  const parts = [`${c.same} same`];
  if (c.differ) parts.push(`${c.differ} differ`);
  if (c.onlyHere) parts.push(`${c.onlyHere} only here`);
  if (c.onlyThere) parts.push(`${c.onlyThere} only in the other font`);
  let text = `Glyphs: ${parts.join(", ")}.`;
  if (k) text += kernDiffers ? ` Kerning: ${plural(kernDiffers, "pair")} differ${kernDiffers === 1 ? "s" : ""}.` : " Kerning matches.";
  return text;
}

const FIELD_LABELS: Record<string, string> = {
  familyName: "Family name", fontName: "PostScript name", weight: "Weight", version: "Version", unitsPerEm: "Units per em",
  ascent: "Ascent", descent: "Descent", italicAngle: "Italic angle", xHeight: "x-height", capHeight: "Cap height",
  weightClass: "Weight class", widthClass: "Width class",
};
export const fieldLabel = (key: string) => FIELD_LABELS[key] ?? key;

/** Interpolate amount as typed (a percentage) to the engine's 0–1 amount, or a problem. */
export function parseAmount(text: string): { amount: number; problem: null } | { amount: null; problem: string } {
  const t = text.trim().replace(/%$/, "").trim();
  const n = Number(t);
  if (t === "" || !Number.isFinite(n)) return { amount: null, problem: "The amount is a percentage, such as 50." };
  if (n < -100 || n > 200) return { amount: null, problem: "The amount goes from -100% to 200%." };
  return { amount: n / 100, problem: null };
}
