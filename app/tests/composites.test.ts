import assert from "node:assert/strict";
import test from "node:test";
import { compositeReport } from "../src/composites.ts";

test("the build report says what was built, what lacks anchors or parts, and what was left alone", () => {
  const text = compositeReport({
    built: ["Aacute", "iacute"],
    noAnchor: ["iacute"],
    missing: [{ glyph: "Eacute", needs: ["U+0045 E"] }, { glyph: "Egrave", needs: ["U+0045 E", "U+0300"] }],
    skipped: [{ glyph: "aacute", reason: "has its own outline" }],
  });
  assert.match(text, /^Built 2 glyphs: Aacute, iacute\./);
  assert.match(text, /centred: iacute\./);
  assert.match(text, /2 glyphs need glyphs the font doesn't have yet \(U\+0045 E, U\+0300\): Eacute, Egrave\./);
  assert.match(text, /own outline: aacute\./);
  assert.equal(compositeReport({ built: [], noAnchor: [], missing: [], skipped: [] }), "Nothing was built.");
  assert.match(
    compositeReport({ built: ["Agrave"], noAnchor: [], blankAccent: [{ glyph: "Agrave", accents: ["gravecomb"] }], missing: [], skipped: [] }),
    /1 glyph uses accents that aren't drawn yet \(gravecomb\)/,
  );
});
