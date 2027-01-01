// Typed client for the engine sidecar, through the Rust bridge.

import type { CompositeReport } from "./composites";
import type { RenamedGlyph } from "./renamedGlyphs";
import type { Changes as GlyphInfoChanges, GlyphInfo } from "./glyphInfoForm";
import type { ProblemCheck } from "./problemChecks";
import type { ExportCheck, ExportOptions } from "./exportOptions";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export interface FontSummary {
  id: string;
  dirty: boolean;
  sourcePath: string | null;
  savePath: string | null;
  schemaVersion: number;
  path: string | null;
  fontName: string;
  familyName: string;
  fullName: string;
  weight: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  italicAngle: number;
  xHeight: number | null;
  capHeight: number | null;
  lineGap: number;
  isQuadratic: boolean;
  glyphCount: number;
  glyphOrder: string[];
  /** Only from font.open: glyphs that shared a name with an earlier glyph and were renamed to keep names unique. */
  renamedGlyphs?: RenamedGlyph[];
}

export interface GlyphCell {
  name: string;
  unicode: number | null;
  width: number;
  hasComponents: boolean;
  /** Mark colour, #rrggbb, or null. */
  color: string | null;
  svgPath?: string;
}

export interface RenamedPair {
  from: string;
  to: string;
}

/** Edit → Select by: mark colour, name pattern, or what the glyph holds (see glyph.select). */
export type SelectKind = "color" | "name" | "empty" | "changed" | "components" | "outlines" | "both" | "defined" | "unhinted";

/** M19.6: an anchor position in one glyph. */
export interface AnchorSpot {
  glyph: string;
  x: number;
  y: number;
  kind?: "base" | "basemark" | "ligature";
}

export interface AnchorClassPairs {
  anchorClass: string;
  bases: AnchorSpot[];
  marks: AnchorSpot[];
}

export interface LigatureEntry {
  glyph: string;
  components: string[];
  lookup: string;
  features: string[];
}

export interface GlyphGrid {
  fontId: string;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  glyphs: GlyphCell[];
}

export interface OutlinePoint {
  x: number;
  y: number;
  /** On-curve points only; off-curve (handle) points have no type. */
  type?: "move" | "line" | "curve" | "qcurve";
  smooth?: boolean;
  /** Width tool: the stroke width at this on-curve point, font units. */
  w?: number;
  /** Two rounded corners meet at this on-curve point, their side used up: both can still be re-rounded. */
  cornerJoin?: boolean;
  /** A rounded corner's curve starts at this on-curve point, so it stays re-editable whatever its sides are. */
  roundStart?: boolean;
  /** The deepest point of an ink trap: its size and depth, so it stays re-editable. */
  trap?: [number, number];
  /** Path → Name point: the user's name for the point (one word), kept in the font file. */
  name?: string;
}

export interface Contour {
  closed: boolean;
  points: OutlinePoint[];
  /** A closed contour drawn as a stroke skeleton (Shape/Stroke mode): stroked, not filled; left out of exports. */
  stroke?: boolean;
  /** Path → Name contour: the user's name for the contour (one word), kept in the font file. */
  name?: string;
  /** Element → Group: the group the contour belongs to (one word, e.g. "Group1"); contours sharing it move as one. */
  group?: string;
  /** Objects panel: hidden in the editor (not drawn, not picked); still exported. */
  hidden?: boolean;
  /** Objects panel: locked in the editor (drawn, but not picked or changed). */
  locked?: boolean;
}

/** How loosely Find / Replace matches a shape: tolerance in font units; mirrored, rotated, scaled copies too. */
export interface ShapeMatch {
  tolerance?: number;
  flips?: boolean;
  rotate?: boolean;
  scale?: boolean;
  /** Only these glyphs; every glyph when left out. */
  names?: string[];
}

/** A glyph before and after a distortion, for the dialog's preview (components drawn in as outlines). */
export interface DistortPreview {
  name: string;
  width: number;
  before: Contour[];
  after: Contour[];
}

export interface DistortResult {
  glyphs: string[];
  /** Glyphs whose components became outlines (components cannot bend). */
  components: string[];
  preview: DistortPreview[];
  history?: History;
}

/** A font installed on this computer; index is its place in a collection file, else null. */
export interface SystemFont {
  path: string;
  index: number | null;
  family: string;
  style: string;
  name: string;
}

export interface InsertTextOptions {
  text: string;
  source: { fontId: string } | { path: string; index: number | null };
  size?: number;
  x: number;
  y: number;
  tracking: number;
  lineGap?: number;
  kerning: boolean;
  replace: boolean;
  width: "keep" | "fit";
}

export interface History {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

/** Pathfinder and clean-up operations of glyph.pathOp. */
/** One kerning pair of a pair subtable. */
export interface KernPair {
  left: string;
  right: string;
  value: number;
  subtable: string;
  leftUnicode: number | null;
  rightUnicode: number | null;
  /** False when an earlier subtable also covers the pair, so this value never applies. */
  active: boolean;
  /** The right glyph no longer exists. */
  missing: boolean;
  /** Both glyphs are in groups: the pair is an exception to the group kerning. */
  exception?: boolean;
  /** A row for kerning between groups ("@T" "@O"), not a glyph pair. */
  group?: boolean;
}

export interface KernGroup {
  name: string;
  glyphs: string[];
}

export interface KernGroups {
  subtable: string | null;
  left: KernGroup[];
  right: KernGroup[];
  pairs: { left: string; right: string; value: number }[];
  otherClassSubtables: number;
}

/** A colour layer: a glyph of its own drawn in one palette colour (null: the text colour). */
/** A gradient across a colour layer (COLR version 1 and SVG): points in font units, stops from start to end. */
export type LayerPaint = { stops: { offset: number; color: number | null }[] } & (
  | { type: "linear"; start: [number, number]; end: [number, number] }
  | { type: "radial"; center: [number, number]; radius: number }
);

/** How colour glyphs go into an exported font; auto is COLR version 1 when a layer has a gradient, else version 0. */
export type ColorFormat = "auto" | "colr0" | "colr1" | "none";

/** What an export wrote for colour glyphs. */
export interface ColorExport {
  colorGlyphs: number;
  palettes: number;
  colors: number;
  format: "colr0" | "colr1" | null;
  svg: boolean;
  gradients: number;
  /** Where the format chosen loses something. */
  warnings: string[];
  /** Where the colour will show. */
  notes: string[];
}

export interface ColorLayer {
  glyph: string;
  color: number | null;
  /** A gradient instead of the flat colour. */
  paint?: LayerPaint;
  /** The layer glyph is gone from the font. */
  missing: boolean;
}

/** Palettes (#RRGGBBAA, all the same length) and each colour glyph's layers, bottom to top (M16.2). */
export interface ColorInfo {
  palettes: string[][];
  layers: Record<string, ColorLayer[]>;
  colorGlyphs: string[];
}

export interface MetricsKeys {
  /** glyph → its keys, such as { left: "=n", right: "=|o" }. */
  keys: Record<string, { left?: string; right?: string }>;
  /** Sides that no longer match their key; side "width" is an accented glyph whose width differs from its base. */
  stale: { glyph: string; side: "left" | "right" | "width"; current: number; expected: number; base?: string }[];
  broken: { glyph: string; side: string; key: string; error: string }[];
}

export interface FamilyAxis {
  tag: string;
  name: string;
  minimum: number;
  default: number;
  maximum: number;
}

export interface FamilyMaster {
  /** The open font, or null when the master's file is not open. */
  fontId: string | null;
  name: string;
  location: Record<string, number>;
  path: string | null;
  isDefault: boolean;
  dirty: boolean;
}

export interface Family {
  id: string;
  path: string | null;
  familyName: string;
  axes: FamilyAxis[];
  masters: FamilyMaster[];
  instances: { name: string; location: Record<string, number> }[];
  defaultFontId: string | null;
}

export interface CompatIssue {
  glyph: string | null;
  kind: "missing" | "extra" | "contourCount" | "pointStructure" | "contourOrder" | "startPoint" | "direction" | "components" | "anchors" | "kerningGroups";
  message: string;
  fixable: boolean;
}

export interface CompatReport {
  familyId: string;
  defaultFontId: string;
  masters: { fontId: string; name: string; issues: CompatIssue[]; fixable: number; glyphs: number }[];
  /** Glyph → the masters it does not interpolate with. */
  incompatible: Record<string, string[]>;
  notOpen: string[];
  compatible: boolean;
  fixed?: Record<string, string[]>;
}

export interface KernSuggestion {
  left: string;
  right: string;
  current: number;
  value: number;
  group: boolean;
}

export interface GroupSuggestion {
  name: string;
  glyphs: string[];
  /** The existing group these glyphs would join, or null for a new group. */
  joins: string | null;
  reason: string;
}

export interface KerningList {
  pairs: KernPair[];
  total: number;
  truncated: boolean;
  classSubtables: { subtable: string; leftClasses: number; rightClasses: number }[];
}

/** A recovery copy of a font that wasn't saved, kept by autosave in the app's data folder. */
export interface RecoveryCopy {
  key: string;
  familyName: string;
  glyphCount: number;
  savePath: string | null;
  sourcePath: string | null;
  /** Seconds since 1970. */
  savedAt: number;
}

export type GlyphBackground = { path: string; x: number; y: number; height: number; opacity: number; threshold: number };
export type GlyphComponent = { glyph: string; transform: number[] };
export type GlyphAnchor = { name: string; type: string; x: number; y: number };
export type StrokeJoin = "round" | "miter" | "bevel";
export type PathOp =
  | "unite" | "minusFront" | "intersect" | "exclude"
  | "removeOverlap" | "addExtrema" | "simplify" | "correctDirection" | "reverse" | "round"
  | "addInflections" | "roundHundredths" | "cluster" | "cleanup";
/** Simplify's choices (Simplify more…) and Cluster's distances; see glyph.pathOp. */
export interface PathOpOptions {
  error?: number;
  flags?: string[];
  lineLengthMax?: number;
  within?: number;
  max?: number;
}

/** An endless guideline through (x, y) at `angle` degrees (0 horizontal, 90 vertical). */
export interface Guide {
  x: number;
  y: number;
  angle: number;
}
export type GuideScope = "glyph" | "font";

export interface GlyphData {
  name: string;
  unicode: number | null;
  width: number;
  leftSideBearing: number | null;
  rightSideBearing: number | null;
  bbox: [number, number, number, number] | null;
  layer: string;
  contours: Contour[];
  otherLayers: Record<string, Contour[]>;
  componentContours: Contour[];
  /** The contours of each component, in the order of `components`. */
  componentParts: Contour[][];
  /** The image behind the glyph for tracing; file is where it was found now, null when it is missing. */
  background: (GlyphBackground & { file: string | null }) | null;
  components: GlyphComponent[];
  anchors: GlyphAnchor[];
  guides: Record<GuideScope, Guide[]>;
  /** PostScript stem hints and the size of the TrueType instructions. */
  hints: GlyphHints;
  history: History;
}

/** Stem hints as [start, width] in font units: h are horizontal stems (a y range), v vertical ones (an x range).
 * A width of -20 or -21 marks a ghost hint at a top or bottom edge. */
/** One glyph grid-fitted by FreeType (M20.3): pixel coverage rows (hex, top down) and the fitted outline in pixels. */
export interface GridFitGlyph {
  name: string;
  missing?: boolean;
  advance?: number;
  linearAdvance?: number;
  bitmap?: { left: number; top: number; width: number; rows: string[] };
  outline?: { points: [number, number, 0 | 1 | 2][] }[];
}
export interface HintedWidths {
  sizes: number[];
  glyphs: { name: string; widths: { ppem: number; hinted: number; unhinted: number }[] }[];
}
export interface Histogram { kind: string; glyphs: number; hintedForCount: number; values: [number, number][]; most: number | null }

/** TrueType instruction tables (M20.2): fpgm and prep as instruction text, null when the font has none. */
export interface MathGlyph {
  name: string;
  italicCorrection: number | null;
  topAccent: number | null;
  extendedShape: boolean;
  verticalVariants: string[];
  horizontalVariants: string[];
  verticalParts: { glyph: string; extender: boolean; start: number; end: number; advance: number }[];
  horizontalParts: { glyph: string; extender: boolean; start: number; end: number; advance: number }[];
  verticalPartsItalic: number;
  horizontalPartsItalic: number;
  kern: Partial<Record<"topRight" | "topLeft" | "bottomRight" | "bottomLeft", [number, number][]>>;
}
export interface MathInfo { exists: boolean; constants: Record<string, number>; percent: string[]; glyphs: MathGlyph[] }
export interface BaselineAxis { tags: string[]; scripts: { script: string; default: string; positions: Record<string, number> }[] }
export interface Baselines { horizontal: BaselineAxis | null; vertical: BaselineAxis | null; knownTags: string[] }
export type JstfLists = Record<"enableShrink" | "disableShrink" | "maxShrink" | "enableExtend" | "disableExtend" | "maxExtend", string[]>;
export interface JstfScript { script: string; extenders: string[]; langs: { lang: string; priorities: JstfLists[] }[] }
export interface Justification { scripts: JstfScript[]; lookups: string[] }

export interface VMetrics { enabled: boolean; lineGap: number; unitsPerEm: number; commonAdvance: number; distinctAdvances: number; advances?: Record<string, number> }
export interface VKerning {
  pairs: { top: string; bottom: string; value: number; subtable: string }[];
  total: number;
  truncated: boolean;
  classes: { subtable: string; left: string[][]; right: string[][]; offsets: number[] }[];
  lookups: string[];
  enabled: boolean;
}

export interface InstrTables {
  fpgm: string | null;
  prep: string | null;
  cvt: number[] | null;
  maxp: Record<"zones" | "twilightPoints" | "storage" | "stackDepth" | "functionDefs" | "instructionDefs", number>;
  quadratic: boolean;
  instructedGlyphs: number;
}

export interface GlyphHints {
  h: [number, number][];
  v: [number, number][];
  /** Diagonal stems: a point on each edge and the unit vector along them, [lx, ly, rx, ry, ux, uy]. */
  d: [number, number, number, number, number, number][];
  /** Hinted by hand (Don't autohint): AutoHint leaves this glyph alone. */
  manual: boolean;
  instructions: number;
}

/** What an Element → Style command did: the glyphs it changed and those FontForge could not change. */
export interface StyleReport {
  /** Glyphs changed in place; the commands that make new glyphs report `created` instead. */
  changed?: number;
  created?: string[];
  glyphs: string[];
  skipped?: string[];
  history: History;
}

export interface HintReport {
  glyphs: number;
  changed: string[];
  /** AutoHint: glyphs marked Don't autohint, left as they were. */
  skipped?: string[];
  hinted: number;
  instructed: number;
  history: History;
}

/** The PostScript Private dictionary keys BilicFont edits: blue zones as [bottom, top, ...], stem widths. */
/** Font Info (M17.7): every field of fontInfo.get. Numbers are font units unless noted. */
export interface FontInfo {
  fontName: string; familyName: string; fullName: string; weight: string; version: string;
  sfntRevision: number | null; copyright: string; baseFilename: string | null;
  unitsPerEm: number; ascent: number; descent: number; italicAngle: number;
  underlinePosition: number; underlineHeight: number; hasVerticalMetrics: boolean;
  os2Version: number; weightClass: number; widthClass: number; embedding: number; vendor: string; styleMap: number;
  useTypoMetrics: boolean; weightWidthSlopeOnly: boolean; familyClass: number;
  winAscent: number; winAscentIsOffset: boolean; winDescent: number; winDescentIsOffset: boolean;
  typoAscent: number; typoAscentIsOffset: boolean; typoDescent: number; typoDescentIsOffset: boolean; typoLineGap: number;
  hheaAscent: number; hheaAscentIsOffset: boolean; hheaDescent: number; hheaDescentIsOffset: boolean; hheaLineGap: number;
  capHeight: number; xHeight: number;
  subscriptXSize: number; subscriptYSize: number; subscriptXOffset: number; subscriptYOffset: number;
  superscriptXSize: number; superscriptYSize: number; superscriptXOffset: number; superscriptYOffset: number;
  strikeoutSize: number; strikeoutPosition: number;
  panose: number[];
  comment: string; fontlog: string;
  sfntNames: SfntName[];
  // Stage 2 (M17.8)
  uniqueID: number; xuid: string | null;
  woffMajor: number | null; woffMinor: number | null; woffMetadata: string | null;
  gasp: { version: number; ranges: GaspRange[] };
  sizeFeature: SizeFeature | null;
  styleSetNames: StyleSetName[];
  markClasses: MarkClass[];
  /** null: worked out from the font's characters when it is exported. */
  os2Ranges: Os2Ranges | null;
  /** Read only. */
  created: string | null; isQuadratic: boolean; nameIds: string[]; derivedNameIds: string[]; languages: string[];
  autoOs2Ranges: Os2Ranges; unicodeRangeNames: string[]; codePageNames: Record<string, string>;
  gaspFlags: string[]; styleSetTags: string[]; layers: FontLayer[];
}
export interface SfntName { language: string; id: string; value: string }
export interface GaspRange { ppem: number; flags: string[] }
export interface SizeFeature { designSize: number; low: number; high: number; styleId: number; names: { language: string; value: string }[] }
export interface StyleSetName { language: string; tag: string; value: string }
export interface MarkClass { name: string; glyphs: string[] }
/** Bit numbers: Unicode ranges 0–127, code pages 0–63. */
export interface Os2Ranges { unicode: number[]; codePages: number[] }
export interface FontLayer { name: string; background: boolean; builtIn: boolean }
export type ProofKind = "glyphs" | "waterfall" | "text";
export type PageSize = "a4" | "letter" | "a5" | "legal";
/** File > Import outlines: where a file goes (glyph), or why it cannot (why). */
export interface ImportFile { path: string; glyph?: string; unicode?: number | null; create?: boolean; why?: string }
/** Element > Merge fonts. */
export interface MergeResult {
  added: string[]; replaced: string[]; kept: string[]; unicodeDropped: string[]; kerningPairs: number; scaled: boolean;
  history: History;
}
/** Element > Compare fonts: lists stop at 500 entries, counts are complete. */
export interface CompareResult {
  onlyHere: string[]; onlyThere: string[]; differ: { name: string; what: string[] }[];
  counts: { onlyHere: number; onlyThere: number; differ: number; same: number };
  info: { field: string; here: unknown; there: unknown }[];
  scaled: boolean;
  kerning?: {
    onlyHere: { left: string; right: string; here: number }[];
    onlyThere: { left: string; right: string; there: number }[];
    differ: { left: string; right: string; here: number; there: number }[];
    counts: { onlyHere: number; onlyThere: number; differ: number; same: number };
  };
}
export type FontInfoChanges = Partial<Omit<FontInfo, "created" | "isQuadratic" | "nameIds" | "derivedNameIds" | "languages"
  | "autoOs2Ranges" | "unicodeRangeNames" | "codePageNames" | "gaspFlags" | "styleSetTags" | "layers">>;

export interface PrivateDict {
  BlueValues: number[];
  OtherBlues: number[];
  FamilyBlues: number[];
  FamilyOtherBlues: number[];
  StdHW: number[];
  StdVW: number[];
  StemSnapH: number[];
  StemSnapV: number[];
  BlueScale: number | null;
  BlueShift: number | null;
  BlueFuzz: number | null;
}

/** A CMap file (cid.readCMap): which codes map to which CIDs of a character collection. */
export interface CMapInfo {
  name: string;
  registry: string;
  ordering: string;
  supplement: number;
  vertical: boolean;
  unicode: boolean;
  codes: number;
  cids: number;
  maxCid: number;
}
/** How a Convert or Flatten by CMap places the glyphs: those the CMap maps, and those it doesn't (kept). */
export interface CMapReport {
  cmap: CMapInfo;
  mapped: number;
  unmapped: number;
  unmappedNames: string[];
  /** Flatten: the CMap is for another collection than the font's ("Adobe-Japan1"). */
  rosMismatch?: string;
}

/** A CID-keyed font's character collection (ROS) and subfonts; isCid false for an ordinary font. */
export type CidInfo =
  | { isCid: false }
  | {
      isCid: true;
      registry: string;
      ordering: string;
      supplement: number;
      subfonts: { index: number; name: string; glyphs: number }[];
      current: number;
    };

export interface LayerInfo {
  name: string;
  background: boolean;
  quadratic: boolean;
}

export interface HistoryStep {
  label: string;
  glyphs: string[];
  history: History;
}

export interface Spacing {
  name: string;
  width: number;
  leftSideBearing: number | null;
  rightSideBearing: number | null;
}

export interface PreviewGlyph {
  name: string | null;
  unicode: number | null;
  x: number;
  width: number;
  kern: number;
  /** Where the kerning comes from: a glyph pair, the groups, or nothing. */
  kernSource?: "pair" | "group" | null;
  missing: boolean;
  leftSideBearing?: number | null;
  rightSideBearing?: number | null;
}

export interface Preview {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  lines: { glyphs: PreviewGlyph[]; width: number }[];
  paths: Record<string, string>;
  /** Palettes, and the layers of the colour glyphs in the text (their outlines are in `paths`). */
  colors?: { palettes: string[][]; layers: Record<string, { glyph: string; color: number | null; paint?: LayerPaint }[]> };
}

export interface Lookup {
  name: string;
  table: "GSUB" | "GPOS";
  type: string;
  features: { tag: string; scripts: { script: string; languages: string[] }[] }[];
  subtables: { name: string; kerningClass: boolean }[];
}

export interface FontIssue {
  code: string;
  level: "error" | "warning" | "info";
  message: string;
  glyphs?: string[];
  /** Kerning pairs the issue is about, "left right". */
  pairs?: string[];
}

export interface ValidationReport {
  glyphs: { name: string; problems: string[] }[];
  counts: Record<string, number>;
  font: FontIssue[];
  labels: Record<string, string>;
  fixes: Record<string, string>;
  limits: Record<string, number>;
}

export interface MetricsChange {
  unitsPerEm?: number;
  ascent?: number;
  descent?: number;
  xHeight?: number;
  capHeight?: number;
  italicAngle?: number;
  lineGap?: number;
}

export interface SpecField {
  path: string;
  label: string;
  group: string;
  min: number;
  max: number;
  step?: number;
}

export type Recipe = Record<string, unknown> & { parts?: Record<string, unknown>[]; unicode?: number; class?: string; shape?: string };

export interface DesignKit {
  enabled: boolean;
  archetype?: string;
  spec?: Record<string, unknown>;
  vars?: Record<string, number>;
  fields: SpecField[];
  archetypes: string[];
  recipes?: Record<string, Recipe>;
  parts?: Record<string, unknown>;
  locked?: string[];
  order?: string[];
  history?: History;
}

export interface DesignResult {
  built: string[];
  created: string[];
  errors: { glyph: string; message: string }[];
  designkit: DesignKit;
}

export interface QAIssue {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
}

export interface QAReport {
  score: number;
  source: string;
  expected: Record<string, number>;
  counts: Record<string, number>;
  glyphs: { name: string; score: number; issues: QAIssue[]; measure: Record<string, unknown> }[];
}

export interface ProofSheet {
  png: string;
  width: number;
  height: number;
  sections: { name: string; text: string; y0: number; y1: number }[];
  missing: string[];
}

export interface PartInfo {
  name: string;
  doc: string;
  params: Record<string, { default: unknown; required: boolean; doc: string; choices?: string[] }>;
}

export interface EngineInfo {
  engineVersion: string;
  fontforgeVersion: string;
  commands: string[];
}

export type AgentRole = "user" | "orchestrator" | "designer" | "critic" | "system";

export interface GlyphDiff {
  name: string;
  before: { d: string; width: number } | null;
  after: { d: string; width: number } | null;
}

/** One entry of the AI designer's transcript. Which fields are set depends on `kind`. */
export interface AgentItem {
  id: string;
  role: AgentRole;
  kind: "text" | "tool" | "handoff" | "stage" | "approval" | "error" | "notice";
  text?: string;
  streaming?: boolean;
  code?: string;
  // tool
  name?: string;
  input?: string;
  ok?: boolean | null;
  detail?: string;
  // stage
  stage?: string;
  label?: string;
  // approval
  stageLabel?: string;
  summary?: string;
  status?: "pending" | "approved" | "revise" | "discarded";
  locks?: boolean;
  changedNames?: string[];
  diffs?: GlyphDiff[];
  more?: number;
  specChanges?: { key: string; before: unknown; after: unknown }[];
  qa?: { score: number; counts: Record<string, number> } | null;
  metrics?: { ascent: number; descent: number; em: number };
  beforeProof?: string | null;
  afterProof?: string | null;
  note?: string | null;
  locked?: string[];
}

export interface AgentConversation {
  fontId: string;
  state: "idle" | "running" | "awaiting" | "error";
  stage: string | null;
  usage: Partial<Record<"input" | "output" | "cacheRead" | "cacheWrite", number>>;
  designRounds: number;
  model: string | null;
  pendingApproval: string | null;
}

export interface AgentStatus {
  model: string;
  effort: string;
  models: { id: string; label: string }[];
  efforts: string[];
  hasKey: boolean;
  keySource: string | null;
  sdk: boolean;
  scripted: boolean;
  stages: { id: string; label: string; locks: boolean }[];
}

export interface McpStatus {
  enabled: boolean;
  running: boolean;
  error: string | null;
  port: number;
  url: string;
  token: string;
  stdio: { command: string; args: string[]; env: Record<string, string> };
  settingsFile: string;
}

/** Who caused an event: the app itself, an AI app connected over MCP, or the in-app AI designer. */
interface Origin {
  origin?: "app" | "mcp" | "ai";
  client?: string;
}

export type EngineEvent = Origin &
  (
    | { type: "engine.ready" }
    | { type: "font.opened"; fontId: string }
    | {
        type: "font.changed";
        fontId: string;
        dirty: boolean;
        fields?: string[];
        glyphs?: string[];
        reload?: boolean;
        history?: History;
      }
    | { type: "font.saved"; fontId: string; path: string }
    | { type: "font.exported"; fontId: string; path: string }
    | { type: "font.closed"; fontId: string }
    | { type: "family.changed"; familyId: string }
    | { type: "mcp.connected" }
    | { type: "mcp.activity"; tool: string; ok: boolean }
    | { type: "mcp.status"; running: boolean }
    | { type: "agent.item"; fontId: string; item: AgentItem }
    | { type: "agent.delta"; fontId: string; itemId: string; text: string }
    | { type: "agent.itemUpdate"; fontId: string; itemId: string; changes: Partial<AgentItem> }
    | { type: "agent.state"; fontId: string; conversation: AgentConversation }
  );

export class EngineError extends Error {
  constructor(public code: string, message: string, public data: unknown = null) {
    super(message);
  }
}

async function call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  try {
    return await invoke<T>("engine_call", { method, params });
  } catch (err) {
    const e = err as { code?: string; message?: string; data?: unknown } | string;
    if (typeof e === "string") throw new EngineError("bridge_error", e);
    throw new EngineError(e.code ?? "unknown", e.message ?? String(err), e.data ?? null);
  }
}

export const engine = {
  info: () => call<EngineInfo>("engine.info"),
  newFont: (familyName?: string) => call<FontSummary>("font.new", { familyName }),
  open: (path: string) => call<FontSummary>("font.open", { path }),
  fontInfo: (fontId: string) => call<FontSummary>("font.info", { fontId }),
  /** The grid cells; without outlines (no svgPath) the whole list takes a few milliseconds even for large fonts. */
  glyphs: (fontId: string, names?: string[], outlines = true) =>
    call<GlyphGrid>("font.glyphs", { fontId, names, ...(outlines ? {} : { outlines: false }) }),
  layers: (fontId: string) => call<LayerInfo[]>("font.layers", { fontId }),
  copyLayer: (fontId: string, source: string, target: string, glyphs: string[] | undefined, mode: "replace" | "add") =>
    call<{ changed: string[]; history: History }>("glyphs.copyLayer", { fontId, source, target, mode, ...(glyphs ? { glyphs } : {}) }),
  clearLayer: (fontId: string, layer: string, glyphs: string[] | undefined) =>
    call<{ changed: string[]; history: History }>("glyphs.clearLayer", { fontId, layer, ...(glyphs ? { glyphs } : {}) }),
  compareLayers: (fontId: string, a: string, b: string, glyphs: string[] | undefined, tolerance: number) =>
    call<{ differ: { glyph: string; why: string }[]; same: number; compared: number }>("glyphs.compareLayers", { fontId, a, b, tolerance, ...(glyphs ? { glyphs } : {}) }),
  glyph: (fontId: string, name: string, layer?: string) => call<GlyphData>("glyph.get", { fontId, name, layer }),
  setOutline: (fontId: string, name: string, contours: Contour[], opts: { layer?: string; width?: number; label?: string } = {}) =>
    call<GlyphData>("glyph.setOutline", { fontId, name, contours, ...opts }),
  setWidth: (fontId: string, name: string, width: number) => call<GlyphData>("glyph.setWidth", { fontId, name, width }),
  pathOp: (fontId: string, name: string, op: PathOp, opts: { contours?: number[]; layer?: string; options?: PathOpOptions } = {}) =>
    call<GlyphData & { resultContours: number[]; changed: boolean }>("glyph.pathOp", { fontId, name, op, ...opts }),
  glyphsPathOp: (fontId: string, glyphs: string[] | undefined, op: PathOp, options?: PathOpOptions) =>
    call<{ changed: string[]; history: History }>("glyphs.pathOp", { fontId, op, ...(glyphs ? { glyphs } : {}), ...(options ? { options } : {}) }),
  setGuides: (fontId: string, name: string, scope: GuideScope, guides: Guide[]) =>
    call<GlyphData>("guides.set", { fontId, name, scope, guides }),
  svgToContours: (svg: string, quadratic: boolean) => call<{ contours: Contour[] }>("svg.toContours", { svg, quadratic }),
  knife: (fontId: string, name: string, path: [number, number][], layer?: string) =>
    call<GlyphData & { changed: boolean; resultContours: number[] }>("glyph.knife", { fontId, name, path, layer }),
  brush: (fontId: string, name: string, stroke: Contour, width: number, merge: boolean, layer?: string) =>
    call<GlyphData & { changed: boolean; resultContours: number[] }>("glyph.brush", { fontId, name, stroke, width, merge, layer }),
  shapeRegions: (fontId: string, name: string, contours: number[], layer?: string) =>
    call<{ regions: { contours: Contour[] }[] }>("shapes.regions", { fontId, name, contours, layer }),
  buildShapes: (fontId: string, name: string, contours: number[], merge: number[], remove: number[], layer?: string) =>
    call<GlyphData & { changed: boolean; resultContours: number[] }>("shapes.build", { fontId, name, contours, merge, remove, layer }),
  offset: (fontId: string, name: string, distance: number, join: StrokeJoin, contours?: number[], layer?: string) =>
    call<GlyphData & { changed: boolean; resultContours: number[] }>("glyph.offset", { fontId, name, distance, join, contours, layer }),
  outlineStroke: (
    fontId: string, name: string, width: number, join: StrokeJoin, contours?: number[], layer?: string,
    pen?: { cap?: string; nib?: string; angle?: number; ratio?: number },
  ) =>
    call<GlyphData & { changed: boolean; resultContours: number[] }>("glyph.outlineStroke", { fontId, name, width, join, contours, layer, ...pen }),
  /** The outline a stroke would give, without changing the glyph (the live stroke preview). */
  /** The editor's stroke pen, for the overview's pictures of stroked paths; returns the glyphs to redraw, per font. */
  setStrokePen: (pen: { width: number; cap: string; join: string; nib: string; angle: number; ratio: number }) =>
    call<{ changed: Record<string, string[]> }>("view.setStrokePen", pen),
  strokeOutline: (contours: Contour[], width: number, pen: { cap: string; join: string; nib: string; angle: number; ratio: number }, quadratic = false) =>
    call<{ contours: Contour[] }>("stroke.outline", { contours, width, ...pen, quadratic }),
  setBackground: (fontId: string, name: string, background: GlyphBackground | null) =>
    call<GlyphData>("glyph.setBackground", { fontId, name, background }),
  readImage: (path: string) => call<{ dataUrl: string; name: string }>("image.read", { path }),
  setComponents: (fontId: string, name: string, components: GlyphComponent[]) =>
    call<GlyphData>("glyph.setComponents", { fontId, name, components }),
  addComponent: (fontId: string, name: string, glyph: string) =>
    call<GlyphData & { attachedTo: string | null }>("glyph.addComponent", { fontId, name, glyph }),
  decompose: (fontId: string, name: string, components?: number[]) =>
    call<GlyphData>("glyph.decompose", { fontId, name, components }),
  setAnchors: (fontId: string, name: string, anchors: GlyphAnchor[]) =>
    call<GlyphData>("glyph.setAnchors", { fontId, name, anchors }),
  erase: (fontId: string, name: string, path: [number, number][], width: number, layer?: string) =>
    call<GlyphData & { changed: boolean; resultContours: number[] }>("glyph.erase", { fontId, name, path, width, layer }),
  createGlyph: (fontId: string, name: string, unicode?: number | null) =>
    call<{ name: string; history: History }>("glyph.create", { fontId, name, unicode: unicode ?? undefined }),
  renameGlyph: (fontId: string, name: string, newName: string) =>
    call<{ name: string; changed: boolean; history: History }>("glyph.rename", { fontId, name, newName }),
  /** Glyph → Rename many: prefix + name (find → replace) + suffix for each glyph; one undo step. */
  massRename: (fontId: string, names: string[], o: { prefix: string; suffix: string; find: string; replace: string; detach: boolean }) =>
    call<{ renamed: RenamedPair[]; detached?: string[]; history: History }>("glyph.massRename", { fontId, names, ...o }),
  /** Glyph → Name by Unicode: standard (AGL) or uniXXXX names for the glyphs (all without names); one undo step. */
  applyNamelist: (fontId: string, namelist: "agl" | "uni", names?: string[]) =>
    call<{ renamed: RenamedPair[]; history: History }>("glyph.applyNamelist", names ? { fontId, namelist, names } : { fontId, namelist }),
  /** Glyph → Detach Unicode: the glyphs lose their Unicode values; one undo step. */
  detachUnicode: (fontId: string, names: string[]) =>
    call<{ detached: string[]; history: History }>("glyph.detachUnicode", { fontId, names }),
  setUnicode: (fontId: string, name: string, unicode: number | null, takeOver = false) =>
    call<{ name: string; unicode: number | null; changed: boolean; history: History }>("glyph.setUnicode", {
      fontId, name, unicode: unicode ?? undefined, takeOver,
    }),
  duplicateGlyphs: (fontId: string, names: string[]) =>
    call<{ name: string; names: string[]; history: History }>("glyph.duplicate", { fontId, names }),
  setGlyphColor: (fontId: string, names: string[], color: string | null) =>
    call<{ changed: string[]; history: History }>("glyph.setColor", { fontId, names, color: color ?? undefined }),
  pasteOutline: (fontId: string, names: string[], contours: Contour[], replace = true) =>
    call<{ names: string[]; history: History }>("glyph.pasteOutline", { fontId, names, contours, replace }),
  deleteGlyphs: (fontId: string, names: string[], decompose = false) =>
    call<{ deleted: string[]; decomposed: string[]; history: History }>("glyph.delete", { fontId, names, decompose }),
  addGlyphs: (fontId: string, unicodes: number[]) =>
    call<{ added: string[]; composites: { built: string[]; noAnchor: string[] }; history: History }>("font.addGlyphs", { fontId, unicodes }),
  /** Accented letters built from their letter and accent glyphs as components, placed by anchors. */
  buildComposites: (fontId: string, names?: string[]) =>
    call<CompositeReport & { history: History }>("glyph.buildComposites", names ? { fontId, names } : { fontId }),
  history: (fontId: string) => call<History>("font.history", { fontId }),
  undo: (fontId: string) => call<HistoryStep>("font.undo", { fontId }),
  redo: (fontId: string) => call<HistoryStep>("font.redo", { fontId }),
  /** Edit → Find / Replace: the glyphs whose outline holds the shape (and how many times). */
  findShape: (fontId: string, contours: Contour[], opts: ShapeMatch) =>
    call<{ glyphs: string[]; matches: { glyph: string; count: number }[] }>("glyph.find", { fontId, contours, ...opts }),
  /** Edit → Find / Replace: the shape swapped for the replacement ([] deletes it) everywhere; one undo step. */
  replaceShapes: (fontId: string, contours: Contour[], replacement: Contour[], opts: ShapeMatch) =>
    call<{ glyphs: string[]; replaced: number; history: History }>("glyph.replaceShapes", { fontId, contours, replacement, ...opts }),
  /** Edit → Select: the glyphs that match, in font order; `within` limits the search to those glyphs. */
  selectGlyphs: (fontId: string, kind: SelectKind, value?: string, within?: string[]) =>
    call<{ glyphs: string[] }>("glyph.select", { fontId, kind, ...(value != null ? { value } : {}), ...(within ? { within } : {}) }),
  /** Element → Replace with reference: outline copies of these glyphs become components of them. */
  replaceWithReference: (fontId: string, names?: string[]) =>
    call<{ glyphs: string[]; history: History }>("glyph.replaceWithReference", names ? { fontId, names } : { fontId }),
  /** File → Revert to saved: read the font again from its file; one undo step. */
  revertFont: (fontId: string) => call<{ path: string; history: History }>("font.revert", { fontId }),
  /** File → Revert glyph: glyphs back as they are in the saved file; ones it lacks are skipped. */
  revertGlyphs: (fontId: string, names: string[]) =>
    call<{ reverted: string[]; skipped: string[]; history: History }>("glyph.revert", { fontId, names }),
  setInfo: (fontId: string, fields: { familyName?: string; fontName?: string; fullName?: string; weight?: string }) =>
    call<FontSummary>("font.setInfo", { fontId, ...fields }),
  save: (fontId: string, path?: string) => call<FontSummary>("font.save", { fontId, path }),
  exportCheck: (fontId: string, glyphNames: string = "keep") => call<ExportCheck>("font.exportCheck", { fontId, glyphNames }),
  exportFont: (fontId: string, path: string, opts: { autohint?: boolean; round?: boolean; colorFormat?: ColorFormat; svgGlyphs?: boolean } & Partial<ExportOptions> = {}) =>
    call<{ fontId: string; path: string; format: string; size: number | null; skippedSkeletons?: string[]; color?: ColorExport | null }>("font.export", { fontId, path, ...opts }),
  setMetrics: (fontId: string, change: MetricsChange) => call<FontSummary>("font.setMetrics", { fontId, ...change }),
  setSidebearings: (fontId: string, name: string, side: { left?: number; right?: number }) =>
    call<Spacing>("glyph.setSidebearings", { fontId, name, ...side }),
  kerning: (fontId: string, glyph?: string) => call<KerningList>("font.kerning", { fontId, glyph }),
  metricsKeys: (fontId: string) => call<MetricsKeys>("metrics.keys", { fontId }),
  colorInfo: (fontId: string) => call<ColorInfo>("color.info", { fontId }),
  // Hints menu: names left out means every glyph.
  autoHint: (fontId: string, names?: string[]) => call<HintReport>("hints.auto", names ? { fontId, names } : { fontId }),
  autoInstruct: (fontId: string, names?: string[]) => call<HintReport>("hints.autoInstruct", names ? { fontId, names } : { fontId }),
  clearHints: (fontId: string, names?: string[], directions?: ("h" | "v" | "d")[]) =>
    call<HintReport>("hints.clear", { fontId, ...(names ? { names } : {}), ...(directions ? { directions } : {}) }),
  /** Hints set by hand; only the kinds given change. The glyph is marked Don't autohint unless manual is false. */
  setHints: (fontId: string, name: string, hints: Partial<Pick<GlyphHints, "h" | "v" | "d" | "manual">>) =>
    call<HintReport & { hints: GlyphHints }>("hints.set", { fontId, name, ...hints }),
  setManualHints: (fontId: string, names: string[], manual: boolean) =>
    call<HintReport>("hints.setManual", { fontId, names, manual }),
  // TrueType instructions by hand (M20.2).
  getInstructions: (fontId: string, name: string) =>
    call<{ name: string; text: string | null; bytes: number; quadratic: boolean }>("instr.get", { fontId, name }),
  setInstructions: (fontId: string, name: string, text: string) =>
    call<HintReport & { bytes: number }>("instr.set", { fontId, name, text }),
  instrTables: (fontId: string) => call<InstrTables>("instr.tables", { fontId }),
  setInstrTables: (fontId: string, change: { fpgm?: string; prep?: string; cvt?: number[]; maxp?: Record<string, number>; remove?: ("fpgm" | "prep" | "cvt")[] }) =>
    call<InstrTables & { history: History }>("instr.setTables", { fontId, ...change }),
  gridFit: (fontId: string, names: string[], ppem: number, mode: "mono" | "gray" | "none") =>
    call<{ ppem: number; mode: string; unitsPerEm: number; hinting: "truetype" | "postscript"; glyphs: GridFitGlyph[] }>("hints.gridFit", { fontId, names, ppem, mode }),
  hintedWidths: (fontId: string, names: string[], mode: "mono" | "gray") =>
    call<HintedWidths>("hints.hintedWidths", { fontId, names, mode }),
  histogram: (fontId: string, kind: "hstem" | "vstem" | "blues", names?: string[]) =>
    call<Histogram>("hints.histogram", names ? { fontId, kind, names } : { fontId, kind }),
  mathInfo: (fontId: string) => call<MathInfo>("math.get", { fontId }),
  setMathInfo: (fontId: string, change: { constants?: Record<string, number>; glyphs?: (Partial<MathGlyph> & { name: string })[] }) =>
    call<MathInfo & { history: History }>("math.set", { fontId, ...change }),
  baselines: (fontId: string) => call<Baselines>("base.get", { fontId }),
  setBaselines: (fontId: string, change: { horizontal?: BaselineAxis; vertical?: BaselineAxis; remove?: ("horizontal" | "vertical")[] }) =>
    call<Baselines & { history: History }>("base.set", { fontId, ...change }),
  justification: (fontId: string) => call<Justification>("jstf.get", { fontId }),
  setJustification: (fontId: string, scripts: JstfScript[]) =>
    call<Justification & { history: History }>("jstf.set", { fontId, scripts }),
  vmetrics: (fontId: string, names?: string[]) => call<VMetrics>("vmetrics.get", names ? { fontId, names } : { fontId }),
  setVMetrics: (fontId: string, change: { enabled?: boolean; lineGap?: number }) =>
    call<VMetrics & { history: History }>("vmetrics.set", { fontId, ...change }),
  setVAdvance: (fontId: string, value: number, mode: "set" | "add" | "scale", names?: string[], lineGap?: number) =>
    call<VMetrics & { changed: number; history: History }>("vmetrics.setAdvance", {
      fontId, value, mode, ...(names ? { names } : {}), ...(lineGap !== undefined ? { lineGap } : {}),
    }),
  vkern: (fontId: string) => call<VKerning>("vkern.get", { fontId }),
  setVKern: (fontId: string, top: string, bottom: string, value: number) =>
    call<VKerning & { history: History }>("vkern.set", { fontId, top, bottom, value }),
  setVKernClasses: (fontId: string, top: string[][], bottom: string[][], offsets: number[][], subtable?: string) =>
    call<VKerning & { history: History }>("vkern.setClasses", subtable ? { fontId, top, bottom, offsets, subtable } : { fontId, top, bottom, offsets }),
  vkernFromHKern: (fontId: string, mode: "variants" | "same") =>
    call<VKerning & { copied: { pairs: number; classes: number }; history: History }>("vkern.fromHKern", { fontId, mode }),
  removeVKern: (fontId: string) => call<VKerning & { history: History }>("vkern.removeAll", { fontId }),
  removeInstrTables: (fontId: string) =>
    call<InstrTables & { changed: string[]; history: History }>("instr.removeTables", { fontId }),
  clearInstructions: (fontId: string, names?: string[]) =>
    call<HintReport>("hints.clearInstructions", names ? { fontId, names } : { fontId }),
  privateDict: (fontId: string) =>
    call<{ private: PrivateDict; quadratic: boolean; defaults: Record<"BlueScale" | "BlueShift" | "BlueFuzz", number> }>("hints.private", { fontId }),
  setPrivateDict: (fontId: string, values: Partial<PrivateDict>) =>
    call<{ private: PrivateDict; history: History }>("hints.setPrivate", { fontId, values }),
  /** Values guessed from the glyphs, for the dialog to show: the font is not changed. */
  guessPrivateDict: (fontId: string) => call<{ guess: Partial<PrivateDict> }>("hints.guessPrivate", { fontId }),
  // Element → Style (M17.1): command is one of the style.* commands; names left out means every glyph.
  style: (fontId: string, command: string, params: Record<string, unknown>, names?: string[]) =>
    call<StyleReport>(command, names ? { fontId, names, ...params } : { fontId, ...params }),
  // Font Info (M17.7)
  fullFontInfo: (fontId: string) => call<FontInfo>("fontInfo.get", { fontId }),
  setFullFontInfo: (fontId: string, changes: FontInfoChanges) =>
    call<FontInfo & { history: History }>("fontInfo.set", { fontId, changes }),
  // Element → Glyph info
  glyphInfo: (fontId: string, name: string) => call<GlyphInfo>("glyphInfo.get", { fontId, name }),
  setGlyphInfo: (fontId: string, name: string, changes: GlyphInfoChanges) =>
    call<GlyphInfo & { changed: boolean; history: History }>("glyphInfo.set", { fontId, name, ...changes }),
  // CID menu
  cidInfo: (fontId: string) => call<CidInfo>("cid.info", { fontId }),
  cidConvert: (fontId: string, registry: string, ordering: string, supplement: number) =>
    call<{ cid: CidInfo; history: History }>("cid.convert", { fontId, registry, ordering, supplement }),
  cidSetInfo: (fontId: string, registry: string, ordering: string, supplement: number) =>
    call<{ cid: CidInfo; history: History }>("cid.setInfo", { fontId, registry, ordering, supplement }),
  cidSelectSubfont: (fontId: string, index: number) => call<{ cid: CidInfo; history: History }>("cid.selectSubfont", { fontId, index }),
  cidAddSubfont: (fontId: string) => call<{ cid: CidInfo; history: History }>("cid.addSubfont", { fontId }),
  cidRemoveSubfont: (fontId: string, index: number) => call<{ cid: CidInfo; history: History }>("cid.removeSubfont", { fontId, index }),
  cidFlatten: (fontId: string) => call<{ cid: CidInfo; history: History }>("cid.flatten", { fontId }),
  cidReadCMap: (path: string) => call<CMapInfo>("cid.readCMap", { path }),
  cidByCMapPreview: (fontId: string, mode: "convert" | "flatten", path: string) =>
    call<CMapReport & { dryRun: true }>(mode === "convert" ? "cid.convertByCMap" : "cid.flattenByCMap", { fontId, path, dryRun: true }),
  cidByCMap: (fontId: string, mode: "convert" | "flatten", path: string) =>
    call<CMapReport & { cid: CidInfo; history: History }>(mode === "convert" ? "cid.convertByCMap" : "cid.flattenByCMap", { fontId, path }),
  setPalettes: (fontId: string, palettes: string[][]) => call<ColorInfo & { history: History }>("color.setPalettes", { fontId, palettes }),
  removeColor: (fontId: string, index: number) => call<ColorInfo & { history: History }>("color.removeColor", { fontId, index }),
  addColorLayer: (fontId: string, glyph: string, opts: { color?: number | null; copyOutline?: boolean } = {}) =>
    call<ColorInfo & { layer: string; history: History }>("color.addLayer", { fontId, glyph, ...opts }),
  removeColorLayer: (fontId: string, glyph: string, index: number) =>
    call<ColorInfo & { deleted: string | null; history: History }>("color.removeLayer", { fontId, glyph, index }),
  moveColorLayer: (fontId: string, glyph: string, index: number, to: number) =>
    call<ColorInfo & { history: History }>("color.moveLayer", { fontId, glyph, index, to }),
  setLayerColor: (fontId: string, glyph: string, index: number, color: number | null) =>
    call<ColorInfo & { history: History }>("color.setLayerColor", { fontId, glyph, index, color }),
  /** A gradient for a layer, or null for its flat colour; `{type}` alone makes one across the layer's outline. */
  setLayerPaint: (fontId: string, glyph: string, index: number, paint: LayerPaint | { type: "linear" | "radial" } | null) =>
    call<ColorInfo & { history: History }>("color.setLayerPaint", { fontId, glyph, index, paint }),
  setMetricsKey: (fontId: string, glyph: string, side: "left" | "right", key: string) =>
    call<MetricsKeys & { history: History }>("metrics.setKey", { fontId, glyph, side, key }),
  updateMetrics: (fontId: string, glyphs?: string[]) =>
    call<MetricsKeys & { changed: string[]; history: History }>("metrics.update", { fontId, glyphs }),
  centerInWidth: (fontId: string, glyphs: string[], split: "half" | "thirds" = "half") =>
    call<{ changed: string[]; history: History }>("spacing.center", { fontId, glyphs, split }),
  setBearings: (fontId: string, glyphs: string[], side: { left?: number; right?: number; mode: "set" | "increment" | "scale" }) =>
    call<{ changed: string[]; skipped: string[]; history: History }>("spacing.setBearings", { fontId, glyphs, ...side }),
  removeAllKerning: (fontId: string, glyphs?: string[]) =>
    call<{ removed: number; classesKept: number; history: History }>("kerning.removeAll", { fontId, glyphs }),
  setGlyphWidths: (fontId: string, glyphs: string[], width: number, align: string, mode: "set" | "increment" | "scale" = "set") =>
    call<{ changed: string[]; history: History }>("spacing.setWidth", { fontId, glyphs, width, align, mode }),
  canonicalContours: (fontId: string, glyphs: string[], start: boolean, order: boolean) =>
    call<{ changed: string[]; history: History }>("glyphs.canonical", { fontId, glyphs, start, order }),
  pasteReference: (fontId: string, sources: string[], targets: string[], replace: boolean) =>
    call<{ pasted: { glyph: string; component: string }[]; history: History }>("glyph.pasteReference", { fontId, sources, targets, replace }),
  sameAs: (fontId: string, source: string, targets: string[]) =>
    call<{ source: string; removed: string[]; unicodes: number[]; history: History }>("glyph.sameAs", { fontId, source, targets }),
  anchorPairs: (fontId: string, anchorClass?: string) =>
    call<{ classes: AnchorClassPairs[]; pairs: number }>("font.anchorPairs", { fontId, ...(anchorClass ? { anchorClass } : {}) }),
  ligatures: (fontId: string) => call<{ ligatures: LigatureEntry[] }>("font.ligatures", { fontId }),
  dependents: (fontId: string, name: string) =>
    call<{ name: string; components: { glyph: string; via: string | null }[]; substitutions: { glyph: string; how: string; subtable?: string }[] }>("glyph.dependents", { fontId, name }),
  buildDuplicates: (fontId: string, names?: string[]) =>
    call<{ built: { glyph: string; unicode: number; component: string }[]; skipped: { glyph: string; why: string }[]; history: History }>("glyph.buildDuplicates", { fontId, names }),
  transformGlyphs: (fontId: string, glyphs: string[], steps: Record<string, unknown>[], options: { origin: string; width: boolean; kerning: boolean; background: boolean; round: boolean }) =>
    call<{ glyphs: string[]; history: History }>("glyphs.transform", { fontId, glyphs, steps, ...options }),
  /** Element > Transformations > Non-linear transform (M19.4): x and y formulas; dryRun returns the preview only. */
  nonlinear: (fontId: string, glyphs: string[], options: { x: string; y: string; background: boolean; round: boolean; dryRun: boolean }) =>
    call<DistortResult>("glyphs.nonlinear", { fontId, glyphs, ...options }),
  /** Element > Transformations > Perspective (M19.4): tilt and turn in degrees, seen from a distance in font units. */
  perspective: (fontId: string, glyphs: string[], options: { tilt: number; turn: number; distance?: number; origin: "center" | "baseline"; background: boolean; round: boolean; dryRun: boolean }) =>
    call<DistortResult>("glyphs.perspective", { fontId, glyphs, ...options }),
  /** The fonts installed on this computer, for Insert text outlines. */
  systemFonts: (refresh = false) => call<{ fonts: SystemFont[] }>("system.fonts", { refresh }),
  /** Element > Insert text outlines (M19.4): text set in another font, as outlines in a glyph; one undo step. */
  insertText: (fontId: string, glyph: string, options: InsertTextOptions & { dryRun: boolean }) =>
    call<{ glyph: string; contours: number; missing: string[]; width: number; preview: Contour[]; history?: History }>("glyph.insertText", { fontId, glyph, ...options }),
  spaceFromControls: (fontId: string, glyphs: string[] | undefined, values: Record<string, { straight?: number; round?: number }>, dryRun: boolean) =>
    call<{
      controls: Partial<Record<"upper" | "lower", { straight?: number; round?: number }>>;
      changes: { glyph: string; side: string; kind: string; from: number; to: number }[];
      skipped: { glyph: string; side: string; reason: string }[];
      applied: boolean;
      history: History;
    }>("spacing.fromControls", { fontId, glyphs, values, dryRun }),
  suggestKerning: (fontId: string, opts: { scopes?: string[]; pairs?: [string, string][]; useGroups?: boolean; strength?: number }) =>
    call<{ pairs: KernSuggestion[]; total: number; checked: number }>("kerning.suggest", { fontId, ...opts }),
  applyKerning: (fontId: string, pairs: { left: string; right: string; value: number }[]) =>
    call<{ applied: number; history: History }>("kerning.applySuggestions", { fontId, pairs }),
  familyOfFont: (fontId: string) => call<Family | null>("family.ofFont", { fontId }),
  familyCreate: (fontId: string, axes: Partial<FamilyAxis>[], location?: Record<string, number>) =>
    call<Family>("family.create", { fontId, axes, location }),
  familyAddMaster: (familyId: string, fromFontId: string, name: string, location: Record<string, number>, path: string) =>
    call<Family & { font: FontSummary }>("family.addMaster", { familyId, fromFontId, name, location, path }),
  familyLinkMaster: (familyId: string, fontId: string, location: Record<string, number>) =>
    call<Family>("family.linkMaster", { familyId, fontId, location }),
  familyUpdate: (familyId: string, changes: { axes?: FamilyAxis[]; masters?: { fontId: string; name?: string; location?: Record<string, number> }[]; instances?: Family["instances"]; familyName?: string }) =>
    call<Family>("family.update", { familyId, ...changes }),
  familyRemoveMaster: (familyId: string, fontId: string) => call<Family | { id: string; removed: true }>("family.removeMaster", { familyId, fontId }),
  familyCheck: (familyId: string) => call<CompatReport>("family.checkCompatibility", { familyId }),
  familyFix: (familyId: string, glyphs?: string[]) => call<CompatReport>("family.fixCompatibility", { familyId, glyphs }),
  familyCopyGlyph: (familyId: string, fromFontId: string, glyph: string, toFontIds?: string[]) =>
    call<{ glyph: string; copiedTo: string[] }>("family.copyGlyph", { familyId, fromFontId, glyph, toFontIds }),
  familyPreview: (familyId: string, text: string, location: Record<string, number>, kerning = true) =>
    call<Preview & { location: Record<string, number>; incompatible: string[] }>("family.preview", { familyId, text, location, kerning }),
  familyExportInstance: (familyId: string, path: string, target: { instance?: string; location?: Record<string, number>; name?: string }) =>
    call<{ path: string; format: string; style: string; skipped: string[] }>("family.exportInstance", { familyId, path, ...target }),
  familyExportVariable: (familyId: string, path: string) =>
    call<{ path: string; format: string; size: number; axes: string[]; instances: string[]; static: string[]; warnings: string[] }>(
      "family.exportVariable",
      { familyId, path },
    ),
  familySave: (familyId: string, path?: string) => call<Family>("family.save", { familyId, path }),
  familyOpen: (path: string) => call<Family & { fonts: (FontSummary & { alreadyOpen?: boolean })[]; alreadyOpen?: boolean }>("family.open", { path }),
  kernGroups: (fontId: string) => call<KernGroups>("kerning.groups", { fontId }),
  setKernGroups: (fontId: string, side: "left" | "right", groups: string[][]) =>
    call<KernGroups & { history: History }>("kerning.setGroups", { fontId, side, groups: groups.map((glyphs) => ({ glyphs })) }),
  setGroupPair: (fontId: string, left: string, right: string, value: number) =>
    call<KernGroups & { history: History }>("kerning.setGroupPair", { fontId, left, right, value }),
  setKernAt: (fontId: string, left: string, right: string, value: number, exception = false) =>
    call<{ target: "group" | "pair"; value: number; history: History }>("kerning.setAt", { fontId, left, right, value, exception }),
  suggestGroups: (fontId: string, side: "left" | "right") =>
    call<{ side: string; groups: GroupSuggestion[] }>("kerning.suggestGroups", { fontId, side }),
  removeKerning: (fontId: string, pairs: { left: string; right: string; subtable?: string }[]) =>
    call<{ removed: number; history: History }>("kerning.remove", { fontId, pairs }),
  setKerning: (fontId: string, left: string, right: string, value: number) =>
    call<{ left: string; right: string; value: number; history: History }>("kerning.set", { fontId, left, right, value }),
  preview: (fontId: string, text: string, kerning = true) => call<Preview>("font.preview", { fontId, text, kerning }),
  features: (fontId: string) => call<{ lookups: Lookup[] }>("font.features", { fontId }),
  /** File > Export collection: open fonts as one .ttc file. */
  exportTtc: (fontIds: string[], path: string, share: boolean) =>
    call<{ path: string; fonts: string[]; glyphs: number[]; size: number; warnings: string[] }>("font.exportTtc", { fontIds, path, share }),
  /** File > Proof / Print: a proof PDF; without path, a temporary file for printing. */
  proofPdf: (fontId: string, opts: { kind: ProofKind; path?: string; size?: number; sizes?: number[]; text?: string; page?: PageSize }) =>
    call<{ path: string; size: number }>("font.proofPdf", { fontId, ...opts }),
  /** Open a proof the engine wrote in the system's PDF viewer. */
  openPdf: (path: string) => call<{ opened: string }>("file.openPdf", { path }),
  /** File > Merge feature info: a .fea file, or the kerning of an .afm/.tfm/.ofm/.pfm file; one undo step. */
  mergeFeatureFile: (fontId: string, path: string) =>
    call<{ lookups: unknown[]; warnings: string[]; history: History }>("font.mergeFeatureFile", { fontId, path }),
  /** File > Import outlines: SVG/EPS/PS files into the glyphs their names name; dryRun only says where. */
  importOutlines: (fontId: string, paths: string[], opts: { layer?: string; replace?: boolean; create?: boolean; dryRun?: boolean }) =>
    call<{ files: ImportFile[]; imported?: string[]; created?: string[]; history?: History }>("glyphs.importOutlines", { fontId, paths, ...opts }),
  /** CID > Insert font: a font file becomes a new subfont. */
  cidInsertFont: (fontId: string, path: string) =>
    call<{ cid: CidInfo; added: number; renamed: Record<string, string>; subfont: string; history: History }>("cid.insertFont", { fontId, path }),
  /** Element > Merge fonts: glyphs of another open font come into this one; one undo step. */
  mergeFonts: (fontId: string, sourceId: string, replace: boolean, kerning: boolean) =>
    call<MergeResult>("font.merge", { fontId, sourceId, replace, kerning }),
  compareFonts: (fontId: string, otherId: string, tolerance: number) =>
    call<CompareResult>("font.compare", { fontId, otherId, tolerance }),
  /** Element > Interpolate fonts: a new unsaved font between (or beyond) two fonts. */
  interpolateFonts: (fontId: string, otherId: string, amount: number, style?: string) =>
    call<{ font: FontSummary; skipped: string[] }>("font.interpolate", { fontId, otherId, amount, ...(style ? { style } : {}) }),
  /** Font Info → Lookups: remove lookups; one undo step. */
  removeLookups: (fontId: string, names: string[]) => call<{ lookups: Lookup[]; history: History }>("font.removeLookups", { fontId, names }),
  /** Font Info → Layers. */
  addLayer: (fontId: string, name: string, background: boolean) =>
    call<{ layers: FontLayer[]; history: History }>("font.addLayer", { fontId, name, background }),
  removeLayer: (fontId: string, name: string) =>
    call<{ layers: FontLayer[]; glyphs: number; history: History }>("font.removeLayer", { fontId, name }),
  featureCode: (fontId: string) => call<{ code: string }>("font.featureCode", { fontId }),
  setFeatureCode: (fontId: string, code: string, mode: "replace" | "merge" = "replace") =>
    call<{ lookups: Lookup[]; history: History }>("font.setFeatureCode", { fontId, code, mode }),
  mcpStatus: () => call<McpStatus>("mcp.status"),
  mcpConfigure: (enabled: boolean, port?: number) => call<McpStatus>("mcp.configure", { enabled, port }),
  mcpNewToken: () => call<McpStatus>("mcp.newToken"),
  designkit: (fontId: string) => call<DesignKit>("designkit.get", { fontId }),
  designStart: (fontId: string, archetype: string, starter: boolean) =>
    call<DesignResult>("designkit.start", { fontId, archetype, starter }),
  setSpec: (fontId: string, change: Record<string, unknown>) => call<DesignResult>("designkit.setSpec", { fontId, change }),
  setRecipe: (fontId: string, glyph: string, recipe: Recipe | string) =>
    call<DesignResult>("designkit.setRecipe", { fontId, glyph, recipe }),
  removeRecipe: (fontId: string, glyph: string) => call<DesignResult>("designkit.removeRecipe", { fontId, glyph }),
  lockGlyphs: (fontId: string, glyphs: string[], locked: boolean) =>
    call<DesignResult>("designkit.lock", { fontId, glyphs, locked }),
  buildGlyphs: (fontId: string, glyphs?: string[]) => call<DesignResult>("designkit.build", { fontId, glyphs }),
  parts: (fontId: string) => call<{ builtin: PartInfo[]; defined: Record<string, unknown> }>("designkit.parts", { fontId }),
  qaReport: (fontId: string, glyphs?: string[]) => call<QAReport>("qa.report", { fontId, glyphs }),
  proof: (fontId: string, width = 1600) => call<ProofSheet>("render.proof", { fontId, width }),
  validate: (fontId: string, options: { checks?: string[]; limits?: Record<string, number> } = {}) =>
    call<ValidationReport>("font.validate", { fontId, ...options }),
  problemChecks: () => call<{ checks: ProblemCheck[]; limits: Record<string, number> }>("font.problemChecks", {}),
  fix: (fontId: string, names: string[], operations: string[], limits?: Record<string, number>) =>
    call<{ fixed: string[]; history: History }>("glyph.fix", { fontId, names, operations, limits }),
  close: (fontId: string, force = false) => call<{ fontId: string; closed: boolean }>("font.close", { fontId, force }),
  recoverySave: (fontId: string, folder: string, key: string) =>
    call<{ key: string; savedAt: number }>("recovery.save", { fontId, folder, key }),
  recoveryList: (folder: string) => call<RecoveryCopy[]>("recovery.list", { folder }),
  recoveryDiscard: (folder: string, key: string) => call<{ key: string; removed: boolean }>("recovery.discard", { folder, key }),
  recoveryOpen: (folder: string, key: string) => call<FontSummary>("recovery.open", { folder, key }),
  agentStatus: () => call<AgentStatus>("agent.status"),
  agentConfigure: (change: { model?: string; effort?: string }) => call<AgentStatus>("agent.configure", change),
  agentSend: (fontId: string, text: string) => call<AgentConversation>("agent.send", { fontId, text }),
  agentRespond: (fontId: string, decision: "approve" | "revise" | "discard", note?: string, lock = true) =>
    call<AgentConversation>("agent.respond", { fontId, decision, note, lock }),
  agentStop: (fontId: string) => call<AgentConversation>("agent.stop", { fontId }),
  agentReset: (fontId: string) => call<AgentConversation>("agent.reset", { fontId }),
  agentTranscript: (fontId: string) =>
    call<{ items: AgentItem[]; conversation: AgentConversation }>("agent.transcript", { fontId }),
  /** Store the Anthropic API key in the OS keychain (null removes it). The key never comes back. */
  aiSetKey: async (key: string | null) => {
    try {
      return await invoke<AgentStatus>("ai_set_key", { key });
    } catch (err) {
      const e = err as { code?: string; message?: string } | string;
      throw new EngineError(typeof e === "string" ? "bridge_error" : e.code ?? "unknown", typeof e === "string" ? e : e.message ?? String(err));
    }
  },
  aiKeyStored: () => invoke<{ stored: boolean }>("ai_key_status"),
  restart: () => invoke<void>("engine_restart"),
  startupPaths: () => invoke<string[]>("startup_paths"),
};

export function onEngineEvent(handler: (e: EngineEvent) => void): Promise<UnlistenFn> {
  return listen<EngineEvent>("engine://event", (msg) => handler(msg.payload));
}

export function onEngineExited(handler: () => void): Promise<UnlistenFn> {
  return listen("engine://exited", () => handler());
}
