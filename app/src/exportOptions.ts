// Export options (M17.11): glyph names and extra tables, kept between sessions, and what applies to each format.

export type GlyphNames = "keep" | "production";

export interface ExportOptions {
  glyphNames: GlyphNames;
  dsig: boolean;
  oldKern: boolean;
  shortPost: boolean;
  omitFFTM: boolean;
}

export interface ExportIssue {
  code: string;
  message: string;
  glyphs: string[];
  count: number;
}

export interface ExportCheck {
  errors: ExportIssue[];
  warningGlyphs: number;
  /** Glyphs with shapes hidden in the editor (Objects panel); they are exported all the same. */
  hiddenGlyphs?: string[];
  fontWarnings: number;
}

export const DEFAULT_OPTIONS: ExportOptions = { glyphNames: "keep", dsig: false, oldKern: false, shortPost: false, omitFFTM: false };
const KEY = "bilicfont.exportOptions";

export const TABLES: { key: "dsig" | "oldKern" | "shortPost" | "omitFFTM"; label: string }[] = [
  { key: "dsig", label: "Add an empty DSIG table (some older Windows apps want one)" },
  { key: "oldKern", label: "Also write an old kern table (apps that don't read GPOS kerning)" },
  { key: "shortPost", label: "Leave glyph names out of the post table (smaller file)" },
  { key: "omitFFTM", label: "Leave out FontForge's timestamp table (FFTM)" },
];

export function loadOptions(raw: string | null): ExportOptions {
  try {
    const v = JSON.parse(raw ?? "{}");
    return {
      glyphNames: v.glyphNames === "production" ? "production" : "keep",
      dsig: v.dsig === true, oldKern: v.oldKern === true, shortPost: v.shortPost === true, omitFFTM: v.omitFFTM === true,
    };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

export const storeOptions = (o: ExportOptions) => localStorage.setItem(KEY, JSON.stringify(o));
export const storedOptions = () => loadOptions(typeof localStorage === "undefined" ? null : localStorage.getItem(KEY));

/** Whether the format is a binary OpenType font, which the names and tables options apply to. */
export const takesOptions = (format: string) => ["otf", "ttf", "woff", "woff2"].includes(format);

/** The options sent for this format: UFO keeps the font as it is. */
export function optionsFor(format: string, o: ExportOptions): Partial<ExportOptions> {
  return takesOptions(format) ? { ...o } : {};
}

/** How an export error reads, with the first few glyphs it is about. */
export function issueText(i: ExportIssue): string {
  if (!i.glyphs.length) return i.message;
  const shown = i.glyphs.slice(0, 6).join(", ");
  return `${i.message} ${i.count === 1 ? "Glyph" : `${i.count} glyphs`}: ${shown}${i.count > 6 ? ", …" : ""}.`;
}
