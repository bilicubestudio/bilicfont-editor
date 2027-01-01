// Font Info, stage 2 (M17.8): the form for grid fitting, the size feature, style set names, mark classes and the
// OS/2 Unicode ranges, and turning it back into fontInfo.set changes. Kept free of React so it can be tested.
import type { FontInfo, FontInfoChanges, GaspRange, MarkClass, Os2Ranges, SizeFeature, StyleSetName } from "./engine";

export interface ExtraDraft {
  gaspVersion: number;
  gasp: { ppem: string; flags: string[] }[];
  size: { on: boolean; designSize: string; low: string; high: string; styleId: string; names: { language: string; value: string }[] };
  styleSets: StyleSetName[];
  /** Glyph names separated by spaces. */
  marks: { name: string; glyphs: string }[];
  ranges: { custom: boolean; unicode: number[]; codePages: number[] };
}

/** What each gasp flag means, in the order the dialog shows them. */
export const GASP_LABELS: Record<string, string> = {
  gridfit: "Grid-fit",
  antialias: "Smooth (antialias)",
  "symmetric-smoothing": "Symmetric smoothing",
  "gridfit+smoothing": "Symmetric grid-fit",
};

export function toExtraDraft(info: FontInfo): ExtraDraft {
  const s = info.sizeFeature;
  const ranges = info.os2Ranges ?? info.autoOs2Ranges;
  return {
    gaspVersion: info.gasp.version || 1,
    gasp: info.gasp.ranges.map((r) => ({ ppem: String(r.ppem), flags: [...r.flags] })),
    size: {
      on: !!s,
      designSize: s ? String(s.designSize) : "",
      low: s && s.low ? String(s.low) : "",
      high: s && s.high ? String(s.high) : "",
      styleId: s ? String(s.styleId) : "0",
      names: s ? s.names.map((n) => ({ ...n })) : [],
    },
    styleSets: info.styleSetNames.map((n) => ({ ...n })),
    marks: info.markClasses.map((m) => ({ name: m.name, glyphs: m.glyphs.join(" ") })),
    ranges: { custom: !!info.os2Ranges, unicode: [...ranges.unicode], codePages: [...ranges.codePages] },
  };
}

/** Equal as JSON, whatever order the engine gives an object's keys in. */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])]))
  : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** The stage-2 changes, each checked here first so the dialog can say what is wrong before saving. */
export function diffExtra(info: FontInfo, d: ExtraDraft, glyphs?: ReadonlySet<string>): { changes: FontInfoChanges; problem: string | null } {
  const changes: FontInfoChanges = {};

  // Grid fitting: sizes ascending, the last one 65535.
  const rows: GaspRange[] = [];
  for (const r of d.gasp) {
    const ppem = num(r.ppem);
    if (!Number.isInteger(ppem) || ppem < 1 || ppem > 65535) return { changes, problem: "Grid fitting: each size is a whole number of pixels up to 65535." };
    if (rows.length && ppem <= rows[rows.length - 1].ppem) return { changes, problem: "Grid fitting: list the sizes from small to large." };
    rows.push({ ppem, flags: Object.keys(GASP_LABELS).filter((f) => r.flags.includes(f)) });
  }
  if (rows.length && rows[rows.length - 1].ppem !== 65535) return { changes, problem: "Grid fitting: the last size must be 65535, so every size is covered." };
  const version = rows.some((r) => r.flags.includes("symmetric-smoothing") || r.flags.includes("gridfit+smoothing")) ? 1 : d.gaspVersion;
  const gasp = { version: rows.length ? version : info.gasp.version, ranges: rows };
  // The engine may list a size's flags in another order: compare them as sets.
  const inOrder = (rs: GaspRange[]) => rs.map((r) => ({ ppem: r.ppem, flags: Object.keys(GASP_LABELS).filter((f) => r.flags.includes(f)) }));
  if (!same(gasp.ranges, inOrder(info.gasp.ranges)) || (rows.length && gasp.version !== info.gasp.version)) changes.gasp = gasp;

  // Size feature.
  let size: SizeFeature | null = null;
  if (d.size.on) {
    const design = num(d.size.designSize);
    if (!(design > 0 && design <= 1000)) return { changes, problem: "Size: the design size is a number of points." };
    const low = d.size.low.trim() ? num(d.size.low) : 0;
    const high = d.size.high.trim() ? num(d.size.high) : 0;
    const styleId = num(d.size.styleId || "0");
    if (Number.isNaN(low) || Number.isNaN(high)) return { changes, problem: "Size: the range is two numbers of points." };
    if (low || high) {
      if (!(low > 0 && low <= design && design <= high && low < high)) return { changes, problem: "Size: the range must go from below the design size to above it." };
      if (!Number.isInteger(styleId) || styleId < 0 || styleId > 65535) return { changes, problem: "Size: the style ID is a whole number." };
      const names = d.size.names.filter((n) => n.value.trim());
      if (!names.length) return { changes, problem: "Size: a size range needs a name for the style, such as Text or Display." };
      size = { designSize: design, low, high, styleId, names };
    } else {
      size = { designSize: design, low: 0, high: 0, styleId: 0, names: [] };
    }
  }
  const sizeBefore = info.sizeFeature;
  if (!same(size, sizeBefore)) changes.sizeFeature = size;

  // Style set names.
  const seen = new Set<string>();
  const sets = d.styleSets.filter((n) => n.value.trim());
  for (const n of sets) {
    const k = `${n.language}\u0000${n.tag}`;
    if (seen.has(k)) return { changes, problem: `Style sets: ${n.tag} is named twice for ${n.language}.` };
    seen.add(k);
  }
  if (!same(sets, info.styleSetNames)) changes.styleSetNames = sets;

  // Mark classes.
  const marks: MarkClass[] = [];
  const names = new Set<string>();
  for (const m of d.marks) {
    const name = m.name.trim();
    const list = [...new Set(m.glyphs.split(/[\s,]+/).filter(Boolean))];
    if (!name && !list.length) continue;
    if (!name || /\s/.test(name)) return { changes, problem: "Mark classes: each class needs a name without spaces." };
    if (names.has(name)) return { changes, problem: `Mark classes: ${name} is listed twice.` };
    if (!list.length) return { changes, problem: `Mark classes: ${name} needs at least one glyph.` };
    const missing = glyphs ? list.find((g) => !glyphs.has(g)) : undefined;
    if (missing) return { changes, problem: `Mark classes: there is no glyph named ${missing}.` };
    names.add(name);
    marks.push({ name, glyphs: list });
  }
  if (!same(marks, info.markClasses)) changes.markClasses = marks;

  // Unicode ranges and code pages.
  const ranges: Os2Ranges | null = d.ranges.custom
    ? { unicode: [...new Set(d.ranges.unicode)].sort((a, b) => a - b), codePages: [...new Set(d.ranges.codePages)].sort((a, b) => a - b) }
    : null;
  if (!same(ranges, info.os2Ranges)) changes.os2Ranges = ranges;

  return { changes, problem: null };
}
