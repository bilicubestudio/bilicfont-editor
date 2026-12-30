import { test } from "node:test";
import assert from "node:assert/strict";
import { activate, DEFAULT_LAYOUT, moveGroup, movePanel, normalize, setGroupFolded, visibleGroups } from "../src/dock/layout.ts";

test("normalize: nothing stored gives the default layout", () => {
  assert.deepEqual(normalize(null), DEFAULT_LAYOUT);
  assert.deepEqual(normalize("junk"), DEFAULT_LAYOUT);
});

test("normalize: a layout from before groups takes the default groups, keeping closed panels and icon mode", () => {
  const l = normalize({ order: ["font", "transform"], hidden: ["align"], folded: ["metrics"], icons: true });
  assert.deepEqual(l.groups, DEFAULT_LAYOUT.groups);
  assert.deepEqual(l.folded, []);
  assert.deepEqual(l.hidden, ["align"]);
  assert.equal(l.icons, true);
});

test("normalize: unknown or repeated panels go, each panel lives in one group", () => {
  const l = normalize({ groups: [["transform", "bogus", "align"], ["align", "path"], []] });
  assert.deepEqual(l.groups[0].slice(0, 2), ["transform", "align"]); // pathfinder, missing, joins its mates
  assert.deepEqual(l.groups[1].slice(0, 1), ["path"]);
  assert.equal(new Set(l.groups.flat()).size, l.groups.flat().length);
});

test("movePanel: into another group's tabs, or into a gap as a group of its own", () => {
  const g = [["transform", "align"], ["path"], ["font"]] as const;
  const groups = g.map((x) => [...x]);
  assert.deepEqual(movePanel(groups, "align", { join: "path", before: null }), [["transform"], ["path", "align"], ["font"]]);
  assert.deepEqual(movePanel(groups, "font", { join: "transform", before: "align" }), [["transform", "font", "align"], ["path"]]);
  assert.deepEqual(movePanel(groups, "align", { gap: "font" }), [["transform"], ["path"], ["align"], ["font"]]);
  assert.deepEqual(movePanel(groups, "transform", { gap: null }), [["align"], ["path"], ["font"], ["transform"]]);
  // Dropped in the gap above its own lone group: nothing changes.
  assert.deepEqual(movePanel(groups, "path", { gap: "path" }), groups);
});

test("moveGroup: a whole group to another gap", () => {
  const groups = [["transform", "align"], ["path"], ["font"]] as ("transform" | "align" | "path" | "font")[][];
  assert.deepEqual(moveGroup(groups, "path", "transform"), [["path"], ["transform", "align"], ["font"]]);
  assert.deepEqual(moveGroup(groups, "align", null), [["path"], ["font"], ["transform", "align"]]);
  assert.deepEqual(moveGroup(groups, "align", "transform"), groups);
});

test("visible groups: chosen tab, folding, closed and editor-only panels", () => {
  let l = { ...DEFAULT_LAYOUT, hidden: ["metrics" as const] };
  assert.deepEqual(visibleGroups(l, false).map((g) => g.panels), [["glyph"], ["font"]]);
  l = { ...l, active: activate(l, "align") };
  const first = visibleGroups(l, true)[0];
  assert.equal(first.active, "align");
  l = { ...l, folded: setGroupFolded(l, "pathfinder", true) };
  assert.equal(visibleGroups(l, true)[0].folded, true);
  l = { ...l, hidden: [...l.hidden, "align"] }; // the chosen tab closed: the first remaining one shows
  assert.equal(visibleGroups(l, true)[0].active, "transform");
});
