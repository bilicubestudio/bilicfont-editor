import test from "node:test";
import assert from "node:assert/strict";
import { engineLabel } from "../src/about.ts";

test("the engine indicator names the FontForge version in its tooltip, not its label", () => {
  assert.deepEqual(engineLabel("ready", "20251009"), { text: "Engine ready", title: "Engine: FontForge 20251009" });
  assert.equal(engineLabel("starting", null).text, "Starting engine…");
  assert.equal(engineLabel("down", null).title, "Engine: FontForge");
  assert.ok(!engineLabel("ready", "20251009").text.includes("FontForge"));
});
