import { test } from "node:test";
import assert from "node:assert/strict";
import { bearingsArgs, pasteItems, removedText } from "../src/metricsBulk.ts";

test("sidebearing arguments follow the side and round set values", () => {
  assert.deepEqual(bearingsArgs("left", "set", 40.6), { left: 41, mode: "set" });
  assert.deepEqual(bearingsArgs("both", "increment", -5), { left: -5, right: -5, mode: "increment" });
  assert.deepEqual(bearingsArgs("right", "scale", 90), { right: 90, mode: "scale" });
});

test("paste items show the copied values and need sidebearings to paste them", () => {
  const items = pasteItems({ name: "space", width: 250, left: null, right: null });
  assert.deepEqual(items.map((i) => [i.label, i.ok]), [["Paste width (250)", true], ["Paste left sidebearing", false], ["Paste right sidebearing", false], ["Paste both sidebearings", false]]);
  assert.equal(pasteItems(null)[0].ok, false);
  assert.equal(pasteItems({ name: "H", width: 700, left: 80, right: 79.6 })[2].label, "Paste right sidebearing (80)");
});

test("the remove report mentions class kerning that stays", () => {
  assert.equal(removedText(1, 0), "Removed 1 kerning pair.");
  assert.equal(removedText(0, 2), "No kerning pairs to remove. Kerning classes stay; edit them in the Kerning panel.");
});
