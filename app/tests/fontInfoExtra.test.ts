import test from "node:test";
import assert from "node:assert/strict";
import { diffExtra, toExtraDraft } from "../src/fontInfoExtra.ts";
import { INFO } from "./fixtures/fontInfo.ts";

const glyphs = new Set(["gravecomb", "acutecomb", "A"]);

test("an untouched stage-2 form sends nothing", () => {
  assert.deepEqual(diffExtra(INFO, toExtraDraft(INFO), glyphs), { changes: {}, problem: null });
});

test("gasp rows: sorted, last 65535, version 1 when smoothing is used", () => {
  const d = toExtraDraft(INFO);
  d.gasp = [{ ppem: "8", flags: ["gridfit"] }, { ppem: "65535", flags: ["antialias", "symmetric-smoothing", "gridfit"] }];
  assert.deepEqual(diffExtra(INFO, d).changes.gasp, {
    version: 1,
    ranges: [{ ppem: 8, flags: ["gridfit"] }, { ppem: 65535, flags: ["gridfit", "antialias", "symmetric-smoothing"] }],
  });
  d.gasp = [{ ppem: "8", flags: [] }];
  assert.match(diffExtra(INFO, d).problem ?? "", /65535/);
  d.gasp = [{ ppem: "20", flags: [] }, { ppem: "10", flags: [] }, { ppem: "65535", flags: [] }];
  assert.match(diffExtra(INFO, d).problem ?? "", /small to large/);
});

test("size feature: alone, with a range and a name, or off", () => {
  const d = toExtraDraft(INFO);
  d.size = { on: true, designSize: "10", low: "", high: "", styleId: "0", names: [] };
  assert.deepEqual(diffExtra(INFO, d).changes.sizeFeature, { designSize: 10, low: 0, high: 0, styleId: 0, names: [] });
  d.size = { ...d.size, low: "8", high: "14" };
  assert.match(diffExtra(INFO, d).problem ?? "", /name/);
  d.size.names = [{ language: "English (US)", value: "Text" }];
  assert.equal(diffExtra(INFO, d).changes.sizeFeature?.high, 14);
  d.size = { ...d.size, low: "12" };
  assert.match(diffExtra(INFO, d).problem ?? "", /below the design size/);
  const on = { ...INFO, sizeFeature: { designSize: 9, low: 0, high: 0, styleId: 0, names: [] } };
  const off = toExtraDraft(on);
  off.size.on = false;
  assert.equal(diffExtra(on, off).changes.sizeFeature, null);
});

test("style sets and mark classes are checked", () => {
  const d = toExtraDraft(INFO);
  d.styleSets = [{ language: "English (US)", tag: "ss01", value: "Round" }, { language: "English (US)", tag: "ss01", value: "Again" }];
  assert.match(diffExtra(INFO, d).problem ?? "", /twice/);
  d.styleSets = [{ language: "English (US)", tag: "ss01", value: "Round" }, { language: "English (US)", tag: "ss02", value: "" }];
  assert.deepEqual(diffExtra(INFO, d).changes.styleSetNames, [{ language: "English (US)", tag: "ss01", value: "Round" }]);
  d.marks = [{ name: "top", glyphs: "gravecomb, acutecomb gravecomb" }];
  assert.deepEqual(diffExtra(INFO, d, glyphs).changes.markClasses, [{ name: "top", glyphs: ["gravecomb", "acutecomb"] }]);
  d.marks = [{ name: "top", glyphs: "nope" }];
  assert.match(diffExtra(INFO, d, glyphs).problem ?? "", /no glyph named nope/);
  d.marks = [{ name: "two words", glyphs: "A" }];
  assert.match(diffExtra(INFO, d, glyphs).problem ?? "", /without spaces/);
  d.marks = [{ name: "", glyphs: "" }]; // an empty row is ignored
  assert.equal(diffExtra(INFO, d, glyphs).problem, null);
});

test("custom ranges start from the automatic ones and go back to null", () => {
  const d = toExtraDraft(INFO);
  assert.deepEqual(d.ranges, { custom: false, unicode: [0], codePages: [0] });
  d.ranges = { custom: true, unicode: [9, 0], codePages: [0] };
  assert.deepEqual(diffExtra(INFO, d).changes.os2Ranges, { unicode: [0, 9], codePages: [0] });
  const custom = { ...INFO, os2Ranges: { unicode: [0, 9], codePages: [0] } };
  const back = toExtraDraft(custom);
  back.ranges.custom = false;
  assert.equal(diffExtra(custom, back).changes.os2Ranges, null);
});

test("gasp flags in another order are not a change", () => {
  const info = { ...INFO, gasp: { version: 1, ranges: [{ ppem: 65535, flags: ["symmetric-smoothing", "gridfit+smoothing", "antialias", "gridfit"] }] } };
  assert.deepEqual(diffExtra(info, toExtraDraft(info)).changes, {});
});

test("custom ranges with the keys in another order are not a change", () => {
  const info = { ...INFO, os2Ranges: { codePages: [0], unicode: [0, 7] } as { unicode: number[]; codePages: number[] } };
  assert.deepEqual(diffExtra(info, toExtraDraft(info)).changes, {});
});
