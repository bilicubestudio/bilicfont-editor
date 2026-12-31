import { test } from "node:test";
import assert from "node:assert/strict";
import { savedAs, saveKind } from "../src/saveTarget.ts";

test("Save as offers a .bfp project, unless the font is kept as .sfd", () => {
  assert.equal(saveKind(null), "bfp");
  assert.equal(saveKind("D:\\Fonts\\Masa.bfp"), "bfp");
  assert.equal(saveKind("D:\\Fonts\\Masa.SFD"), "sfd");
});

test("the file name keeps the extension typed, or gets the one offered", () => {
  assert.equal(savedAs("D:\\Fonts\\Masa", "bfp"), "D:\\Fonts\\Masa.bfp");
  assert.equal(savedAs("D:\\Fonts\\Masa.sfd", "bfp"), "D:\\Fonts\\Masa.sfd");
  assert.equal(savedAs("D:\\Fonts\\Masa.BFP", "sfd"), "D:\\Fonts\\Masa.BFP");
  assert.equal(savedAs("D:\\Fonts\\Masa.v2", "sfd"), "D:\\Fonts\\Masa.v2.sfd");
});
