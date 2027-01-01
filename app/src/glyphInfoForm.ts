// The Glyph Info dialog's form: the draft a person edits, and the changes it makes to glyphInfo.set (M17.9).
import { formatUnicode, parseUnicode } from "./glyphNames.ts";

export type GlyphClass = "automatic" | "noclass" | "baseglyph" | "baseligature" | "mark" | "component";
export type PosSubKind = "single" | "alternate" | "multiple" | "ligature" | "position" | "pair";

export interface PosSub {
  subtable: string;
  lookup: string;
  kind: PosSubKind;
  glyphs?: string[];
  value?: number[];
}

export interface GlyphInfo {
  name: string;
  unicode: number | null;
  altUnicodes: { unicode: number; variationSelector: number | null }[];
  glyphClass: GlyphClass;
  comment: string;
  ligCarets: number[];
  posSubs: PosSub[];
  usedBy: { glyph: string; how: string; subtable?: string }[];
  subtables: { subtable: string; lookup: string; kind: PosSubKind }[];
  width: number;
}

export const GLYPH_CLASSES: { value: GlyphClass; label: string }[] = [
  { value: "automatic", label: "Automatic" },
  { value: "noclass", label: "No class" },
  { value: "baseglyph", label: "Base glyph" },
  { value: "baseligature", label: "Base ligature" },
  { value: "mark", label: "Mark" },
  { value: "component", label: "Component" },
];

export const KIND_LABELS: Record<PosSubKind, string> = {
  single: "Becomes",
  alternate: "Alternates",
  multiple: "Splits into",
  ligature: "Made of",
  position: "Moves by",
  pair: "Kerning",
};

export const USED_LABELS: Record<string, string> = {
  component: "as a component",
  ligature: "as a part of its ligature",
  single: "becomes this glyph",
  alternate: "has it as an alternate",
  multiple: "splits into it",
};

export interface EntryDraft {
  subtable: string;
  glyphs: string;
  value: string[];
}

export interface Draft {
  alt: string;
  glyphClass: GlyphClass;
  comment: string;
  carets: string;
  entries: EntryDraft[];
}

export type Changes = {
  altUnicodes?: { unicode: number; variationSelector: number | null }[];
  glyphClass?: GlyphClass;
  comment?: string;
  ligCarets?: number[];
  posSubs?: ({ subtable: string; glyphs: string[] } | { subtable: string; value: number[] })[];
};

const altLine = (a: GlyphInfo["altUnicodes"][number]) =>
  a.variationSelector == null ? formatUnicode(a.unicode) : `${formatUnicode(a.unicode)} ${formatUnicode(a.variationSelector)}`;

export function toDraft(info: GlyphInfo): Draft {
  return {
    alt: info.altUnicodes.map(altLine).join("\n"),
    glyphClass: info.glyphClass,
    comment: info.comment,
    carets: info.ligCarets.join(" "),
    entries: info.posSubs
      .filter((e) => e.kind !== "pair")
      .map((e) => ({ subtable: e.subtable, glyphs: (e.glyphs ?? []).join(" "), value: (e.value ?? [0, 0, 0, 0]).map(String) })),
  };
}

export function newEntry(info: GlyphInfo, taken: string[]): EntryDraft | null {
  const free = info.subtables.find((s) => !taken.includes(s.subtable));
  return free ? { subtable: free.subtable, glyphs: "", value: ["0", "0", "0", "0"] } : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function parseAlt(text: string): Changes["altUnicodes"] | string {
  const out: NonNullable<Changes["altUnicodes"]> = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [u, vs, extra] = line.split(/\s+/);
    const unicode = parseUnicode(u);
    const selector = vs === undefined ? null : parseUnicode(vs);
    if (unicode == null || selector === undefined || extra !== undefined) {
      return `Extra Unicode "${line}": write a hex value such as 0251, then a variation selector if it has one.`;
    }
    out.push({ unicode, variationSelector: selector });
  }
  return out;
}

const NUMBER = /^[-\u2212]?\d+(\.\d+)?$/;
const num = (s: string) => Number(s.trim().replace("\u2212", "-"));

/** The changes for glyphInfo.set, or the first problem to show. glyphNames checks the glyphs an entry names. */
export function diffDraft(info: GlyphInfo, d: Draft, glyphNames: Set<string>): { changes: Changes; problem: string | null } {
  const changes: Changes = {};
  const alt = parseAlt(d.alt);
  if (typeof alt === "string") return { changes, problem: alt };
  if (!same(alt, info.altUnicodes)) changes.altUnicodes = alt;
  if (d.glyphClass !== info.glyphClass) changes.glyphClass = d.glyphClass;
  if (d.comment.trim() !== info.comment) changes.comment = d.comment;
  const caretText = d.carets.split(/[\s,]+/).filter(Boolean);
  if (caretText.some((c) => !NUMBER.test(c))) return { changes, problem: "Ligature carets: write numbers in font units, such as 260 520." };
  const carets = caretText.map(num).sort((a, b) => a - b);
  if (!same(carets, info.ligCarets)) changes.ligCarets = carets;

  const kinds = new Map(info.subtables.map((s) => [s.subtable, s.kind]));
  const entries: NonNullable<Changes["posSubs"]> = [];
  for (const e of d.entries) {
    const kind = kinds.get(e.subtable);
    if (!kind) return { changes, problem: "Pick a lookup for every entry." };
    if (kind === "position") {
      if (e.value.some((v) => !NUMBER.test(v.trim()))) return { changes, problem: "A positioning moves the glyph by four numbers." };
      entries.push({ subtable: e.subtable, value: e.value.map(num) });
      continue;
    }
    const glyphs = e.glyphs.split(/[\s,]+/).filter(Boolean);
    if (!glyphs.length) return { changes, problem: `${KIND_LABELS[kind]}: name the glyphs.` };
    const missing = glyphs.find((g) => !glyphNames.has(g));
    if (missing) return { changes, problem: `There is no glyph named ${missing}.` };
    if (kind === "single" && glyphs.length !== 1) return { changes, problem: "A single substitution becomes one glyph." };
    if (kind === "ligature" && glyphs.length < 2) return { changes, problem: "A ligature is made of two glyphs or more." };
    entries.push({ subtable: e.subtable, glyphs });
  }
  if (new Set(entries.map((e) => e.subtable)).size !== entries.length) {
    return { changes, problem: "Each lookup holds one entry for a glyph." };
  }
  const before = info.posSubs
    .filter((e) => e.kind !== "pair")
    .map((e) => (e.kind === "position" ? { subtable: e.subtable, value: e.value } : { subtable: e.subtable, glyphs: e.glyphs }));
  const key = (xs: typeof entries) => [...xs].map((x) => JSON.stringify(x)).sort();
  if (!same(key(entries), key(before as typeof entries))) changes.posSubs = entries;
  return { changes, problem: null };
}

/** A lookup's name without FontForge's "lookup 42" numbering, for a short label. */
export const lookupLabel = (lookup: string) => lookup.replace(/\s+lookup\s+\d+$/, "");
