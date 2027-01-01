import { test } from "node:test";
import assert from "node:assert/strict";
import { constantLabel, formatKern, formatParts, parseKern, parseNames, parseParts } from "../src/editor/othertables.ts";

test("constant names read as words", () => {
  assert.equal(constantLabel("AxisHeight"), "Axis height");
  assert.equal(constantLabel("ScriptPercentScaleDown"), "Script percent scale down");
  assert.equal(constantLabel("MinConnectorOverlap"), "Min connector overlap");
});

test("names split on spaces and commas", () => {
  assert.deepEqual(parseNames(" parenleft, parenleft.v1  parenleft.v2 "), ["parenleft", "parenleft.v1", "parenleft.v2"]);
  assert.deepEqual(parseNames(""), []);
});

test("parts round trip and refuse bad lines", () => {
  const parts = parseParts("parenleft.bot 0 50 700\nparenleft.ext 50 50 500 extender\n");
  assert.deepEqual(parts, [
    { glyph: "parenleft.bot", extender: false, start: 0, end: 50, advance: 700 },
    { glyph: "parenleft.ext", extender: true, start: 50, end: 50, advance: 500 },
  ]);
  assert.equal(parseParts(formatParts(parts as never)).length, 2);
  assert.match(parseParts("a 1 2") as string, /Line 1/);
  assert.match(parseParts("a 1 x 3") as string, /whole numbers/);
});

test("math kerning reads kern at height", () => {
  assert.deepEqual(parseKern("10 at 100, 20"), [[10, 100], [20, 0]]);
  assert.deepEqual(parseKern("-5@40"), [[-5, 40]]);
  assert.equal(formatKern([[10, 100], [20, 800]]), "10 at 100, 20 at 800");
  assert.match(parseKern("ten") as string, /kern at a height/);
});
