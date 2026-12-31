import assert from "node:assert/strict";
import test from "node:test";
import { CUSTOM_LIMIT, GLYPH_SETS, parseCustom, STARTER_SETS } from "../src/glyphSets.ts";

test("glyph sets have the sizes of their Unicode blocks and no repeats", () => {
  const size = Object.fromEntries(GLYPH_SETS.map((s) => [s.id, s.unicodes.length]));
  assert.equal(size["basic-latin"], 95);
  assert.equal(size["latin-1"], 96);
  assert.equal(size["latin-ext-a"], 128);
  assert.equal(size["combining"], 112);
  for (const s of GLYPH_SETS) assert.equal(new Set(s.unicodes).size, s.unicodes.length, s.id);
});

test("Vietnamese covers the tone letters, the extra vowels and the tone marks", () => {
  const vi = new Set(GLYPH_SETS.find((s) => s.id === "vietnamese")!.unicodes);
  for (const ch of "ấặỹỸơƯđĐàÃ₫") assert.ok(vi.has(ch.codePointAt(0)!), ch);
  for (const u of [0x300, 0x301, 0x303, 0x309, 0x323]) assert.ok(vi.has(u));
});

test("parseCustom reads characters, codes and ranges, skipping spaces and repeats", () => {
  assert.deepEqual(parseCustom("ab a\nU+00E9 u+0100-0102, é").unicodes, [0x61, 0x62, 0xe9, 0x100, 0x101, 0x102]);
  assert.deepEqual(parseCustom("U+0410-U+0412").unicodes, [0x410, 0x411, 0x412]);
  assert.deepEqual(parseCustom("𝔸").unicodes, [0x1d538]);
});

test("parseCustom refuses ranges that are backwards, too big or beyond Unicode", () => {
  assert.match(parseCustom("U+0200-0100").error!, /ends before/);
  assert.match(parseCustom("U+4E00-9FFF").error!, new RegExp(String(CUSTOM_LIMIT)));
  assert.match(parseCustom("U+110000").error!, /10FFFF/);
});

test("starter sets grow one into the next, without repeats", () => {
  for (let i = 0; i < STARTER_SETS.length; i++) {
    const s = STARTER_SETS[i];
    assert.equal(new Set(s.unicodes).size, s.unicodes.length, `${s.id} repeats a character`);
    if (i) {
      const bigger = new Set(s.unicodes);
      assert.ok(STARTER_SETS[i - 1].unicodes.every((u) => bigger.has(u)), `${s.id} drops something of ${STARTER_SETS[i - 1].id}`);
    }
  }
  const counts = Object.fromEntries(STARTER_SETS.map((s) => [s.id, s.unicodes.length]));
  assert.equal(counts["basic-latin"], 95);
  assert.ok(counts.western > 200 && counts.western < 260, `western ${counts.western}`);
  assert.ok(STARTER_SETS.find((s) => s.id === "western")!.unicodes.includes(0x20ac)); // €
});
