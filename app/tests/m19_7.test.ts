import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PREFS, readPrefs } from "../src/prefs.ts";
import { classify, logLevel } from "../src/warnings.ts";
import { GUIDE, parseGuide, parseSpans, searchGuide } from "../src/help/guide.ts";

test("preferences: bad or missing values fall back to defaults", () => {
  assert.deepEqual(readPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(readPrefs("not json"), DEFAULT_PREFS);
  assert.deepEqual(readPrefs('{"autosaveMinutes":7,"checkUpdates":"yes"}'), DEFAULT_PREFS);
  assert.deepEqual(readPrefs('{"autosaveMinutes":0,"showWarnings":true}'), { ...DEFAULT_PREFS, autosaveMinutes: 0, showWarnings: true });
});

test("warnings: levels and tracebacks", () => {
  assert.equal(logLevel("Internal Error (overlap) in a: Winding number did not return to 0"), "error");
  assert.equal(logLevel("Warning: glyph name too long"), "warning");
  assert.equal(logLevel("Loading font"), "info");
  const lines = classify(["Traceback (most recent call last):", '  File "x.py", line 1', "ValueError: bad", "done"]);
  assert.deepEqual(lines.map((l) => l.level), ["error", "error", "error", "info"]);
  const wrapped = classify(["Bad sfd file. Glyph uni0401 has width 1367 even though it should be", "  bound to the width of E which is 1366.", "ok"]);
  assert.deepEqual(wrapped.map((l) => l.level), ["warning", "warning", "info"]);
  assert.equal(classify(["  carried on"], "error")[0].level, "error");
});

test("guide: blocks, spans and search", () => {
  const blocks = parseGuide("Intro line.\n\n### Head\n- one `Ctrl+S`\n- two\nAfter.");
  assert.deepEqual(blocks.map((b) => b.kind), ["p", "h", "ul", "p"]);
  assert.deepEqual(parseSpans("Press `F1` for **help**"), [
    { kind: "text", text: "Press " },
    { kind: "key", text: "F1" },
    { kind: "text", text: " for " },
    { kind: "bold", text: "help" },
  ]);
  assert.equal(searchGuide("").length, GUIDE.length);
  assert.ok(searchGuide("kerning groups").some((t) => t.id === "spacing"));
  assert.equal(searchGuide("zzzz nothing").length, 0);
  // Every topic parses into something and has a unique id.
  assert.equal(new Set(GUIDE.map((t) => t.id)).size, GUIDE.length);
  for (const t of GUIDE) assert.ok(parseGuide(t.body).length > 1, t.id);
});

test("shortcuts: a key moves to the action that takes it, and reset brings the preset back", async () => {
  const store = new Map<string, string>();
  (globalThis as any).localStorage ??= {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  const km = await import("../src/editor/keymap.ts");
  km.resetBinding();
  assert.equal(km.actionWith("p"), "tool.pen");
  km.setBinding("tool.hand", "p");
  assert.deepEqual(km.keymap()["tool.hand"], ["p"]);
  assert.deepEqual(km.keymap()["tool.pen"], []);
  assert.ok(km.isCustom("tool.pen") && km.isCustom("tool.hand"));
  km.resetBinding("tool.pen");
  assert.deepEqual(km.keymap()["tool.pen"], ["p"]);
  assert.deepEqual(km.keymap()["tool.hand"], [], "the key is never on two actions");
  km.resetBinding();
  assert.deepEqual(km.keymap()["tool.hand"], ["h"]);
  assert.equal(km.isCustom("tool.hand"), false);
});
