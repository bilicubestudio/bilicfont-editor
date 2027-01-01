import { test } from "node:test";
import assert from "node:assert/strict";
import { newStep, toSteps } from "../src/glyphTransform.ts";

test("steps become glyphs.transform steps in order", () => {
  const move = { ...newStep("move"), x: "10", y: "-5" };
  const r = toSteps([{ ...newStep("scale"), x: "200" }, move, { ...newStep("flip"), axis: "vertical" }, { ...newStep("rotate"), angle: "15,5" }]);
  assert.equal(r.problem, null);
  assert.deepEqual(r.steps, [
    { op: "scale", x: 200, y: 100 },
    { op: "move", dx: 10, dy: -5 },
    { op: "flip", axis: "vertical" },
    { op: "rotate", angle: 15.5 },
  ]);
});

test("bad values are named with their step", () => {
  assert.match(toSteps([newStep("move"), { ...newStep("scale"), y: "0" }]).problem ?? "", /^Step 2: a scale of 0%/);
  assert.match(toSteps([{ ...newStep("skew"), x: "" }]).problem ?? "", /^both values/);
  assert.match(toSteps([{ ...newStep("rotate3d"), y: "90" }]).problem ?? "", /edge-on/);
  assert.equal(toSteps([]).problem, "Add a step.");
  assert.equal(toSteps([newStep("scale"), newStep("move")]).problem, "These steps leave the glyphs as they are.");
});
