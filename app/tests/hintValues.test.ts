import test from "node:test";
import assert from "node:assert/strict";
import { formatNumbers, parseNumbers } from "../src/hintValues.ts";

test("hinting value fields read numbers written with spaces, commas, brackets or a minus sign", () => {
  assert.deepEqual(parseNumbers("-12 0, 500 512"), [-12, 0, 500, 512]);
  assert.deepEqual(parseNumbers("[80 84]"), [80, 84]);
  assert.deepEqual(parseNumbers("\u221212 0"), [-12, 0]);
  assert.deepEqual(parseNumbers("  "), []);
  assert.equal(parseNumbers("80 wide"), null);
});

test("blue zones show as bottom-top pairs, stem widths as a plain list", () => {
  assert.equal(formatNumbers([-12, 0, 500, 512], true), "-12 0, 500 512");
  assert.equal(formatNumbers([80, 84], false), "80 84");
  assert.equal(formatNumbers([], true), "");
});
