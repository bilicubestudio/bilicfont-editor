import test from "node:test";
import assert from "node:assert/strict";
import { contextItems, usable } from "../src/contextMenu.ts";
import type { Item, Menu } from "../src/components/MenuBar.tsx";

const run = () => {};
const menus: Menu[] = [
  { title: "Edit", items: [{ label: "Cut", shortcut: "Ctrl+X", run }, { label: "Copy", run, disabled: true }, { label: "Paste", run }, { label: "Select", sub: [{ label: "All", run }] }] },
  { title: "Point", items: [{ label: "Convert to corner", shortcut: "Shift+C", run }, { label: "Join", run, disabled: true }] },
  { title: "Element", items: [{ label: "Overlap", sub: [{ label: "Remove overlap", run }, "sep", { label: "Unite", run, disabled: true }] }] },
  { title: "Glyph", items: [{ label: "Rename a…", shortcut: "F2", run }, { label: "Duplicate", run }, { label: "Delete", run }] },
];

test("separators collapse and disabled entries drop out, submenus too", () => {
  const items: Item[] = ["sep", { label: "A", run }, "sep", "sep", { label: "B", run, disabled: true }, "sep", { label: "S", sub: [{ label: "x", run, disabled: true }] }];
  assert.deepEqual(usable(items).map((i) => (i === "sep" ? "-" : i.label)), ["A"]);
});

test("the canvas menu follows the selection and keeps the menu bar's shortcuts", () => {
  const sel = contextItems(menus, "canvas", 3);
  const labels = sel.map((i) => (i === "sep" ? "-" : i.label));
  assert.deepEqual(labels, ["Cut", "Paste", "-", "Convert to corner", "-", "Overlap"]);
  assert.equal((sel[3] as { shortcut?: string }).shortcut, "Shift+C");
  const overlap = sel[5] as { sub: Item[] };
  assert.deepEqual(overlap.sub.map((i) => (i === "sep" ? "-" : i.label)), ["Remove overlap"]);
  const none = contextItems(menus, "canvas", 0).map((i) => (i === "sep" ? "-" : i.label));
  assert.deepEqual(none, ["Paste", "Select", "-", "Remove overlap"]);
});

test("the grid menu matches labels by their start", () => {
  const g = contextItems(menus, "grid", 0).map((i) => (i === "sep" ? "-" : i.label));
  assert.deepEqual(g, ["Rename a…", "Duplicate", "Delete"]);
});
