import { test } from "node:test";
import assert from "node:assert/strict";
import { clampStripHeight, STRIP_HEIGHT, stripTextSize } from "../src/previewStrip.ts";

test("the strip never goes below its least height", () => {
  assert.equal(clampStripHeight(10, 800), STRIP_HEIGHT.min);
});

test("the strip stops short of the editor bar, leaving the canvas its room", () => {
  assert.equal(clampStripHeight(2000, 800), 800 - STRIP_HEIGHT.canvas);
  assert.equal(clampStripHeight(300, 800), 300);
});

test("in a very short editor the strip keeps its least height", () => {
  assert.equal(clampStripHeight(200, 150), STRIP_HEIGHT.min);
});

test("the text grows with the strip", () => {
  assert.ok(stripTextSize(300) > stripTextSize(92));
  assert.equal(stripTextSize(92), 56); // the size it always had
});
