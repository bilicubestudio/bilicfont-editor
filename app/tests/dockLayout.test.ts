import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAYOUT, moveTo, normalize, visiblePanels } from "../src/dock/layout.ts";

test("normalize: nothing stored gives the default layout", () => {
  assert.deepEqual(normalize(null), DEFAULT_LAYOUT);
  assert.deepEqual(normalize("junk"), DEFAULT_LAYOUT);
});

test("normalize: unknown panels go, missing ones come back after their default neighbour", () => {
  const l = normalize({ order: ["font", "bogus", "transform", "font"], hidden: ["align", "nope"], folded: [], icons: true });
  assert.equal(l.order.length, DEFAULT_LAYOUT.order.length);
  assert.equal(l.order[0], "font"); // the stored order is kept
  assert.ok(l.order.indexOf("align") === l.order.indexOf("transform") + 1); // align follows transform by default
  assert.deepEqual(l.hidden, ["align"]);
  assert.deepEqual(l.folded, []);
  assert.equal(l.icons, true);
});

test("moveTo: before another panel, or last", () => {
  const order = ["transform", "align", "path"] as const;
  assert.deepEqual(moveTo([...order], "path", "transform"), ["path", "transform", "align"]);
  assert.deepEqual(moveTo([...order], "transform", null), ["align", "path", "transform"]);
  assert.deepEqual(moveTo([...order], "align", "align"), [...order]);
});

test("visible panels: closed ones hidden, editor panels only while a glyph is open", () => {
  const l = { ...DEFAULT_LAYOUT, hidden: ["metrics" as const] };
  assert.deepEqual(visiblePanels(l, false), ["glyph", "font"]);
  assert.ok(visiblePanels(l, true).includes("transform"));
  assert.ok(!visiblePanels(l, true).includes("metrics"));
});
