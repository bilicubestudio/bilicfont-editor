import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activate, BUILTIN_WORKSPACES, DEFAULT_LAYOUT, moveGroup, movePanel, normalize, normalizeWorkspaces, place, raise, setGroupFolded,
  visibleFloats, visibleGroups, type FloatGroup, type PanelId,
} from "../src/dock/layout.ts";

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
  assert.deepEqual(visibleGroups(l, false).map((g) => g.panels), [["glyph", "colors"], ["font", "kerning", "masters"]]);
  l = { ...l, active: activate(l, "align") };
  const first = visibleGroups(l, true)[0];
  assert.equal(first.active, "align");
  l = { ...l, folded: setGroupFolded(l, "pathfinder", true) };
  assert.equal(visibleGroups(l, true)[0].folded, true);
  l = { ...l, hidden: [...l.hidden, "align"] }; // the chosen tab closed: the first remaining one shows
  assert.equal(visibleGroups(l, true)[0].active, "transform");
});

test("place: a tab or a group floats out of the dock and docks back", () => {
  const l = { groups: [["transform", "align"], ["path"]] as PanelId[][], floats: [] as FloatGroup[] };
  const a = place(l, "tab", "align", { float: { x: 10, y: 20 } });
  assert.deepEqual(a.groups, [["transform"], ["path"]]);
  assert.deepEqual(a.floats, [{ panels: ["align"], x: 10, y: 20 }]);
  const b = place(a, "group", "align", { float: { x: 50, y: 60 } }); // moving a floating group keeps it whole
  assert.deepEqual(b.floats, [{ panels: ["align"], x: 50, y: 60 }]);
  const c = place(b, "group", "align", { join: "path", before: null });
  assert.deepEqual(c, { groups: [["transform"], ["path", "align"]], floats: [] });
  const d = place(l, "group", "path", { float: { x: 0, y: 0 } });
  assert.deepEqual(d, { groups: [["transform", "align"]], floats: [{ panels: ["path"], x: 0, y: 0 }] });
  const e = place(d, "tab", "path", { gap: "transform" });
  assert.deepEqual(e, { groups: [["path"], ["transform", "align"]], floats: [] });
  assert.equal(place(l, "group", "transform", { join: "align", before: null }), l); // onto itself: unchanged
});

test("normalize: floating groups are kept, and a panel lives in one place only", () => {
  const l = normalize({ groups: [["transform", "align"]], floats: [{ panels: ["align", "bogus"], x: 12.6, y: -4 }, { panels: [] }] });
  assert.deepEqual(l.floats, [{ panels: ["align"], x: 13, y: 0 }]);
  assert.deepEqual(l.groups[0].slice(0, 1), ["transform"]);
  assert.ok(!l.groups.flat().includes("align"));
  assert.equal(new Set([...l.groups.flat(), ...l.floats.flatMap((f) => f.panels)]).size, 16);
});

test("visible floats and raising one to the top", () => {
  const l = { ...DEFAULT_LAYOUT, floats: [{ panels: ["align" as PanelId], x: 1, y: 2 }, { panels: ["font" as PanelId], x: 3, y: 4 }] };
  assert.deepEqual(visibleFloats(l, false).map((f) => f.panels), [["font"]]); // align is an editor panel
  assert.deepEqual(raise(l.floats, "align").map((f) => f.panels[0]), ["font", "align"]);
  assert.equal(activate(l, "align").includes("align"), true);
});

test("workspaces: built-in names are reserved, names unique, layouts made safe", () => {
  const ws = normalizeWorkspaces([{ name: "Default", layout: {} }, { name: " Mine ", layout: { icons: true } }, { name: "mine" }, { name: "" }, 5]);
  assert.deepEqual(ws.map((w) => w.name), ["Mine"]);
  assert.equal(ws[0].layout.icons, true);
  assert.deepEqual(normalizeWorkspaces("junk"), []);
  assert.ok(BUILTIN_WORKSPACES.every((w) => normalize(w.layout).groups.flat().length === 16));
});

test("place: a tab joins a floating group, and leaving one empty removes it", () => {
  const l = { groups: [["transform", "align"]] as PanelId[][], floats: [{ panels: ["glyph"], x: 5, y: 5 }] as FloatGroup[] };
  const a = place(l, "tab", "align", { join: "glyph", before: "glyph" });
  assert.deepEqual(a, { groups: [["transform"]], floats: [{ panels: ["align", "glyph"], x: 5, y: 5 }] });
  const b = place(a, "tab", "align", { join: "transform", before: null });
  const c = place(b, "tab", "glyph", { gap: null });
  assert.deepEqual(c, { groups: [["transform", "align"], ["glyph"]], floats: [] });
});
