import { test } from "node:test";
import assert from "node:assert/strict";
import { masterLinks } from "../src/masterOverlay.ts";
import type { Contour } from "../src/engine.ts";

const sq = (x: number, s: number): Contour => ({
  closed: true,
  points: [
    { x, y: 0, type: "line" },
    { x, y: s, type: "line" },
    { x: x + s, y: s, type: "line" },
    { x: x + s, y: 0, type: "line" },
  ],
});

test("matching masters pair their points; different structures do not", () => {
  const links = masterLinks([sq(0, 100)], [sq(0, 140)]);
  assert.equal(links?.length, 4);
  assert.deepEqual(links?.[2], [{ x: 100, y: 100 }, { x: 140, y: 140 }]);
  assert.equal(masterLinks([sq(0, 100)], [sq(0, 100), sq(200, 50)]), null);
  const curve: Contour = { closed: true, points: [{ x: 0, y: 0, type: "curve" }, { x: 10, y: 10 }, { x: 20, y: 10 }, { x: 30, y: 0, type: "curve" }, { x: 20, y: -10 }, { x: 10, y: -10 }] };
  assert.equal(masterLinks([sq(0, 100)], [curve]), null);
  // Stroke skeletons are left out on both sides.
  assert.equal(masterLinks([sq(0, 100), { ...sq(0, 10), stroke: true }], [sq(0, 120)])?.length, 4);
});
