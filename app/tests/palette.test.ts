import test from "node:test";
import assert from "node:assert/strict";
import { commandsOf, findGlyphs, glyphQuery, search } from "../src/palette.ts";
import type { Menu } from "../src/components/MenuBar.tsx";

const run = () => {};
const menus: Menu[] = [
  { title: "Edit", items: [{ label: "Copy", shortcut: "Ctrl+C", run }, { label: "Cut", run, disabled: true }, "sep", { label: "Select", sub: [{ label: "All", run }, { label: "Invert", run }] }] },
  { title: "Glyph", items: [{ label: "Copy outline", run }, { label: "Remove overlap", run }] },
  { title: "MM", later: "later", items: [{ label: "Create masters…", run }] },
];

test("commands come from the menu bar: enabled items, submenu paths, no menus that aren't built", () => {
  const labels = commandsOf(menus).map((c) => c.label);
  assert.deepEqual(labels, ["Copy", "Select › All", "Select › Invert", "Copy outline", "Remove overlap"]);
});

test("search ranks word starts and short labels first, and knows the menu name", () => {
  const cmds = commandsOf(menus);
  assert.equal(search(cmds, "copy")[0].label, "Copy");
  assert.equal(search(cmds, "rov")[0].label, "Remove overlap");
  assert.equal(search(cmds, "sel all")[0].label, "Select › All");
  assert.equal(search(cmds, "edit inv")[0].label, "Select › Invert");
  assert.equal(search(cmds, "zzz").length, 0);
  // Scattered letters must start at a word; a piece of a word in one go may be anywhere.
  assert.equal(search(cmds, "lct").length, 0);
  assert.equal(search(cmds, "ect").length, 2);
});

test("glyph jumps: > by character, / by name", () => {
  const glyphs = [{ name: "a", unicode: 97 }, { name: "aacute", unicode: 225 }, { name: "Aacute", unicode: 193 }, { name: "b", unicode: 98 }];
  assert.equal(glyphQuery("copy"), null);
  assert.deepEqual(findGlyphs(glyphs, glyphQuery(">á")!).map((g) => g.name), ["aacute"]);
  assert.deepEqual(findGlyphs(glyphs, glyphQuery("/aac")!).map((g) => g.name), ["aacute", "Aacute"]);
  assert.deepEqual(findGlyphs(glyphs, glyphQuery("/a")!).map((g) => g.name), ["a", "aacute", "Aacute"]);
});
