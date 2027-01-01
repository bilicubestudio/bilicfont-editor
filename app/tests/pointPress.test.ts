import { test } from "node:test";
import assert from "node:assert/strict";
import { pressPoint } from "../src/components/glyphEditor/pointPress.ts";

const all = new Set(["0:0", "0:1", "0:2", "0:3"]); // anchors 0:0 and 0:3, handles 0:1 and 0:2

test("a handle is grabbed on its own even when the whole contour is picked", () => {
  const r = pressPoint(all, "0:1", false, false);
  assert.equal(r.drag, "handle");
  assert.deepEqual([...r.sel], ["0:1"]);
});

test("an anchor already picked moves with the others (a plain click keeps only it); one not picked becomes the only one", () => {
  assert.deepEqual(pressPoint(all, "0:3", true, false), { sel: all, drag: "move", solo: "0:3" });
  assert.deepEqual(pressPoint(new Set(["0:3"]), "0:3", true, false), { sel: new Set(["0:3"]), drag: "move" });
  assert.deepEqual(pressPoint(new Set(["0:0"]), "0:3", true, false), { sel: new Set(["0:3"]), drag: "move" });
});

test("shift adds a point or takes it out", () => {
  assert.deepEqual(pressPoint(new Set(["0:0"]), "0:3", true, true), { sel: new Set(["0:0", "0:3"]), drag: "move" });
  assert.deepEqual(pressPoint(all, "0:1", false, true), { sel: new Set(["0:0", "0:2", "0:3"]), drag: "none" });
  assert.deepEqual(pressPoint(new Set(), "0:1", false, true), { sel: new Set(["0:1"]), drag: "handle" });
});

test("a handle picked with Direct Selection picks its whole contour for the Selection tool", async () => {
  const { contourKeys, selectedContours } = await import("../src/editor/geometry.ts");
  const pt = (x: number, type: string) => ({ x, y: 0, type });
  const contours = [
    { closed: false, points: [pt(0, "line"), pt(1, "offcurve"), pt(2, "offcurve"), pt(3, "curve")] },
    { closed: true, points: [pt(0, "line"), pt(1, "line")] },
  ] as never;
  assert.deepEqual([...contourKeys(contours, selectedContours(new Set(["0:1"])))], ["0:0", "0:1", "0:2", "0:3"]);
});

test("just outside a corner of the box rotates, named by the corner on screen", async () => {
  const { hitTransformBox } = await import("../src/editor/transform.ts");
  // Font units y up, screen y down: box 0..100 both ways, drawn at 1:1 with y flipped.
  const screen = (p: { x: number; y: number }) => ({ x: p.x, y: 100 - p.y });
  const box = [0, 0, 100, 100] as [number, number, number, number];
  assert.deepEqual(hitTransformBox(box, screen, 112, -12, 6), { kind: "rotate", corner: "ne" });
  assert.deepEqual(hitTransformBox(box, screen, -12, 112, 6), { kind: "rotate", corner: "sw" });
  assert.deepEqual(hitTransformBox(box, screen, 100, 0, 6), { kind: "handle", handle: "ne" });
  assert.equal(hitTransformBox(box, screen, 160, -60, 6), null);
});
