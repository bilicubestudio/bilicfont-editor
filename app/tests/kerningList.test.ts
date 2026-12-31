import test from "node:test";
import assert from "node:assert/strict";
import { filterPairs, pairContext, sortPairs } from "../src/kerningList.ts";
import type { KernPair } from "../src/engine.ts";

const p = (left: string, right: string, value: number, lu: number | null, ru: number | null): KernPair => ({
  left, right, value, subtable: "kern-1", leftUnicode: lu, rightUnicode: ru, active: true, missing: false,
});
const pairs = [p("A", "V", -80, 65, 86), p("T", "o", -60, 84, 111), p("r", "period", -40, 114, 46), p("Aacute", "T", -20, 193, 84)];

test("one word matches either side by name or character; two words are left then right", () => {
  const names = (list: KernPair[]) => list.map((x) => `${x.left}${x.right}`);
  assert.deepEqual(names(filterPairs(pairs, "T")), ["To", "AacuteT"]);
  assert.deepEqual(names(filterPairs(pairs, "a")), ["AV", "AacuteT"]);
  assert.deepEqual(names(filterPairs(pairs, ".")), ["rperiod"]);
  assert.deepEqual(names(filterPairs(pairs, "T o")), ["To"]);
  assert.deepEqual(names(filterPairs(pairs, "", 50)), ["AV", "To"]);
});

test("sorting by value puts the tightest pairs first", () => {
  assert.deepEqual(sortPairs(pairs, "value").map((x) => x.value), [-80, -60, -40, -20]);
  assert.deepEqual(sortPairs(pairs, "right").map((x) => x.right), ["o", "period", "T", "V"]);
});

test("context text uses control glyphs for the kind of each side", () => {
  assert.equal(pairContext(pairs[0]), "HHAVHH");
  assert.equal(pairContext(pairs[1]), "HHTonn");
  assert.equal(pairContext(pairs[2]), "nnr.HH");
  assert.equal(pairContext({ left: "one", right: "uni0301", leftUnicode: 49, rightUnicode: null }), "001/uni0301 HH");
});

import { mergeSuggestions, parseMembers } from "../src/kerningList.ts";

test("group members parse from spaces or commas, without repeats", () => {
  assert.deepEqual(parseMembers(" O, C G  O\nQ"), ["O", "C", "G", "Q"]);
});

test("suggestions join their group or start one, never moving a grouped glyph", () => {
  const groups = [["A"], ["H", "I"]];
  const merged = mergeSuggestions(groups, [
    { glyphs: ["Aacute", "Agrave", "I"], joins: "@A" },
    { glyphs: ["O", "C", "H"], joins: null },
    { glyphs: ["x", "H"], joins: null },
  ]);
  assert.deepEqual(merged, [["A", "Aacute", "Agrave"], ["H", "I"], ["O", "C"]]);
  assert.deepEqual(groups, [["A"], ["H", "I"]]); // the input is left alone
});

import { proofStrings } from "../src/kerningList.ts";

test("proof strings put the glyph between controls and next to every letter", () => {
  const a = proofStrings("a", 0x61);
  assert.equal(a[0].text, "nonanonanon");
  assert.ok(a[1].text.startsWith("aAaBaCa") && a[1].text.endsWith("Za"));
  const alt = proofStrings("a.alt", null);
  assert.equal(alt[0].text, "HOH/a.alt HOH/a.alt HOH");
  assert.equal(proofStrings("one", 0x31)[0].text, "010" + "1" + "010" + "1" + "010");
});
