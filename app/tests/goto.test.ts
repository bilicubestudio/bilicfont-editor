import { test } from "node:test";
import assert from "node:assert/strict";
import { findGlyph, suggestGlyphs } from "../src/gotoMatch.ts";
import type { GlyphCell } from "../src/engine.ts";

const cell = (name: string, unicode: number | null = null): GlyphCell =>
  ({ name, unicode, width: 500, hasComponents: false, color: null });
const GLYPHS = [cell("A", 65), cell("a", 97), cell("eacute", 0xe9), cell("a.sc"), cell("Alpha", 0x391), cell("f_i")];

test("go to glyph finds names, characters and code points", () => {
  assert.equal(findGlyph(GLYPHS, "a")?.name, "a");
  assert.equal(findGlyph(GLYPHS, "é")?.name, "eacute");
  assert.equal(findGlyph(GLYPHS, "U+00E9")?.name, "eacute");
  assert.equal(findGlyph(GLYPHS, "uni00E9")?.name, "eacute");
  assert.equal(findGlyph(GLYPHS, "0x391")?.name, "Alpha");
  assert.equal(findGlyph(GLYPHS, " alpha ")?.name, "Alpha");
  assert.equal(findGlyph(GLYPHS, "zzz"), null);
  assert.equal(findGlyph(GLYPHS, ""), null);
});

test("go to glyph suggests names that start with the text first", () => {
  assert.deepEqual(suggestGlyphs(GLYPHS, "a"), ["A", "a", "a.sc", "Alpha", "eacute"]);
  assert.deepEqual(suggestGlyphs(GLYPHS, "_"), ["f_i"]);
  assert.deepEqual(suggestGlyphs(GLYPHS, "a", 2), ["A", "a"]);
});
