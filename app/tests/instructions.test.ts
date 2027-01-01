import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCvt } from "../src/editor/cvt.ts";

test("control values read as whole numbers, spaces or commas between them", () => {
  assert.deepEqual(parseCvt("0 88, -12\n633"), [0, 88, -12, 633]);
  assert.deepEqual(parseCvt("  "), []);
  assert.match(parseCvt("10 1.5") as string, /whole numbers/);
  assert.match(parseCvt("40000") as string, /-32768 to 32767/);
});
