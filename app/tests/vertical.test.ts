import { test } from "node:test";
import assert from "node:assert/strict";
import { formatClassLines, gridFromFlat, gridNumbers, parseClassLines, resizeGrid } from "../src/editor/vertical.ts";

test("classes read one a line", () => {
  assert.deepEqual(parseClassLines("A V\n\n T, Y \n"), [["A", "V"], ["T", "Y"]]);
  assert.equal(formatClassLines([["A", "V"], ["T"]]), "A V\nT");
});

test("the grid keeps values when resized", () => {
  assert.deepEqual(resizeGrid([["1", "2"]], 2, 3), [["1", "2", "0"], ["0", "0", "0"]]);
  assert.deepEqual(resizeGrid([["1", "2"], ["3", "4"]], 1, 1), [["1"]]);
});

test("flat offsets drop class 0", () => {
  // 2 top classes, 1 bottom class: rows of 2 with class 0 first
  assert.deepEqual(gridFromFlat([0, 0, 0, -20, 0, -50], 2, 1), [["-20"], ["-50"]]);
});

test("grid numbers refuse text", () => {
  assert.deepEqual(gridNumbers([["-20", ""]]), [[-20, 0]]);
  assert.match(gridNumbers([["x"]]) as string, /Row 1, column 1/);
});
