import test from "node:test";
import assert from "node:assert/strict";
import { labelBox, visibleLabels, type Label } from "../src/metricsLayout.ts";

test("labels anchor at their start, end or center", () => {
  assert.equal(labelBox({ x: 100, align: "start", text: "50" }).left, 100);
  const end = labelBox({ x: 100, align: "end", text: "50" });
  assert.equal(end.left + end.width, 100);
});

test("labels that would overlap are hidden, and kept ones always show", () => {
  const l = (x: number, text = "79"): Label => ({ x, align: "start", text });
  assert.deepEqual(visibleLabels([l(0), l(40), l(80)]), [true, true, true]);
  assert.deepEqual(visibleLabels([l(0), l(10), l(40)]), [true, false, true]);
  // The selected label in the middle wins over its neighbors.
  assert.deepEqual(visibleLabels([l(0), l(10), l(20)], (i) => i === 1), [false, true, false]);
});

import { arrowChange, cursorStops, stepCursor } from "../src/metricsLayout.ts";

test("the cursor walks glyph, gap, glyph and skips unnamed glyphs", () => {
  const stops = cursorStops([{ name: "A" }, { name: "V" }, { name: null }, { name: "o" }]);
  assert.deepEqual(stops.map((s) => `${s.kind}${s.index}`), ["glyph0", "gap1", "glyph1", "glyph3"]);
  assert.deepEqual(stepCursor(stops, null, 1), { kind: "glyph", index: 0 });
  assert.deepEqual(stepCursor(stops, { kind: "glyph", index: 0 }, 1), { kind: "gap", index: 1 });
  assert.deepEqual(stepCursor(stops, { kind: "glyph", index: 3 }, 1), { kind: "glyph", index: 3 });
});

test("Alt changes kerning on a gap and the right sidebearing on a glyph; Ctrl the left one", () => {
  const none = { alt: false, ctrl: false, shift: false };
  assert.deepEqual(arrowChange({ kind: "gap", index: 1 }, "ArrowLeft", { ...none, alt: true }), { what: "kern", delta: -10 });
  assert.deepEqual(arrowChange({ kind: "gap", index: 1 }, "ArrowRight", { ...none, alt: true, shift: true }), { what: "kern", delta: 1 });
  assert.deepEqual(arrowChange({ kind: "glyph", index: 0 }, "ArrowRight", { ...none, alt: true }), { what: "right", delta: 10 });
  assert.deepEqual(arrowChange({ kind: "glyph", index: 0 }, "ArrowLeft", { ...none, ctrl: true, shift: true }), { what: "left", delta: -1 });
  assert.equal(arrowChange({ kind: "gap", index: 1 }, "ArrowLeft", { ...none, ctrl: true }), null);
  assert.equal(arrowChange({ kind: "glyph", index: 0 }, "ArrowLeft", none), null);
});
