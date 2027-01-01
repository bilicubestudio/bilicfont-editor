import { test } from "node:test";
import assert from "node:assert/strict";
import { diffDraft, lookupLabel, newEntry, toDraft, type GlyphInfo } from "../src/glyphInfoForm.ts";

const info: GlyphInfo = {
  name: "a",
  unicode: 0x61,
  altUnicodes: [{ unicode: 0x251, variationSelector: null }],
  glyphClass: "automatic",
  comment: "",
  ligCarets: [],
  posSubs: [
    { subtable: "smcp-1", lookup: "'smcp' Small caps lookup 3", kind: "single", glyphs: ["a.sc"] },
    { subtable: "cpsp-1", lookup: "'cpsp' Capital spacing lookup 4", kind: "position", value: [10, 0, 20, 0] },
    { subtable: "kern-1", lookup: "'kern' Kerning lookup 0", kind: "pair", glyphs: ["v"], value: [0, 0, -40, 0, 0, 0, 0, 0] },
  ],
  usedBy: [],
  subtables: [
    { subtable: "smcp-1", lookup: "'smcp' Small caps lookup 3", kind: "single" },
    { subtable: "cpsp-1", lookup: "'cpsp' Capital spacing lookup 4", kind: "position" },
    { subtable: "liga-1", lookup: "'liga' Ligatures lookup 5", kind: "ligature" },
  ],
  width: 500,
};
const names = new Set(["a", "a.sc", "a.alt", "f", "i"]);

test("an untouched draft changes nothing, and kerning pairs stay out of it", () => {
  const d = toDraft(info);
  assert.equal(d.alt, "0251");
  assert.equal(d.entries.length, 2);
  assert.deepEqual(diffDraft(info, d, names), { changes: {}, problem: null });
});

test("edits become glyphInfo.set changes", () => {
  const d = toDraft(info);
  d.alt = "0251\n0061 FE00";
  d.comment = "note ";
  d.carets = "300, 120";
  d.entries[0].glyphs = "a.alt";
  const { changes, problem } = diffDraft(info, d, names);
  assert.equal(problem, null);
  assert.deepEqual(changes.altUnicodes, [{ unicode: 0x251, variationSelector: null }, { unicode: 0x61, variationSelector: 0xfe00 }]);
  assert.equal(changes.comment, "note ");
  assert.deepEqual(changes.ligCarets, [120, 300]);
  assert.deepEqual(changes.posSubs, [{ subtable: "smcp-1", glyphs: ["a.alt"] }, { subtable: "cpsp-1", value: [10, 0, 20, 0] }]);
});

test("problems are named before anything is sent", () => {
  const bad = (patch: (d: ReturnType<typeof toDraft>) => void) => {
    const d = toDraft(info);
    patch(d);
    return diffDraft(info, d, names).problem ?? "";
  };
  assert.match(bad((d) => (d.alt = "zz")), /Extra Unicode "zz"/);
  assert.match(bad((d) => (d.carets = "ten")), /Ligature carets/);
  assert.match(bad((d) => (d.entries[0].glyphs = "nope")), /no glyph named nope/);
  assert.match(bad((d) => (d.entries[0].glyphs = "a.sc a.alt")), /becomes one glyph/);
  assert.match(bad((d) => d.entries.push({ subtable: "liga-1", glyphs: "f", value: [] })), /two glyphs or more/);
  assert.match(bad((d) => d.entries.push({ ...d.entries[0] })), /one entry/);
  assert.match(bad((d) => (d.entries[1].value[2] = "x")), /four numbers/);
});

test("a new entry takes a lookup the glyph doesn't use yet", () => {
  assert.equal(newEntry(info, ["smcp-1", "cpsp-1"])?.subtable, "liga-1");
  assert.equal(newEntry(info, ["smcp-1", "cpsp-1", "liga-1"]), null);
  assert.equal(lookupLabel("'smcp' Small caps lookup 3"), "'smcp' Small caps");
});
