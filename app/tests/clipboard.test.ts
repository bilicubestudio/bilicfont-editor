// Copy as SVG, paste from SVG. Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { contoursToSvg, isOwnSvg, placePasted } from "../src/editor/clipboard.ts";
import { bounds, ellipseContour, rectangleContour } from "../src/editor/geometry.ts";

test("contoursToSvg writes a marked SVG with y flipped and a viewBox around the shapes", () => {
  const svg = contoursToSvg([rectangleContour(10, 20, 110, 220)]);
  assert.ok(svg.startsWith("<svg"));
  assert.ok(isOwnSvg(svg));
  assert.match(svg, /viewBox="10 -220 100 200"/);
  assert.match(svg, /d="M10 -20L10 -220L110 -220L110 -20Z"/);
  assert.match(contoursToSvg([ellipseContour(0, 0, 100, 100)]), /C0 -78 /); // curves stay curves
  assert.equal(isOwnSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), false);
});

test("placePasted keeps our own shapes where they were and moves foreign ones to the baseline at x 0", () => {
  const shapes = [rectangleContour(300, 150, 400, 260)];
  assert.deepEqual(placePasted(shapes, true), shapes);
  assert.deepEqual(bounds(placePasted(shapes, false)), [0, 0, 100, 110]);
});
