import { test } from "node:test";
import assert from "node:assert/strict";
import { errorText } from "../src/errorText.ts";

test("errorText shows an Error's message, or its name when it has none", () => {
  assert.equal(errorText(new ReferenceError("sampleText is not defined")), "sampleText is not defined");
  assert.equal(errorText(new TypeError()), "TypeError");
});

test("errorText shows strings as they are and other values as text", () => {
  assert.equal(errorText("broken"), "broken");
  assert.equal(errorText({ code: 3 }), '{"code":3}');
  assert.equal(errorText(undefined), "undefined");
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  assert.equal(errorText(loop), "[object Object]");
});
