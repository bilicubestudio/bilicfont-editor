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

test("a colour glyph is drawn from its layers in the chosen palette", async () => {
  const { colorParts } = await import("../src/colorLayers.ts");
  const layers = { A: [{ glyph: "A.color0", color: 0 }, { glyph: "A.color1", color: null }, { glyph: "A.gone", color: 1 }] };
  const palettes = [["#FF0000FF", "#00FF00FF"], ["#0000FFFF", "#FFFFFF80"]];
  const paths: Record<string, string> = { "A.color0": "M0 0Z", "A.color1": "M1 1Z" };
  assert.deepEqual(colorParts(layers, palettes, 1, "A", (n) => paths[n]), [
    { d: "M0 0Z", fill: "#0000FF" },
    { d: "M1 1Z", fill: null },
  ]);
  assert.deepEqual(colorParts(layers, palettes, 5, "A", (n) => paths[n])?.[0], { d: "M0 0Z", fill: "#FF0000" });
  assert.equal(colorParts(layers, palettes, 0, "B", (n) => paths[n]), null);
});

test("a gradient previews as CSS and takes a stop in its widest gap", async () => {
  const { paintCss, withNewStop } = await import("../src/colorLayers.ts");
  const colors = ["#FF0000FF", "#0000FF80"];
  const paint = { type: "linear" as const, start: [0, 0] as [number, number], end: [0, 100] as [number, number],
    stops: [{ offset: 0, color: 0 }, { offset: 0.2, color: 1 }, { offset: 1, color: null }] };
  assert.equal(paintCss(paint, colors), "linear-gradient(to top, #FF0000 0%, rgba(0, 0, 255, 0.502) 20%, var(--ink) 100%)");
  assert.deepEqual(withNewStop(paint).stops.map((s) => [s.offset, s.color]), [[0, 0], [0.2, 1], [0.6, 1], [1, null]]);
});

test("a gradient turns between linear and radial over the same stretch", async () => {
  const { reshape } = await import("../src/colorLayers.ts");
  const stops = [{ offset: 0, color: 0 }, { offset: 1, color: 1 }];
  const radial = reshape({ type: "linear", start: [100, 0], end: [100, 600], stops }, "radial");
  assert.deepEqual(radial, { type: "radial", stops, center: [100, 300], radius: 300 });
  assert.deepEqual(reshape(radial, "linear"), { type: "linear", stops, start: [100, 0], end: [100, 600] });
});
