import assert from "node:assert/strict";
import test from "node:test";
import { TOOL_SLOTS, TOOLS } from "../src/components/glyphEditor/tools.ts";

test("every rail tool is in exactly one slot, and every slot tool is a rail tool", () => {
  const slotted = TOOL_SLOTS.flatMap((s) => s.tools);
  assert.equal(new Set(slotted).size, slotted.length, "no tool twice");
  assert.deepEqual([...slotted].sort(), TOOLS.map((t) => t.id).sort());
});
