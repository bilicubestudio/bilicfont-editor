import test from "node:test";
import assert from "node:assert/strict";
import { defaults, STYLES, toParams } from "../src/styleForm.ts";

const spec = (kind: string) => STYLES.find((s) => s.kind === kind)!;

test("every style dialog starts with values the engine accepts", () => {
  for (const s of STYLES) {
    const { params, problem } = toParams(s, defaults(s.kind, 500));
    assert.equal(problem, null, s.kind);
    assert.ok(s.makes || Object.keys(params).length > 0, s.kind);
  }
});

test("numbers, choices and checkboxes become engine parameters", () => {
  const { params } = toParams(spec("weight"), { amount: "\u221230", counters: "retain", removeOverlap: false });
  assert.deepEqual(params, { amount: -30, counters: "retain", removeOverlap: false });
});

test("empty optional fields are left out so the engine follows the counters", () => {
  const { params } = toParams(spec("condense"), defaults("condense", 500));
  assert.deepEqual(params, { counterScale: 90, counterAdd: 0, correctItalic: true });
});

test("the x-height dialog starts 5% above the font's x-height", () => {
  assert.equal(defaults("xheight", 500).xHeight, "525");
});

test("bad values are reported before anything is sent", () => {
  assert.match(toParams(spec("weight"), { amount: "0", counters: "auto", removeOverlap: true }).problem ?? "", /changes nothing/);
  assert.match(toParams(spec("italic"), { ...defaults("italic", 500), angle: "60" }).problem ?? "", /Slant: from 1 to 45/);
  assert.match(toParams(spec("glyph"), { ...defaults("glyph", 500), counters: "wide" }).problem ?? "", /Counters: write a number/);
});

test("sub/superscript fields left empty follow Font info", () => {
  const { params, problem } = toParams(spec("subsuper"), { kind: "subs", size: "", offset: "-120", stems: "" });
  assert.equal(problem, null);
  assert.deepEqual(params, { kind: "subs", offset: -120 });
});
