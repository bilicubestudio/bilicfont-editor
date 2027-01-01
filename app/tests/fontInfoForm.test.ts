import test from "node:test";
import assert from "node:assert/strict";
import { choicesFor, diffDraft, TABS, toDraft } from "../src/fontInfoForm.ts";
import type { FontInfo } from "../src/engine.ts";

const INFO = {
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
} satisfies FontInfo;

test("an untouched form sends nothing", () => {
  assert.deepEqual(diffDraft(INFO, toDraft(INFO)), { changes: {}, problem: null });
});

test("only changed fields are sent, as numbers, booleans and text", () => {
  const d = toDraft(INFO);
  d.values.version = "1.100";
  d.values.weightClass = "700";
  d.values.italicAngle = "-12.5";
  d.values.useTypoMetrics = false;
  d.values.winAscentIsOffset = false;
  d.values.sfntRevision = "1.1";
  d.values.baseFilename = "bilic";
  d.panose[1] = "11";
  d.names.push({ language: "Indonesian", id: "Designer", value: "Erry" });
  const { changes, problem } = diffDraft(INFO, d);
  assert.equal(problem, null);
  assert.deepEqual(changes, {
    version: "1.100", weightClass: 700, italicAngle: -12.5, useTypoMetrics: false, winAscentIsOffset: false,
    sfntRevision: 1.1, baseFilename: "bilic", panose: [2, 11, 5, 3, 0, 0, 0, 0, 0, 0],
    sfntNames: [...INFO.sfntNames, { language: "Indonesian", id: "Designer", value: "Erry" }],
  });
});

test("emptying optional fields clears them; an empty name entry is left out", () => {
  const info = { ...INFO, sfntRevision: 1.5, baseFilename: "x" };
  const d = toDraft(info);
  d.values.sfntRevision = "";
  d.values.baseFilename = " ";
  d.names.push({ language: "English (US)", id: "Designer", value: "" });
  assert.deepEqual(diffDraft(info, d).changes, { sfntRevision: null, baseFilename: null });
});

test("bad numbers and duplicate name entries are reported before sending", () => {
  let d = toDraft(INFO);
  d.values.ascent = "tall";
  assert.match(diffDraft(INFO, d).problem ?? "", /Ascent: write a number/);
  d = toDraft(INFO);
  d.values.capHeight = "700.5";
  assert.match(diffDraft(INFO, d).problem ?? "", /Cap height: write a whole number/);
  d = toDraft(INFO);
  d.panose[0] = "300";
  assert.match(diffDraft(INFO, d).problem ?? "", /PANOSE/);
  d = toDraft(INFO);
  d.names.push({ language: "English (US)", id: "Family", value: "Other" });
  assert.match(diffDraft(INFO, d).problem ?? "", /listed twice/);
});

test("a value outside a choice list still shows as itself", () => {
  const weight = TABS.find((t) => t.id === "os2")!.fields!.find((f) => f.key === "weightClass")!;
  assert.equal(choicesFor(weight, "400").length, 9);
  assert.deepEqual(choicesFor(weight, "450").at(-1), { value: 450, label: "450" });
});

test("every field belongs to exactly one tab", () => {
  const keys = TABS.flatMap((t) => (t.fields ?? []).map((f) => f.key));
  assert.equal(new Set(keys).size, keys.length);
});
