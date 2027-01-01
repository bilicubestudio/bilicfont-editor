import { test } from "node:test";
import assert from "node:assert/strict";
import { validateOptions, type ProblemCheck } from "../src/problemChecks.ts";

const checks: ProblemCheck[] = [
  { code: "openContour", label: "Open contour", scope: "glyph", limit: null, unit: null },
  { code: "closePoints", label: "Points too close", scope: "glyph", limit: 2, unit: "units" },
  { code: "nearlyHV", label: "Nearly horizontal", scope: "glyph", limit: 1, unit: "degrees" },
  { code: "kerning", label: "Kerning", scope: "font", limit: null, unit: null },
];

test("with everything on, no check list is sent and empty limits use the default", () => {
  assert.deepEqual(validateOptions(checks, { off: [], limits: { closePoints: " " } }), { checks: undefined, limits: {}, problem: null });
});

test("checks turned off leave the list, and typed limits go along", () => {
  const r = validateOptions(checks, { off: ["kerning"], limits: { closePoints: "3,5", nearlyHV: "0.5" } });
  assert.deepEqual(r.checks, ["openContour", "closePoints", "nearlyHV"]);
  assert.deepEqual(r.limits, { closePoints: 3.5, nearlyHV: 0.5 });
});

test("a limit of a check that is off is not checked; a bad one that is on is named", () => {
  assert.equal(validateOptions(checks, { off: ["nearlyHV"], limits: { nearlyHV: "x" } }).problem, null);
  assert.match(validateOptions(checks, { off: [], limits: { nearlyHV: "-1" } }).problem ?? "", /Nearly horizontal: the limit/);
});
