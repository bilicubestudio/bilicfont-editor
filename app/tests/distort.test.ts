import test from "node:test";
import assert from "node:assert/strict";
import { componentsNote, fontLabel, formulaPresets, matchFonts, missingNote, outlineBox, parseNum, perspectiveProblem } from "../src/distort.ts";
import type { Contour, DistortResult, SystemFont } from "../src/engine.ts";

test("formula presets follow the em", () => {
  const p = formulaPresets(2000);
  assert.deepEqual(p.map((x) => x.label), ["Slant", "Wave", "Narrow top", "Arch"]);
  assert.equal(p[1].x, "x + sin(y/167)*50");
  assert.equal(p[2].x, "500 + (x - 500)*(1 - y/4000)");
  assert.ok(p.every((x) => !x.x.includes("NaN") && !x.y.includes("NaN")));
});

test("numbers as typed", () => {
  assert.equal(parseNum(" 12 "), 12);
  assert.equal(parseNum("-7.5"), -7.5);
  assert.equal(parseNum("0,5"), 0.5);
  assert.equal(parseNum(".5"), 0.5);
  assert.equal(parseNum(""), null);
  assert.equal(parseNum("1e3"), null);
  assert.equal(parseNum("12px"), null);
});

test("perspective fields", () => {
  const ok = { tilt: "30", turn: "0", distance: "2000" };
  assert.equal(perspectiveProblem(ok, 1000), null);
  assert.match(perspectiveProblem({ ...ok, tilt: "x" }, 1000)!, /numbers of degrees/);
  assert.match(perspectiveProblem({ ...ok, turn: "81" }, 1000)!, /between -80° and 80°/);
  assert.match(perspectiveProblem({ ...ok, tilt: "0" }, 1000)!, /tilt or a turn/);
  assert.match(perspectiveProblem({ ...ok, distance: "100" }, 1000)!, /between 250 and 1000000 units/);
  assert.match(perspectiveProblem({ ...ok, distance: "" }, 1000)!, /number of units/);
});

test("the components note", () => {
  const r = (components: string[]): DistortResult => ({ glyphs: [], components, preview: [] });
  assert.equal(componentsNote(null), "");
  assert.equal(componentsNote(r([])), "");
  assert.equal(componentsNote(r(["Aacute"])), "Components in Aacute become outlines: components can't bend. Undo brings them back.");
  assert.match(componentsNote(r(["a", "b", "c", "d", "e"])), /^Components in a, b, c and 2 more become/);
});

test("the preview box", () => {
  const c = (pts: [number, number][]): Contour => ({ closed: true, points: pts.map(([x, y]) => ({ x, y, type: "line" })) } as Contour);
  assert.equal(outlineBox([[]]), null);
  const b = outlineBox([[c([[100, 0], [500, 700]])], [c([[0, -100], [10, 10]])]])!;
  // 500 × 800 plus 6% of the larger side + 1 on every edge
  assert.deepEqual(b, { x: -49, y: -149, w: 598, h: 898 });
  const w = outlineBox([[c([[100, 0], [200, 100]])]], 600)!;
  assert.ok(w.x < 0 && w.x + w.w > 600);
});

test("finding installed fonts", () => {
  const f = (family: string, style: string, name: string, index: number | null = null): SystemFont => ({ path: `C:/Fonts/${name}.ttf`, index, family, style, name });
  const fonts = [f("Georgia", "Regular", "Georgia"), f("Georgia", "Bold Italic", "Georgia Bold Italic"), f("Cambria", "Regular", "Cambria", 0)];
  assert.equal(matchFonts(fonts, "").length, 3);
  assert.deepEqual(matchFonts(fonts, "geo ital").map((x) => x.name), ["Georgia Bold Italic"]);
  assert.deepEqual(matchFonts(fonts, "CAMB").map((x) => x.name), ["Cambria"]);
  assert.equal(fontLabel(fonts[0]), "Georgia");
  assert.equal(fontLabel(fonts[1]), "Georgia Bold Italic");
  assert.equal(fontLabel(f("Foo", "Light", "Foo")), "Foo Light");
});

test("the missing characters note", () => {
  assert.equal(missingNote([]), "");
  assert.equal(missingNote(["€", "漢"]), "Not in that font, left out: € 漢");
});
