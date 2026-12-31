import { test } from "node:test";
import assert from "node:assert/strict";
import { cssColor, joinColor, layerGlyphs, layerOwner, splitColor, withColor, withNewColor, withNewPalette, withoutPalette } from "../src/colorLayers.ts";

test("palette colours turn into CSS, with opacity only when there is some", () => {
  assert.equal(cssColor("#FF0000FF"), "#FF0000");
  assert.equal(cssColor("#00FF0080"), "rgba(0, 255, 0, 0.502)");
  assert.equal(cssColor("nonsense"), "transparent");
});

test("a colour splits for the picker and joins back", () => {
  assert.deepEqual(splitColor("#3366CC80"), { rgb: "#3366cc", opacity: 50 });
  assert.equal(joinColor("#3366cc", 50), "#3366CC80");
  assert.equal(joinColor("#3366cc", 100), "#3366CCFF");
  assert.equal(joinColor("#000000", 140), "#000000FF");
});

test("palette edits keep every palette the same length", () => {
  const p = [["#FF0000FF", "#00FF00FF"], ["#110000FF", "#001100FF"]];
  assert.deepEqual(withColor(p, 1, 0, "#222222FF"), [["#FF0000FF", "#00FF00FF"], ["#222222FF", "#001100FF"]]);
  assert.deepEqual(withNewColor(p, "#0000FFFF").map((x) => x.length), [3, 3]);
  assert.deepEqual(withNewColor([], "#0000FFFF"), [["#0000FFFF"]]);
  assert.deepEqual(withNewPalette(p, 1), [...p, ["#110000FF", "#001100FF"]]);
  assert.deepEqual(withoutPalette(p, 0), [p[1]]);
  assert.deepEqual(withoutPalette([p[0]], 0), [p[0]]);
});

test("a layer glyph knows its colour glyph", () => {
  const info = {
    palettes: [["#000000FF"]],
    layers: { A: [{ glyph: "A.color0", color: 0, missing: false }, { glyph: "A.color1", color: null, missing: false }] },
    colorGlyphs: ["A"],
  };
  assert.deepEqual(layerOwner(info, "A.color1"), { base: "A", index: 1 });
  assert.equal(layerOwner(info, "A"), null);
  assert.equal(layerOwner(null, "A.color0"), null);
  assert.deepEqual([...layerGlyphs(info)], ["A.color0", "A.color1"]);
});
