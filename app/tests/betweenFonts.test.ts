import test from "node:test";
import assert from "node:assert/strict";
import { compareHeadline, fontChoiceLabel, mergeMessage, parseAmount } from "../src/betweenFonts.ts";
import type { CompareResult, FontSummary, MergeResult } from "../src/engine.ts";

const font = (id: string, fullName: string, path: string | null = null) => ({ id, fullName, familyName: fullName, path }) as unknown as FontSummary;

test("fonts are named by their full name, with the file only when two share it", () => {
  const a = font("f1", "Bilic Regular", "D:\\fonts\\BilicA.sfd");
  const b = font("f2", "Bilic Regular", null);
  const c = font("f3", "Other Bold", "/x/o.sfd");
  assert.equal(fontChoiceLabel(c, [a, b, c]), "Other Bold");
  assert.equal(fontChoiceLabel(a, [a, b, c]), "Bilic Regular (BilicA.sfd)");
  assert.equal(fontChoiceLabel(b, [a, b, c]), "Bilic Regular (unsaved)");
});

test("the merge message says what came in and what did not", () => {
  const r: MergeResult = { added: ["B", "C"], replaced: [], kept: ["A"], unicodeDropped: ["B"], kerningPairs: 1, scaled: true, history: {} as MergeResult["history"] };
  assert.equal(
    mergeMessage(r),
    "Merge: added 2 glyphs, with 1 kerning pair. The other font's units per em were scaled to this font's. 1 glyph this font already has stayed as it was. Came in without a Unicode value, since another glyph here has it: B.",
  );
  assert.equal(mergeMessage({ ...r, added: [], replaced: ["A"], kept: [], unicodeDropped: [], kerningPairs: 0, scaled: false }), "Merge: replaced 1 glyph.");
});

test("the comparison headline", () => {
  const same: CompareResult = {
    onlyHere: [], onlyThere: [], differ: [], info: [], scaled: false,
    counts: { onlyHere: 0, onlyThere: 0, differ: 0, same: 3 },
    kerning: { onlyHere: [], onlyThere: [], differ: [], counts: { onlyHere: 0, onlyThere: 0, differ: 0, same: 2 } },
  };
  assert.equal(compareHeadline(same), "The fonts match: 3 glyphs and 2 kerning pairs are the same.");
  const other = { ...same, counts: { onlyHere: 1, onlyThere: 2, differ: 1, same: 3 }, kerning: { ...same.kerning!, counts: { onlyHere: 0, onlyThere: 1, differ: 0, same: 2 } } };
  assert.equal(compareHeadline(other), "Glyphs: 3 same, 1 differ, 1 only here, 2 only in the other font. Kerning: 1 pair differs.");
});

test("the interpolate amount is a percentage from -100 to 200", () => {
  assert.deepEqual(parseAmount("50"), { amount: 0.5, problem: null });
  assert.deepEqual(parseAmount(" 150 % "), { amount: 1.5, problem: null });
  assert.equal(parseAmount("-100").amount, -1);
  assert.ok(parseAmount("250").problem);
  assert.ok(parseAmount("half").problem);
  assert.ok(parseAmount("").problem);
});
