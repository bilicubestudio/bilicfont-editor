// Font Info dialog (M17.7): what each field is, and turning the form back into the changes fontInfo.set takes.
// Kept free of React so it can be tested.
import type { FontInfo, FontInfoChanges, SfntName } from "./engine";

export type FieldKind = "text" | "longtext" | "int" | "float" | "optfloat" | "optint" | "optstr" | "bool" | "choice";
export type FieldKey = Exclude<keyof FontInfoChanges, "sfntNames" | "panose" | "gasp" | "sizeFeature" | "styleSetNames" | "markClasses" | "os2Ranges">;

export interface Field {
  key: FieldKey;
  label: string;
  kind: FieldKind;
  title?: string;
  /** For "choice": the values offered. A value the font has that is not listed is shown as its number. */
  options?: { value: number; label: string }[];
  /** Shown beside a number: a checkbox for the paired boolean field (e.g. Win ascent "relative to the bounding box"). */
  offset?: FieldKey;
  placeholder?: string;
}

export interface Tab {
  id: string;
  label: string;
  note?: string;
  fields?: Field[];
  /** Tabs drawn by the dialog itself. */
  special?: "panose" | "names" | "gasp" | "size" | "stylesets" | "marks" | "ranges" | "layers" | "lookups";
}

const WEIGHTS = [
  [100, "Thin"], [200, "Extra light"], [300, "Light"], [400, "Regular"], [500, "Medium"],
  [600, "Semibold"], [700, "Bold"], [800, "Extra bold"], [900, "Black"],
].map(([value, label]) => ({ value: value as number, label: `${value} ${label}` }));
const WIDTHS = [
  "Ultra condensed", "Extra condensed", "Condensed", "Semi condensed", "Medium (normal)",
  "Semi expanded", "Expanded", "Extra expanded", "Ultra expanded",
].map((label, i) => ({ value: i + 1, label: `${i + 1} ${label}` }));
// fsType: the embedding level; the extra bits (no subsetting, bitmap only) are kept as they were.
const EMBEDDING = [
  { value: 0, label: "Installable: no restrictions" },
  { value: 2, label: "Restricted: no embedding" },
  { value: 4, label: "Preview and print" },
  { value: 8, label: "Editable" },
];
const STYLE_MAP = [
  { value: 0, label: "Automatic" },
  { value: 0x40, label: "Regular" },
  { value: 0x20, label: "Bold" },
  { value: 0x01, label: "Italic" },
  { value: 0x21, label: "Bold italic" },
];
const OS2_VERSIONS = [
  { value: 0, label: "Automatic" },
  ...[1, 2, 3, 4, 5].map((v) => ({ value: v, label: `Version ${v}` })),
];

export const TABS: Tab[] = [
  {
    id: "names",
    label: "Names",
    note: "The PostScript name has no spaces. The name table fills its family, full name and version from these.",
    fields: [
      { key: "fontName", label: "PostScript name", kind: "text", title: "Font name without spaces, such as BilicSans-Bold" },
      { key: "familyName", label: "Family name", kind: "text" },
      { key: "fullName", label: "Full name", kind: "text", title: "Name for humans, such as Bilic Sans Bold" },
      { key: "weight", label: "Weight", kind: "text", title: "Style name, such as Regular or Bold" },
      { key: "version", label: "Version", kind: "text", placeholder: "1.000" },
      { key: "sfntRevision", label: "Font revision", kind: "optfloat", placeholder: "automatic", title: "The head table revision; empty takes it from the version" },
      { key: "baseFilename", label: "File name", kind: "optstr", placeholder: "same as the PostScript name", title: "Base name for exported files" },
      { key: "uniqueID", label: "PS unique ID", kind: "int", title: "The old PostScript UniqueID; 0 leaves it out. Modern fonts do without" },
      { key: "xuid", label: "PS XUID", kind: "optstr", placeholder: "none", title: "The old PostScript extended unique ID, such as [1021 123]" },
      { key: "copyright", label: "Copyright", kind: "longtext" },
    ],
  },
  {
    id: "general",
    label: "General",
    note: "A new units per em scales every glyph, its width and the kerning.",
    fields: [
      { key: "unitsPerEm", label: "Units per em", kind: "int" },
      { key: "ascent", label: "Ascent", kind: "int" },
      { key: "descent", label: "Descent", kind: "int", title: "A positive number: how far below the baseline" },
      { key: "italicAngle", label: "Italic angle", kind: "float", title: "Degrees; negative leans right" },
      { key: "underlinePosition", label: "Underline position", kind: "float" },
      { key: "underlineHeight", label: "Underline height", kind: "float" },
      { key: "hasVerticalMetrics", label: "Vertical metrics", kind: "bool", title: "Write vhea and vmtx tables for vertical text" },
    ],
  },
  {
    id: "os2",
    label: "Style and embedding",
    fields: [
      { key: "weightClass", label: "Weight class", kind: "choice", options: WEIGHTS },
      { key: "widthClass", label: "Width class", kind: "choice", options: WIDTHS },
      { key: "styleMap", label: "Style link", kind: "choice", options: STYLE_MAP, title: "How Windows groups the styles of a family (fsSelection)" },
      { key: "embedding", label: "Embedding", kind: "choice", options: EMBEDDING, title: "What apps may do when they embed the font in documents (fsType)" },
      { key: "vendor", label: "Vendor ID", kind: "text", placeholder: "4 letters", title: "Four-letter code of the foundry" },
      { key: "os2Version", label: "OS/2 table", kind: "choice", options: OS2_VERSIONS },
      { key: "familyClass", label: "IBM family class", kind: "int" },
      { key: "weightWidthSlopeOnly", label: "Weight, width, slope only", kind: "bool", title: "The family differs only in weight, width and slope (WWS)" },
    ],
  },
  {
    id: "metrics",
    label: "Line metrics",
    note: "Relative values are added to the font's bounding box. Apps on Windows use the Win values, others Typo or hhea.",
    fields: [
      { key: "winAscent", label: "Win ascent", kind: "int", offset: "winAscentIsOffset" },
      { key: "winDescent", label: "Win descent", kind: "int", offset: "winDescentIsOffset" },
      { key: "typoAscent", label: "Typo ascent", kind: "int", offset: "typoAscentIsOffset" },
      { key: "typoDescent", label: "Typo descent", kind: "int", offset: "typoDescentIsOffset" },
      { key: "typoLineGap", label: "Typo line gap", kind: "int" },
      { key: "hheaAscent", label: "hhea ascent", kind: "int", offset: "hheaAscentIsOffset" },
      { key: "hheaDescent", label: "hhea descent", kind: "int", offset: "hheaDescentIsOffset" },
      { key: "hheaLineGap", label: "hhea line gap", kind: "int" },
      { key: "capHeight", label: "Cap height", kind: "int" },
      { key: "xHeight", label: "x-height", kind: "int" },
      { key: "useTypoMetrics", label: "Use Typo metrics", kind: "bool", title: "Ask apps to space lines with the Typo values" },
    ],
  },
  {
    id: "subsuper",
    label: "Sub and superscript",
    note: "Sizes and offsets apps use to fake subscript and superscript when the font has no such glyphs.",
    fields: [
      { key: "subscriptXSize", label: "Subscript width", kind: "int" },
      { key: "subscriptYSize", label: "Subscript height", kind: "int" },
      { key: "subscriptXOffset", label: "Subscript x offset", kind: "int" },
      { key: "subscriptYOffset", label: "Subscript y offset", kind: "int" },
      { key: "superscriptXSize", label: "Superscript width", kind: "int" },
      { key: "superscriptYSize", label: "Superscript height", kind: "int" },
      { key: "superscriptXOffset", label: "Superscript x offset", kind: "int" },
      { key: "superscriptYOffset", label: "Superscript y offset", kind: "int" },
      { key: "strikeoutSize", label: "Strikeout thickness", kind: "int" },
      { key: "strikeoutPosition", label: "Strikeout position", kind: "int" },
    ],
  },
  { id: "panose", label: "PANOSE", special: "panose", note: "Ten numbers that classify the design, used by some apps to find a similar font. 0 means any." },
  { id: "names-table", label: "Name table", special: "names", note: "Entries written to the font's name table. An empty value leaves the entry out." },
  { id: "ranges", label: "Unicode ranges", special: "ranges", note: "The scripts and code pages the OS/2 table says the font covers. Apps use them to pick fonts for a language." },
  {
    id: "gasp", label: "Grid fitting", special: "gasp",
    note: "How TrueType fonts are drawn at each size on screen (the gasp table): each row covers the sizes up to its number of pixels per em.",
  },
  { id: "size", label: "Optical size", special: "size", note: "The size the design is made for (the OpenType size feature), and the range of sizes it suits best." },
  { id: "stylesets", label: "Style set names", special: "stylesets", note: "Names apps show for the stylistic sets ss01 to ss20, in each language." },
  { id: "marks", label: "Mark classes", special: "marks", note: "Named groups of mark glyphs, for lookups that skip or use only some marks. Glyph names are separated by spaces." },
  { id: "lookups", label: "Lookups", special: "lookups", note: "The font's OpenType lookups. Removing one happens at once (Undo takes it back); edit them in the Features view." },
  { id: "layers", label: "Layers", special: "layers", note: "Every glyph has these layers. Adding or removing one happens at once (Undo takes it back)." },
  {
    id: "woff", label: "WOFF",
    note: "Version and metadata written into WOFF and WOFF2 files.",
    fields: [
      { key: "woffMajor", label: "Major version", kind: "optint", placeholder: "from the font version" },
      { key: "woffMinor", label: "Minor version", kind: "optint", placeholder: "from the font version" },
      { key: "woffMetadata", label: "Metadata (XML)", kind: "longtext", title: "WOFF extended metadata, as XML" },
    ],
  },
  { id: "comment", label: "Comment", fields: [{ key: "comment", label: "Comment", kind: "longtext", title: "A note kept in the font source; not exported" }] },
  { id: "fontlog", label: "FONTLOG", fields: [{ key: "fontlog", label: "FONTLOG", kind: "longtext", title: "The font's change log and credits, as used by open font projects" }] },
];

export const PANOSE_LABELS = [
  "Family kind", "Serif style", "Weight", "Proportion", "Contrast",
  "Stroke variation", "Arm style", "Letterform", "Midline", "x-height",
];

/** The form: text for everything typed, booleans for checkboxes. */
export interface Draft {
  values: Record<string, string | boolean>;
  panose: string[];
  names: SfntName[];
}

const FIELDS: Field[] = TABS.flatMap((t) => t.fields ?? []);
const OFFSET_KEYS = FIELDS.map((f) => f.offset).filter((k): k is FieldKey => !!k);

export function toDraft(info: FontInfo): Draft {
  const values: Record<string, string | boolean> = {};
  for (const f of FIELDS) {
    const v = info[f.key];
    values[f.key] = f.kind === "bool" ? Boolean(v) : v == null ? "" : String(v);
  }
  for (const k of OFFSET_KEYS) values[k] = Boolean(info[k]);
  return { values, panose: info.panose.map(String), names: info.sfntNames.map((n) => ({ ...n })) };
}

function labelOf(key: string): string {
  return FIELDS.find((f) => f.key === key)?.label ?? key;
}

/** What changed from the font, each value checked: the problem is the first field that cannot be sent. */
export function diffDraft(info: FontInfo, draft: Draft): { changes: FontInfoChanges; problem: string | null } {
  const changes: Record<string, unknown> = {};
  for (const f of FIELDS) {
    const text = draft.values[f.key];
    const before = info[f.key];
    if (f.kind === "bool") {
      if (text !== Boolean(before)) changes[f.key] = text;
      continue;
    }
    const s = String(text);
    if (s === (before == null ? "" : String(before))) continue;
    if (f.kind === "text" || f.kind === "longtext") {
      changes[f.key] = s;
    } else if (f.kind === "optstr") {
      changes[f.key] = s.trim() === "" ? null : s;
    } else {
      const t = s.trim();
      if (t === "" && (f.kind === "optfloat" || f.kind === "optint")) {
        changes[f.key] = null;
        continue;
      }
      const n = Number(t);
      if (t === "" || !Number.isFinite(n)) return { changes, problem: `${labelOf(f.key)}: write a number.` };
      if ((f.kind === "int" || f.kind === "optint" || f.kind === "choice") && !Number.isInteger(n))
        return { changes, problem: `${labelOf(f.key)}: write a whole number.` };
      changes[f.key] = n;
    }
  }
  for (const k of OFFSET_KEYS) if (draft.values[k] !== Boolean(info[k])) changes[k] = draft.values[k];
  const panose = draft.panose.map((p) => Number(p.trim()));
  if (panose.some((p, i) => draft.panose[i].trim() === "" || !Number.isInteger(p) || p < 0 || p > 255))
    return { changes, problem: "PANOSE: each value is a whole number from 0 to 255." };
  if (panose.some((p, i) => p !== info.panose[i])) changes.panose = panose;
  const key = (n: SfntName) => `${n.language}\u0000${n.id}`;
  const seen = new Set<string>();
  for (const n of draft.names) {
    if (!n.value) continue;
    if (seen.has(key(n))) return { changes, problem: `Name table: ${n.id} is listed twice for ${n.language}.` };
    seen.add(key(n));
  }
  const kept = draft.names.filter((n) => n.value);
  const same = kept.length === info.sfntNames.length && kept.every((n, i) => {
    const o = info.sfntNames[i];
    return o.language === n.language && o.id === n.id && o.value === n.value;
  });
  if (!same) changes.sfntNames = kept;
  return { changes: changes as FontInfoChanges, problem: null };
}

/** The choices of a "choice" field, with the font's own value added when it is not one of them. */
export function choicesFor(field: Field, current: string): { value: number; label: string }[] {
  const opts = field.options ?? [];
  const n = Number(current);
  if (current === "" || opts.some((o) => o.value === n)) return opts;
  return [...opts, { value: n, label: String(n) }];
}
