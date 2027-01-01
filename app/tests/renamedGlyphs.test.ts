import test from "node:test";
import assert from "node:assert/strict";
import { renamedGlyphsText } from "../src/renamedGlyphs.ts";

test("no note when no glyph was renamed", () => {
  assert.equal(renamedGlyphsText(undefined), null);
  assert.equal(renamedGlyphsText([]), null);
});

test("the note lists each renamed glyph", () => {
  const text = renamedGlyphsText([
    { from: "uni076A.medi_uniFE8E.rlig", to: "uni076A.medi_uniFE8E.rlig.2", gid: 3316 },
    { from: "lig", to: "lig.2", gid: 9 },
  ])!;
  assert.match(text, /^2 glyphs had the same name/);
  assert.match(text, /they were renamed/);
  assert.ok(text.includes("uni076A.medi_uniFE8E.rlig → uni076A.medi_uniFE8E.rlig.2"));
  assert.ok(text.includes("lig → lig.2"));
  assert.match(renamedGlyphsText([{ from: "a", to: "a.2", gid: 1 }])!, /^One glyph had .* it was renamed/s);
});

test("a long list is cut after ten", () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ from: `g${i}`, to: `g${i}.2`, gid: i }));
  const text = renamedGlyphsText(many)!;
  assert.ok(text.includes("g9 → g9.2"));
  assert.ok(!text.includes("g10 → g10.2"));
  assert.ok(text.includes("…and 4 more"));
});
