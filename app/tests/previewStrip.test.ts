import test from "node:test";
import assert from "node:assert/strict";
import { contoursPathD, withLiveGlyph } from "../src/previewStrip.ts";
import type { Contour, Preview } from "../src/engine.ts";

const sq = (x: number, closed = true, stroke = false): Contour => ({
  closed,
  stroke,
  points: [
    { x, y: 0, type: "line" },
    { x, y: 100, type: "line" },
    { x: x + 100, y: 100, type: "line" },
    { x: x + 100, y: 0, type: "line" },
  ] as Contour["points"],
});

test("path data is y up and leaves out open paths and stroke skeletons", () => {
  const d = contoursPathD([sq(0), sq(200, false), sq(400, true, true)]);
  assert.match(d, /^M0 0L0 100L100 100L100 0/);
  assert.equal((d.match(/M/g) ?? []).length, 1);
  assert.ok(d.endsWith("Z"));
});

test("a wider live glyph moves the glyphs after it, on every line", () => {
  const g = (name: string, x: number, width: number) => ({ name, unicode: null, x, width, kern: 0, missing: false });
  const p: Preview = {
    unitsPerEm: 1000, ascent: 800, descent: 200, paths: { a: "old", b: "b" },
    lines: [
      { glyphs: [g("b", 0, 500), g("a", 500, 400), g("b", 900, 500), g("a", 1400, 400)], width: 1800 },
      { glyphs: [g("b", 0, 500)], width: 500 },
    ],
  };
  const live = withLiveGlyph(p, "a", "new", 450);
  assert.deepEqual(live.lines[0].glyphs.map((x) => [x.x, x.width]), [[0, 500], [500, 450], [950, 500], [1450, 450]]);
  assert.equal(live.lines[0].width, 1900);
  assert.equal(live.lines[1].width, 500);
  assert.equal(live.paths.a, "new");
  assert.equal(p.paths.a, "old");
});
