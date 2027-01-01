import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_OPTIONS, issueText, loadOptions, optionsFor } from "../src/exportOptions.ts";

test("stored options read back, and anything odd falls back to the defaults", () => {
  assert.deepEqual(loadOptions(null), DEFAULT_OPTIONS);
  assert.deepEqual(loadOptions("{bad"), DEFAULT_OPTIONS);
  assert.deepEqual(loadOptions('{"glyphNames":"production","dsig":true,"oldKern":"yes"}'), { ...DEFAULT_OPTIONS, glyphNames: "production", dsig: true });
});

test("UFO gets no names or table options", () => {
  const o = { ...DEFAULT_OPTIONS, dsig: true };
  assert.deepEqual(optionsFor("ufo", o), {});
  assert.deepEqual(optionsFor("woff2", o), o);
});

test("an export error names its first glyphs", () => {
  const names = ["a", "b", "c", "d", "e", "f", "g"];
  assert.equal(issueText({ code: "openContour", message: "Open.", glyphs: names, count: 9 }), "Open. 9 glyphs: a, b, c, d, e, f, ….");
  assert.equal(issueText({ code: "x", message: "One.", glyphs: ["V"], count: 1 }), "One. Glyph: V.");
  assert.equal(issueText({ code: "missingFamilyName", message: "No name.", glyphs: [], count: 1 }), "No name.");
});
