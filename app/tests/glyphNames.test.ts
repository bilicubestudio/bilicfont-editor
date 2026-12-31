import assert from "node:assert/strict";
import test from "node:test";
import { formatUnicode, nameProblem, parseUnicode, sampleText } from "../src/glyphNames.ts";

test("parseUnicode reads hex in its usual spellings, or the character itself", () => {
  assert.equal(parseUnicode("0041"), 0x41);
  assert.equal(parseUnicode("U+00C1"), 0xc1);
  assert.equal(parseUnicode("u1EA0"), 0x1ea0);
  assert.equal(parseUnicode("0x41"), 0x41);
  assert.equal(parseUnicode("é"), 0xe9);
  assert.equal(parseUnicode("😀"), 0x1f600);
  assert.equal(parseUnicode("  "), null);
  assert.equal(parseUnicode("F"), 0xf); // a single hex digit is a code point, not the letter
  assert.equal(parseUnicode("hello"), undefined);
  assert.equal(parseUnicode("110000"), undefined);
});

test("formatUnicode pads to four hex digits", () => {
  assert.equal(formatUnicode(0x41), "0041");
  assert.equal(formatUnicode(0x1f600), "1F600");
  assert.equal(formatUnicode(null), "");
});

test("nameProblem explains bad or taken names", () => {
  const taken = (n: string) => n === "A";
  assert.equal(nameProblem("a.alt", taken), null);
  assert.equal(nameProblem("f_i", taken), null);
  assert.match(nameProblem("", taken)!, /Type a name/);
  assert.match(nameProblem("1a", taken)!, /digit/);
  assert.match(nameProblem("a b", taken)!, /letters, digits/);
  assert.match(nameProblem("x".repeat(64), taken)!, /63/);
  assert.match(nameProblem("A", taken)!, /already/);
});

test("sampleText shows letters as they are and combining marks on a dotted circle", () => {
  assert.equal(sampleText(0x41), "A");
  assert.equal(sampleText(0xb4), "\u00B4"); // spacing acute
  assert.equal(sampleText(0x301), "\u25CC\u0301"); // combining acute
  assert.equal(sampleText(0x20), null);
  assert.equal(sampleText(null), null);
});
