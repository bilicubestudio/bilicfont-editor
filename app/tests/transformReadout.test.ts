import assert from "node:assert/strict";
import test from "node:test";
import { transformReadout } from "../src/editor/transform.ts";
import { rotation, scaling } from "../src/editor/geometry.ts";

test("the readout shows one percentage for an even scale, W and H otherwise, and degrees for a rotation", () => {
  assert.equal(transformReadout("scale", scaling(1.2, 1.2)), "120%");
  assert.equal(transformReadout("scale", scaling(1.5, 0.75)), "W 150%  H 75%");
  assert.equal(transformReadout("scale", scaling(-1, 1)), "W -100%  H 100%");
  assert.equal(transformReadout("rotate", rotation(30)), "30°");
  assert.equal(transformReadout("rotate", rotation(-45.04)), "-45°");
});
