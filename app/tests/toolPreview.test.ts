import assert from "node:assert/strict";
import test from "node:test";
import { ILLUSTRATOR } from "../src/editor/keymap.ts";
import { placePreviewCard, TOOL_PREVIEW_TEXT } from "../src/editor/toolPreview.ts";

const card = { width: 248, height: 214 };
const view = { width: 1200, height: 800 };

test("every tool in the keymap has preview text of one or two short sentences", () => {
  const tools = Object.keys(ILLUSTRATOR).filter((k) => k.startsWith("tool.")).map((k) => k.slice(5));
  assert.deepEqual(Object.keys(TOOL_PREVIEW_TEXT).sort(), tools.sort());
  for (const [id, text] of Object.entries(TOOL_PREVIEW_TEXT)) {
    const sentences = text.split(/(?<=\.)\s+/).filter(Boolean);
    assert.ok(sentences.length >= 1 && sentences.length <= 2, `${id}: ${sentences.length} sentences`);
    assert.ok(text.length <= 120, `${id} is ${text.length} characters`);
    assert.match(text, /\.$/, `${id} ends with a full stop`);
  }
});

test("the card opens to the right of the tool, level with its top", () => {
  assert.deepEqual(placePreviewCard({ left: 4, top: 120, right: 34, bottom: 150 }, card, view), { x: 42, y: 120 });
});

test("a tool near the bottom moves the card up so it stays in the window", () => {
  const p = placePreviewCard({ left: 4, top: 760, right: 34, bottom: 790 }, card, view);
  assert.equal(p.y, 800 - 8 - 214);
  assert.equal(p.x, 42);
});

test("with no room on the right the card goes on the left of the tool", () => {
  assert.deepEqual(placePreviewCard({ left: 1100, top: 50, right: 1130, bottom: 80 }, card, view), { x: 1100 - 8 - 248, y: 50 });
});

test("a window smaller than the card keeps the card's top left corner inside", () => {
  const p = placePreviewCard({ left: 4, top: 100, right: 34, bottom: 130 }, card, { width: 200, height: 150 });
  assert.deepEqual(p, { x: 8, y: 8 });
});
