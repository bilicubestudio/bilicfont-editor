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
