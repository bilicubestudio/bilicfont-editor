// Element > Group (M21.1): contours sharing a group name pick, copy and take apart as one. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import {
  duplicateContours, freshGroupName, groupContours, groupMembers, rectangleContour, regroupCopies, ungroupContours, withGroups,
} from "../src/editor/geometry.ts";

const sq = (x: number, group?: string): Contour => ({ ...rectangleContour(x, 0, x + 100, 100), ...(group ? { group } : {}) });

test("grouping picked shapes gives them one new group name", () => {
  const r = groupContours([sq(0), sq(200), sq(400)], [0, 2])!;
  assert.equal(r.name, "Group1");
  assert.deepEqual(r.contours.map((c) => c.group), ["Group1", undefined, "Group1"]);
  assert.equal(groupContours([sq(0), sq(200)], [1]), null); // one shape is no group
});

test("grouping a group with another shape merges them into one group", () => {
  const r = groupContours([sq(0, "Group1"), sq(200, "Group1"), sq(400)], [0, 2])!;
  assert.equal(r.name, "Group2");
  assert.deepEqual(r.contours.map((c) => c.group), ["Group2", "Group2", "Group2"]);
});

test("a click on one shape of a group picks the whole group", () => {
  const cs = [sq(0, "Group1"), sq(200), sq(400, "Group1")];
  assert.deepEqual(groupMembers(cs, 2), [0, 2]);
  assert.deepEqual(withGroups(cs, [0]), [0, 2]);
  assert.deepEqual(withGroups(cs, [1]), [1]);
});

test("ungroup takes apart every group a picked shape is in", () => {
  const next = ungroupContours([sq(0, "Group1"), sq(200, "Group1"), sq(400, "Group2")], [0])!;
  assert.deepEqual(next.map((c) => c.group), [undefined, undefined, "Group2"]);
  assert.ok(!("group" in next[0]));
  assert.equal(ungroupContours([sq(0)], [0]), null);
});

test("a copied group is a new group, as in Illustrator", () => {
  const cs = [sq(0, "Group1"), sq(200, "Group1")];
  const d = duplicateContours(cs, [0, 1]);
  assert.deepEqual(d.contours.map((c) => c.group), ["Group1", "Group1", "Group2", "Group2"]);
  assert.equal(freshGroupName(d.contours), "Group3");
  // pasting: each group among the pasted shapes gets its own new name
  assert.deepEqual(regroupCopies(cs, [sq(0, "Group1"), sq(9, "Group5"), sq(20)]).map((c) => c.group), ["Group2", "Group3", undefined]);
});

test("align moves a group as one object, keeping the gap inside it", async () => {
  const { alignSelection } = await import("../src/editor/align.ts");
  const { contourKeys } = await import("../src/editor/geometry.ts");
  // a group of two squares at 0 and 200, and a loose square at 500; align left
  const cs = [sq(0, "Group1"), sq(200, "Group1"), { ...rectangleContour(500, 300, 600, 400) }];
  const out = alignSelection(cs, contourKeys(cs, [0, 1, 2]), "left", [0, 0, 1000, 700]);
  assert.deepEqual(out.map((c) => Math.min(...c.points.map((p) => p.x))), [0, 200, 0]);
});
