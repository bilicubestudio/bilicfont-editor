import test from "node:test";
import assert from "node:assert/strict";
import { collectionName, parseSizes, saveAllMessage, ttcMessage } from "../src/output.ts";

test("the Save all message", () => {
  assert.equal(saveAllMessage(0, 0), "Save all: every open font is saved already.");
  assert.equal(saveAllMessage(2, 2), "Saved 2 fonts.");
  assert.equal(saveAllMessage(3, 1), "Saved 1 of 3 fonts; the rest still have unsaved changes.");
});

test("proof sizes as typed", () => {
  assert.deepEqual(parseSizes("12, 18 36;48"), { sizes: [12, 18, 36, 48], problem: null });
  assert.ok(parseSizes("").problem);
  assert.ok(parseSizes("12, 3").problem);
  assert.ok(parseSizes("12.5").problem);
  assert.ok(parseSizes("big").problem);
  assert.ok(parseSizes(Array(31).fill("12").join(" ")).problem);
});

test("the collection file name", () => {
  assert.equal(collectionName(["Bilic Sans", "Bilic Sans"]), "BilicSans.ttc");
  assert.equal(collectionName(["Bilic Sans", "Other"]), "BilicSans-Collection.ttc");
  assert.equal(collectionName([]), "Collection.ttc");
  assert.equal(collectionName(["漢字"]), "Collection.ttc");
});

test("the collection message", () => {
  assert.equal(ttcMessage({ fonts: ["A", "B"], size: 4096, warnings: [] }, "D:\\out\\Fam.ttc"), "Exported 2 fonts as Fam.ttc (4 KB).");
});
