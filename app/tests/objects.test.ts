// The Objects panel (M21.2): the glyph as a list of groups and shapes, front first. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contour } from "../src/engine.ts";
import { rectangleContour, reverseContour } from "../src/editor/geometry.ts";
import { cleanName, listObjects, moveObject, renameObject, thumbnail } from "../src/editor/objects.ts";

const sq = (x: number, extra: Partial<Contour> = {}): Contour => ({ ...rectangleContour(x, 0, x + 100, 100), ...extra });
// An O: an outline and its counter, drawn the other way.
const ring = (x: number): Contour[] => [rectangleContour(x, 0, x + 300, 300), reverseContour(rectangleContour(x + 100, 100, x + 200, 200))];

test("objects are listed front first, a shape with its counters as one", () => {
  const objs = listObjects([...ring(0), sq(400), { closed: false, points: [{ x: 0, y: 0, type: "move" }, { x: 50, y: 50, type: "line" }] }]);
  assert.deepEqual(objs.map((o) => [o.kind, o.name, o.indices]), [["path", "Path", [3]], ["shape", "Shape", [2]], ["shape", "Shape", [0, 1]]]);
});

test("a group is one row with its shapes, where its frontmost shape is", () => {
  const objs = listObjects([sq(0, { group: "Group1" }), sq(200), sq(400, { group: "Group1", name: "dot" })]);
  assert.deepEqual(objs.map((o) => [o.kind, o.name, o.indices]), [["group", "Group1", [0, 2]], ["shape", "Shape", [1]]]);
  assert.deepEqual(objs[0].members.map((m) => [m.name, m.named, m.indices]), [["dot", true, [2]], ["Shape", false, [0]]]);
});

test("moving an object in the list moves its contours in the outline", () => {
  const cs = [sq(0), sq(200), sq(400)];
  // the back shape (0) in front of the front one (2): it goes last
  assert.deepEqual(moveObject(cs, [0], [2])!.map((c) => c.points[0].x), [200, 400, 0]);
  // to the back
  assert.deepEqual(moveObject(cs, [2], null)!.map((c) => c.points[0].x), [400, 0, 200]);
  // onto itself, or where it already is: nothing
  assert.equal(moveObject(cs, [1], [1]), null);
  assert.equal(moveObject(cs, [0], null), null);
});

test("renaming a group renames all its shapes; a taken name is refused", () => {
  const cs = [sq(0, { group: "Group1" }), sq(200, { group: "Group1" }), sq(400, { group: "Group2" })];
  const g = listObjects(cs).find((o) => o.name === "Group1")!;
  const r = renameObject(cs, g, "serifs") as Contour[];
  assert.deepEqual(r.map((c) => c.group), ["serifs", "serifs", "Group2"]);
  assert.equal(typeof renameObject(cs, g, "Group2"), "string");
  assert.equal(typeof renameObject(cs, g, "two words"), "string");
});

test("renaming a shape names its first contour; an empty name takes it away", () => {
  const cs = [sq(0, { name: "bar" })];
  const o = listObjects(cs)[0];
  assert.equal((renameObject(cs, o, "stem") as Contour[])[0].name, "stem");
  assert.ok(!("name" in (renameObject(cs, o, "  ") as Contour[])[0]));
  assert.equal(cleanName(' "x" '), null);
});

test("a thumbnail fits the object and points up", () => {
  const t = thumbnail([sq(0)])!;
  assert.equal(t.viewBox, "-8 -108 116 116");
  assert.match(t.d, /^M0 0/);
});

test("hide and lock set a flag on the picked shapes, and Show all takes it off everywhere", async () => {
  const { setFlag } = await import("../src/editor/objects.ts");
  const cs = [sq(0), sq(200), sq(400)];
  const hid = setFlag(cs, [0, 2], "hidden", true)!;
  assert.deepEqual(hid.map((c) => !!c.hidden), [true, false, true]);
  assert.equal(setFlag(hid, [0], "hidden", true), null); // already hidden: nothing changes
  const shown = setFlag(hid, null, "hidden", false)!;
  assert.ok(shown.every((c) => !("hidden" in c)));
  const locked = setFlag(cs, [1], "locked", true)!;
  assert.deepEqual(locked.map((c) => !!c.locked), [false, true, false]);
});
