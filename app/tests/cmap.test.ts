import test from "node:test";
import assert from "node:assert/strict";
import { cmapLine, cmapPlan } from "../src/cmap.ts";
import type { CMapInfo, CMapReport } from "../src/engine.ts";

const info: CMapInfo = { name: "UniJIS-UTF32-H", registry: "Adobe", ordering: "Japan1", supplement: 7, vertical: false, unicode: true, codes: 23058, cids: 20317, maxCid: 23059 };

test("the CMap in one line", () => {
  assert.equal(cmapLine(info), "UniJIS-UTF32-H · Adobe-Japan1-7 · 23,058 codes to 20,317 CIDs");
  assert.equal(cmapLine({ ...info, registry: "", codes: 1, cids: 1 }), "UniJIS-UTF32-H · no character collection named · 1 code to 1 CID");
});

test("convert plan", () => {
  const r: CMapReport = { cmap: info, mapped: 3, unmapped: 1, unmappedNames: ["z"] };
  assert.deepEqual(cmapPlan("convert", r), [
    "3 glyphs take the CID their Unicode value maps to; the font follows Adobe-Japan1.",
    "1 glyph the CMap doesn't map is kept after the last CID: z.",
  ]);
  const many: CMapReport = { cmap: info, mapped: 0, unmapped: 14, unmappedNames: ["a", "b"] };
  const p = cmapPlan("convert", many);
  assert.equal(p[1], "14 glyphs the CMap doesn't map are kept after the last CID: a, b and 12 more.");
  assert.equal(p[2], "The CMap maps none of the font's glyphs.");
});

test("flatten plan warns about vertical CMaps and other collections", () => {
  const r: CMapReport = { cmap: { ...info, vertical: true, name: "UniJIS-UTF32-V" }, mapped: 2, unmapped: 0, unmappedNames: [], rosMismatch: "Adobe-Japan1" };
  assert.deepEqual(cmapPlan("flatten", r), [
    "2 glyphs get the Unicode values the CMap gives their CID.",
    "This CMap is for Adobe-Japan1, and the font follows another collection: the codes may land on the wrong glyphs.",
    "This is a vertical (-V) CMap: it maps to the vertical forms. For Unicode values use its -H one.",
  ]);
});
