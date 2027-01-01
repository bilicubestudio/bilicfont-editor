import assert from "node:assert/strict";
import test from "node:test";
import type { GlyphCell, GlyphGrid } from "../src/engine.ts";
import { keepUnchanged, mergeGrid, outlinesToFetch } from "../src/gridMerge.ts";

const cell = (name: string, svgPath?: string, width = 500): GlyphCell =>
  ({ name, unicode: null, width, hasComponents: false, color: null, ...(svgPath === undefined ? {} : { svgPath }) });
const grid = (glyphs: GlyphCell[], unitsPerEm = 1000): GlyphGrid => ({ fontId: "f1", unitsPerEm, ascent: 800, descent: 200, glyphs });
const bare = (g: GlyphCell): GlyphCell => {
  const { svgPath: _drop, ...rest } = g;
  return rest;
};

test("keepUnchanged keeps the old cell objects that did not change", () => {
  const old = grid([cell("A", "M0 0"), cell("B", "M1 1")]);
  const fresh = grid([cell("A", "M0 0"), cell("B", "M2 2"), cell("C", "")]);
  const out = keepUnchanged(old, fresh);
  assert.equal(out.glyphs[0], old.glyphs[0]);
  assert.equal(out.glyphs[1], fresh.glyphs[1]);
  assert.equal(out.glyphs[2], fresh.glyphs[2]);
});

test("keepUnchanged gives back the old grid when nothing changed", () => {
  const old = grid([cell("A", "M0 0")]);
  assert.equal(keepUnchanged(old, grid([cell("A", "M0 0")])), old);
  assert.equal(keepUnchanged(null, old), old);
});

test("keepUnchanged takes the fresh grid whole when the em changed", () => {
  const old = grid([cell("A", "M0 0")]);
  const fresh = grid([cell("A", "M0 0")], 2048);
  assert.equal(keepUnchanged(old, fresh), fresh);
});

test("outlinesToFetch asks for the named glyphs and the new ones only", () => {
  const old = grid([cell("A", "M0 0"), cell("B", "M1 1"), cell("old", "")]);
  const list = grid([cell("A"), cell("B"), cell("new"), cell("renamed")]);
  assert.deepEqual(outlinesToFetch(old, list, ["B", "old", "renamed"]), ["B", "new", "renamed"]);
  assert.equal(outlinesToFetch(old, grid(list.glyphs, 2048), ["B"]), null);
});

test("mergeGrid follows the font's order, reuses outlines and keeps unchanged cells", () => {
  const old = grid([cell("A", "M0 0"), cell("B", "M1 1"), cell("gone", "M9 9")]);
  const list = grid([cell("A"), cell("new"), cell("B")].map(bare));
  const out = mergeGrid(old, list, [cell("new", "M5 5")]);
  assert.deepEqual(out.glyphs.map((g) => g.name), ["A", "new", "B"]);
  assert.equal(out.glyphs[0], old.glyphs[0]);
  assert.equal(out.glyphs[2], old.glyphs[1]);
  assert.equal(out.glyphs[1].svgPath, "M5 5");
});

test("mergeGrid picks up a width or mark change on a glyph it did not fetch", () => {
  const old = grid([cell("A", "M0 0")]);
  const out = mergeGrid(old, grid([bare(cell("A", undefined, 600))]), []);
  assert.notEqual(out.glyphs[0], old.glyphs[0]);
  assert.equal(out.glyphs[0].width, 600);
  assert.equal(out.glyphs[0].svgPath, "M0 0");
});
