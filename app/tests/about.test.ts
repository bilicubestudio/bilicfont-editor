import test from "node:test";
import assert from "node:assert/strict";
import { engineLabel } from "../src/about.ts";

test("the engine indicator names the FontForge version in its tooltip, not its label", () => {
  assert.deepEqual(engineLabel("ready", "20251009"), { text: "Engine ready", title: "Engine: FontForge 20251009" });
  assert.equal(engineLabel("starting", null).text, "Starting engine…");
  assert.equal(engineLabel("down", null).title, "Engine: FontForge");
  assert.ok(!engineLabel("ready", "20251009").text.includes("FontForge"));
});

test("the component table of the notices file becomes plain rows", async () => {
  const { parseComponents } = await import("../src/about.ts");
  const md = [
    "# Third-party notices", "", "Intro with a | pipe? no.", "",
    "| Component | Use | License |", "|---|---|---|",
    "| [FontForge](https://fontforge.org) | font engine (`libfontforge`) | GPL-3.0-or-later |",
    "| Python | runtime | PSF License 2.0 |", "", "After the table.", "| Not | a | row |",
  ].join("\n");
  assert.deepEqual(parseComponents(md), [
    { name: "FontForge", use: "font engine (libfontforge)", license: "GPL-3.0-or-later" },
    { name: "Python", use: "runtime", license: "PSF License 2.0" },
  ]);
});

test("the real notices file lists FontForge, fontTools and Tauri", async () => {
  const { readFileSync } = await import("node:fs");
  const { parseComponents } = await import("../src/about.ts");
  const names = parseComponents(readFileSync(new URL("../../THIRD-PARTY-NOTICES.md", import.meta.url), "utf8")).map((c) => c.name);
  for (const n of ["FontForge", "fontTools", "Tauri and its Rust dependencies"]) assert.ok(names.includes(n), n);
  assert.ok(names.length >= 15);
});
