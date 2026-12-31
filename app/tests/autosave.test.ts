import test from "node:test";
import assert from "node:assert/strict";
import { ageText, planAutosave, recoveryKey } from "../src/autosave.ts";

test("unsaved fonts that changed are copied; saved fonts lose their copy; closed fonts are left alone", () => {
  const docs = [
    { id: "f1", dirty: true, changes: 3 }, // never copied
    { id: "f2", dirty: true, changes: 5 }, // copied at 5: unchanged
    { id: "f3", dirty: true, changes: 9 }, // copied at 7: changed since
    { id: "f4", dirty: false, changes: 2 }, // saved since its copy
    { id: "f5", dirty: false, changes: 0 }, // clean, never copied
  ];
  const backed = { f2: { key: "r-f2", changes: 5 }, f3: { key: "r-f3", changes: 7 }, f4: { key: "r-f4", changes: 2 }, f9: { key: "r-f9", changes: 1 } };
  // f9 is no longer open (closed or lost to an engine crash): only an explicit close deletes its copy.
  assert.deepEqual(planAutosave(docs, backed), { save: ["f1", "f3"], discard: ["f4"] });
});

test("keys are safe file names and the age reads plainly", () => {
  assert.equal(recoveryKey("lq3x", "f12"), "lq3x-f12");
  assert.equal(recoveryKey("a b", "f/1"), "a_b-f_1");
  assert.equal(ageText(1000, 1030), "just now");
  assert.equal(ageText(1000, 1060), "1 minute ago");
  assert.equal(ageText(1000, 1000 + 300), "5 minutes ago");
  assert.equal(ageText(1000, 1000 + 7200), "2 hours ago");
});
