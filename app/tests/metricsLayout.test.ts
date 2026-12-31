import test from "node:test";
import assert from "node:assert/strict";
import { packSlots } from "../src/metricsLayout.ts";

test("slots that fit stay where they are", () => {
  assert.deepEqual(packSlots([{ center: 50, width: 40 }, { center: 150, width: 40 }]), [30, 130]);
});

test("touching slots move apart as a group around their centers", () => {
  // Two 40 px fields both wanting x=100: they straddle it, 2 px apart.
  assert.deepEqual(packSlots([{ center: 100, width: 40 }, { center: 100, width: 40 }]), [59, 101]);
  // A chain of three crowded fields never overlaps, and a far field is left alone.
  const lefts = packSlots([{ center: 100, width: 40 }, { center: 110, width: 40 }, { center: 120, width: 40 }, { center: 400, width: 40 }]);
  for (let i = 1; i < 3; i++) assert.ok(lefts[i] >= lefts[i - 1] + 42 - 1e-9);
  assert.equal(lefts[1] + 20, 110); // the group is centered on its middle field
  assert.equal(lefts[3], 380);
});

test("the first group never starts before the minimum", () => {
  assert.deepEqual(packSlots([{ center: 5, width: 40 }, { center: 10, width: 40 }], 2, 0), [0, 42]);
});
