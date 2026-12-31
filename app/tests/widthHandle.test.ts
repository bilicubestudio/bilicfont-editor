// The advance width moves only by its handle under the line, not by clicking anywhere along it.
import assert from "node:assert/strict";
import test from "node:test";
import { onWidthHandle, widthHandleAt } from "../src/editor/widthHandle.ts";

const view = { scale: 0.5, ox: 100, oy: 400 };
const [width, descent, upm] = [600, 200, 1000];

test("the handle sits under the foot of the width line", () => {
  const h = widthHandleAt(view, width, descent, upm);
  assert.equal(h.x, 400); // 100 + 600 x 0.5
  assert.ok(h.y > 400 + (200 + 100) * 0.5, "below the line's foot");
  assert.ok(onWidthHandle(h.x, h.y, view, width, descent, upm));
  assert.ok(onWidthHandle(h.x + 6, h.y - 6, view, width, descent, upm));
});

test("clicks along the line itself, at any height, don't grab it", () => {
  for (const y of [400 - 700 * 0.5, 400 - 500 * 0.5, 400, 400 + 200 * 0.5]) {
    for (const dx of [-3, 0, 3]) assert.equal(onWidthHandle(400 + dx, y, view, width, descent, upm), false, `${dx}, ${y}`);
  }
});

test("the handle follows zoom, pan and the width", () => {
  const zoomed = { scale: 2, ox: -50, oy: 900 };
  const h = widthHandleAt(zoomed, 450, descent, upm);
  assert.equal(h.x, -50 + 900);
  assert.ok(onWidthHandle(h.x, h.y, zoomed, 450, descent, upm));
  assert.equal(onWidthHandle(h.x + 12, h.y, zoomed, 450, descent, upm), false);
});
