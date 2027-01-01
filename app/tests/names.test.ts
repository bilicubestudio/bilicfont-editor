import { test } from "node:test";
import assert from "node:assert/strict";
import { nameContour, namePoint, nameProblem, onePickedContour, onePickedPoint } from "../src/editor/names.ts";
import type { Contour } from "../src/engine.ts";

const SQ: Contour[] = [
  { closed: true, points: [{ x: 0, y: 0, type: "line" }, { x: 0, y: 100, type: "line" }, { x: 100, y: 100, type: "line" }] },
  { closed: true, points: [{ x: 200, y: 0, type: "line" }, { x: 200, y: 50, type: "line" }, { x: 250, y: 50, type: "line" }] },
];

test("names are one word, and point names keep clear of the editor's own data", () => {
  assert.equal(nameProblem("", true), null);
  assert.equal(nameProblem("top", true), null);
  assert.match(nameProblem("two words", true)!, /one word/);
  assert.match(nameProblem('a"b', false)!, /one word/);
  assert.match(nameProblem("sk", true)!, /kept for/);
  assert.equal(nameProblem("sk", false), null);
  assert.match(nameProblem("x".repeat(64), false)!, /at most/);
});

test("naming needs one point, or points of one contour", () => {
  assert.deepEqual(onePickedPoint(SQ, new Set(["0:1"])), { ci: 0, pi: 1 });
  assert.equal(onePickedPoint(SQ, new Set(["0:1", "0:2"])), null);
  assert.equal(onePickedContour(SQ, new Set(["1:0", "1:2"])), 1);
  assert.equal(onePickedContour(SQ, new Set(["0:0", "1:0"])), null);
  assert.equal(onePickedContour(SQ, new Set()), null);
});

test("a name is set, changed and taken away, and nothing else moves", () => {
  const named = namePoint(SQ, 0, 1, " top ");
  assert.equal(named[0].points[1].name, "top");
  assert.equal(named[1], SQ[1]);
  assert.equal("name" in namePoint(named, 0, 1, "")[0].points[1], false);
  const bowl = nameContour(SQ, 1, "bowl");
  assert.equal(bowl[1].name, "bowl");
  assert.equal("name" in nameContour(bowl, 1, "")[1], false);
});
