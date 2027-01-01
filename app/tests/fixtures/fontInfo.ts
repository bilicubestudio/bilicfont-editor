// A FontInfo as fontInfo.get returns it, for the Font Info form tests.
import type { FontInfo } from "../../src/engine.ts";

export const INFO = {
  fontName: "Bilic-Regular", familyName: "Bilic", fullName: "Bilic", weight: "Regular", version: "1.000",
  sfntRevision: null, copyright: "(c) Erry", baseFilename: null,
  unitsPerEm: 1000, ascent: 800, descent: 200, italicAngle: 0, underlinePosition: -100, underlineHeight: 50,
  hasVerticalMetrics: false, os2Version: 0, weightClass: 400, widthClass: 5, embedding: 0, vendor: "", styleMap: 0,
  useTypoMetrics: true, weightWidthSlopeOnly: false, familyClass: 0,
  winAscent: 0, winAscentIsOffset: true, winDescent: 0, winDescentIsOffset: true,
  typoAscent: 0, typoAscentIsOffset: true, typoDescent: 0, typoDescentIsOffset: true, typoLineGap: 90,
  hheaAscent: 0, hheaAscentIsOffset: true, hheaDescent: 0, hheaDescentIsOffset: true, hheaLineGap: 90,
  capHeight: 700, xHeight: 500,
  subscriptXSize: 650, subscriptYSize: 700, subscriptXOffset: 0, subscriptYOffset: 140,
  superscriptXSize: 650, superscriptYSize: 700, superscriptXOffset: 0, superscriptYOffset: 480,
  strikeoutSize: 49, strikeoutPosition: 258, panose: [2, 0, 5, 3, 0, 0, 0, 0, 0, 0],
  comment: "", fontlog: "",
  sfntNames: [{ language: "English (US)", id: "Family", value: "Bilic" }],
  created: "2027/01/01 00:00:00", isQuadratic: false, nameIds: ["Family", "Designer"], derivedNameIds: ["Family"],
  languages: ["English (US)", "Indonesian"],
  uniqueID: 0, xuid: null, woffMajor: null, woffMinor: null, woffMetadata: null,
  gasp: { version: 0, ranges: [] }, sizeFeature: null, styleSetNames: [], markClasses: [], os2Ranges: null,
  autoOs2Ranges: { unicode: [0], codePages: [0] }, unicodeRangeNames: ["Basic Latin"], codePageNames: { "0": "1252 Latin 1" },
  gaspFlags: ["gridfit", "antialias", "symmetric-smoothing", "gridfit+smoothing"], styleSetTags: ["ss01", "ss02"],
  layers: [{ name: "Back", background: true, builtIn: true }, { name: "Fore", background: false, builtIn: true }],
} satisfies FontInfo;
