// Element → Style (M17.1): the fields of each Style dialog and turning them into the engine's parameters.
// Kept free of React so it can be tested.

export type StyleKind = "weight" | "italic" | "oblique" | "condense" | "xheight" | "glyph" | "smallcaps" | "subsuper" | "outline" | "inline" | "shadow";

export interface StyleField {
  key: string;
  label: string;
  kind: "number" | "choice" | "bool";
  unit?: string;
  title?: string;
  min?: number;
  max?: number;
  /** A number field that may be left empty; the placeholder says what empty means. */
  optional?: string;
  options?: { value: string; label: string }[];
}

export interface StyleSpec {
  kind: StyleKind;
  title: string;
  menu: string;
  command: string;
  note: string;
  apply: string;
  /** Makes new glyphs from the chosen ones instead of changing them. */
  makes?: boolean;
  /** The menu puts a separator between groups. */
  group: "change" | "make" | "effect";
  fields: StyleField[];
}

const SET_ANGLE: StyleField = { key: "setItalicAngle", label: "Set the font's italic angle", kind: "bool" };

export const STYLES: StyleSpec[] = [
  {
    kind: "weight",
    group: "change",
    title: "Change weight",
    menu: "Change weight…",
    command: "style.changeWeight",
    note: "Stems grow or shrink by this amount. Use a negative number to make the glyphs lighter.",
    apply: "Change weight",
    fields: [
      { key: "amount", label: "Stem change", kind: "number", unit: "units", min: -200, max: 200 },
      {
        key: "counters", label: "Counters", kind: "choice", options: [
          { value: "auto", label: "Automatic" },
          { value: "squish", label: "Keep the glyph width" },
          { value: "retain", label: "Keep the counters" },
        ],
      },
      { key: "removeOverlap", label: "Clean up overlaps", kind: "bool", title: "Tidy places where the thicker strokes cross themselves" },
    ],
  },
  {
    kind: "italic",
    group: "change",
    title: "Italic",
    menu: "Italic…",
    command: "style.italic",
    note: "A true italic: glyphs slant, the lowercase narrows a little, and some letters change shape.",
    apply: "Make italic",
    fields: [
      { key: "angle", label: "Slant", kind: "number", unit: "degrees", min: 1, max: 45, title: "How far the glyphs lean to the right" },
      {
        key: "serifs", label: "Lowercase serifs", kind: "choice", title: "What happens to serifs on the baseline of the lowercase",
        options: [
          { value: "keep", label: "Keep" },
          { value: "flat", label: "Flat" },
          { value: "slant", label: "Slanted" },
          { value: "pen", label: "Pen-shaped" },
        ],
      },
      { key: "singleStoreyA", label: "Single-storey a", kind: "bool" },
      { key: "fTail", label: "f with a tail", kind: "bool", title: "Extend f below the baseline" },
      SET_ANGLE,
    ],
  },
  {
    kind: "oblique",
    group: "change",
    title: "Oblique",
    menu: "Oblique…",
    command: "style.oblique",
    note: "Glyphs lean without changing shape, like a slanted roman.",
    apply: "Slant",
    fields: [
      { key: "angle", label: "Slant", kind: "number", unit: "degrees", min: -45, max: 45, title: "Positive leans right" },
      SET_ANGLE,
    ],
  },
  {
    kind: "condense",
    group: "change",
    title: "Condense or extend",
    menu: "Condense/Extend…",
    command: "style.condenseExtend",
    note: "Counters and side bearings change; stems keep their width. Below 100% condenses, above extends.",
    apply: "Apply",
    fields: [
      { key: "counterScale", label: "Counters", kind: "number", unit: "%", min: 10, max: 400 },
      { key: "counterAdd", label: "Counters plus", kind: "number", unit: "units", min: -1000, max: 1000 },
      { key: "sideBearingScale", label: "Side bearings", kind: "number", unit: "%", min: 10, max: 400, optional: "as counters" },
      { key: "sideBearingAdd", label: "Side bearings plus", kind: "number", unit: "units", min: -1000, max: 1000, optional: "as counters" },
      { key: "correctItalic", label: "Correct for the italic angle", kind: "bool", title: "Straighten slanted glyphs first, then slant them again" },
    ],
  },
  {
    kind: "xheight",
    group: "change",
    title: "Change x-height",
    menu: "Change x-height…",
    command: "style.changeXHeight",
    note: "Bowls, arches and bars move to the new height and keep their thickness. The baseline and the tops of ascenders stay.",
    apply: "Change x-height",
    fields: [
      { key: "xHeight", label: "New x-height", kind: "number", unit: "units" },
      { key: "updateFont", label: "Set the font's x-height", kind: "bool" },
    ],
  },
  {
    kind: "glyph",
    group: "change",
    title: "Change glyph",
    menu: "Change glyph…",
    command: "style.changeGlyph",
    note: "Scale each part separately. 100% leaves a part as it is.",
    apply: "Apply",
    fields: [
      { key: "stemWidth", label: "Vertical stems", kind: "number", unit: "%", min: 10, max: 400 },
      { key: "stemHeight", label: "Horizontal stems", kind: "number", unit: "%", min: 10, max: 400 },
      { key: "counters", label: "Counters", kind: "number", unit: "%", min: 10, max: 400 },
      { key: "leftSideBearing", label: "Left side bearing", kind: "number", unit: "%", min: 0, max: 400, optional: "as counters" },
      { key: "rightSideBearing", label: "Right side bearing", kind: "number", unit: "%", min: 0, max: 400, optional: "as counters" },
      { key: "height", label: "Height", kind: "number", unit: "%", min: 10, max: 400, title: "Vertical counters and the space above and below" },
    ],
  },
  {
    kind: "smallcaps",
    group: "make",
    title: "Small capitals",
    menu: "Small capitals…",
    command: "style.smallCaps",
    makes: true,
    note: "Makes a.sc, b.sc and so on from the capitals, with the smcp and c2sc features. Existing small capitals are made again.",
    apply: "Make small capitals",
    fields: [
      { key: "height", label: "Height", kind: "number", unit: "units", min: 10, max: 4000, optional: "automatic", title: "Left empty, about the x-height" },
    ],
  },
  {
    kind: "subsuper",
    group: "make",
    title: "Superscripts and subscripts",
    menu: "Superscripts and subscripts…",
    command: "style.subSuper",
    makes: true,
    note: "Makes a smaller copy of each glyph (n.sups, n.subs), moves it up or down and adds it to the feature. Existing copies are made again.",
    apply: "Make copies",
    fields: [
      {
        key: "kind", label: "Kind", kind: "choice", options: [
          { value: "sups", label: "Superscript (sups)" },
          { value: "subs", label: "Subscript (subs)" },
          { value: "sinf", label: "Scientific inferior (sinf)" },
        ],
      },
      { key: "size", label: "Size", kind: "number", unit: "%", min: 20, max: 100, optional: "from Font info", title: "Left empty, the OS/2 size in Font info" },
      { key: "offset", label: "Move up", kind: "number", unit: "units", min: -4000, max: 4000, optional: "from Font info", title: "Negative moves down. Left empty, the OS/2 offset in Font info" },
      { key: "stems", label: "Stems", kind: "number", unit: "%", min: 10, max: 200, optional: "automatic", title: "Stem thickness compared with the original; left empty, a little heavier than the size" },
    ],
  },
  {
    kind: "outline",
    group: "effect",
    title: "Outline",
    menu: "Outline…",
    command: "style.outline",
    note: "Each glyph becomes hollow: a line of this thickness along its edges. Glyphs too thin for it are left as they are.",
    apply: "Outline",
    fields: [{ key: "width", label: "Thickness", kind: "number", unit: "units", min: 1, max: 1000 }],
  },
  {
    kind: "inline",
    group: "effect",
    title: "Inline",
    menu: "Inline…",
    command: "style.inline",
    note: "An outline, a gap, then a smaller filled glyph inside, like an engraved letter.",
    apply: "Inline",
    fields: [
      { key: "width", label: "Outline thickness", kind: "number", unit: "units", min: 1, max: 1000 },
      { key: "gap", label: "Gap", kind: "number", unit: "units", min: 1, max: 1000 },
    ],
  },
  {
    kind: "shadow",
    group: "effect",
    title: "Shadow",
    menu: "Shadow…",
    command: "style.shadow",
    note: "Each glyph is extended like a solid block, with its face kept as an outline on top. The advance width grows by the shadow's sideways part.",
    apply: "Add shadow",
    fields: [
      { key: "length", label: "Length", kind: "number", unit: "units", min: 1, max: 4000 },
      { key: "angle", label: "Direction", kind: "number", unit: "degrees", min: -360, max: 360, title: "Counter-clockwise from the right: -45 is down and to the right" },
      { key: "faceWidth", label: "Face outline", kind: "number", unit: "units", min: 0, max: 1000, title: "0 makes one solid silhouette" },
    ],
  },
];

export type StyleValues = Record<string, string | boolean>;

/** The form's starting values; the x-height dialog starts 5% above the font's x-height, effects in parts of the em. */
export function defaults(kind: StyleKind, xHeight: number, unitsPerEm = 1000): StyleValues {
  switch (kind) {
    case "weight":
      return { amount: "20", counters: "auto", removeOverlap: true };
    case "italic":
      return { angle: "12", serifs: "keep", singleStoreyA: true, fTail: true, setItalicAngle: true };
    case "oblique":
      return { angle: "12", setItalicAngle: true };
    case "condense":
      return { counterScale: "90", counterAdd: "0", sideBearingScale: "", sideBearingAdd: "", correctItalic: true };
    case "xheight":
      return { xHeight: String(Math.round(xHeight * 1.05)), updateFont: true };
    case "glyph":
      return { stemWidth: "100", stemHeight: "100", counters: "100", leftSideBearing: "", rightSideBearing: "", height: "100" };
    case "smallcaps":
      return { height: "" };
    case "subsuper":
      return { kind: "sups", size: "", offset: "", stems: "" };
    case "outline":
      return { width: String(Math.max(1, Math.round(unitsPerEm * 0.03))) };
    case "inline":
      return { width: String(Math.max(1, Math.round(unitsPerEm * 0.02))), gap: String(Math.max(1, Math.round(unitsPerEm * 0.02))) };
    case "shadow":
      return { length: String(Math.round(unitsPerEm * 0.08)), angle: "-45", faceWidth: String(Math.round(unitsPerEm * 0.02)) };
  }
}

/** The engine parameters, or the first problem to show. */
export function toParams(spec: StyleSpec, values: StyleValues): { params: Record<string, unknown>; problem: string | null } {
  const params: Record<string, unknown> = {};
  for (const f of spec.fields) {
    const v = values[f.key];
    if (f.kind === "bool") {
      params[f.key] = Boolean(v);
      continue;
    }
    if (f.kind === "choice") {
      params[f.key] = v;
      continue;
    }
    const text = String(v ?? "").trim().replace("\u2212", "-");
    if (text === "" && f.optional) continue;
    const n = Number(text);
    if (text === "" || !Number.isFinite(n)) return { params, problem: `${f.label}: write a number.` };
    if ((f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max))
      return { params, problem: `${f.label}: from ${f.min} to ${f.max}.` };
    params[f.key] = n;
  }
  if (spec.kind === "weight" && params.amount === 0) return { params, problem: "Stem change: 0 changes nothing." };
  if (spec.kind === "oblique" && params.angle === 0) return { params, problem: "Slant: 0 changes nothing." };
  return { params, problem: null };
}
