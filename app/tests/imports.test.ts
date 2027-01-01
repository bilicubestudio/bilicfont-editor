import test from "node:test";
import assert from "node:assert/strict";
import { fileName, importMessage, insertFontMessage, planSummary } from "../src/imports.ts";

const A = { path: "D:\\art\\A.svg", glyph: "A", create: false };
const E = { path: "/art/uni00C9.svg", glyph: "Eacute", unicode: 0xc9, create: true };
const P = { path: "/art/x.pdf", why: "PDF cannot be read here: save the artwork as SVG or EPS" };

test("file names from Windows and POSIX paths", () => {
  assert.equal(fileName(A.path), "A.svg");
  assert.equal(fileName(E.path), "uni00C9.svg");
});

test("the plan summary", () => {
  assert.equal(planSummary([A, E, P]), "2 files will be imported, 1 into new glyphs. 1 file cannot be.");
  assert.equal(planSummary([A]), "1 file will be imported.");
  assert.equal(planSummary([E]), "1 file will be imported, into a new glyph.");
  assert.equal(planSummary([E, { ...E, path: "/b.svg", glyph: "B" }]), "2 files will be imported, all into new glyphs.");
  assert.equal(planSummary([P]), "None of the 1 file can be imported.");
});

test("the message after importing", () => {
  assert.equal(importMessage({ files: [A, E, P], imported: ["A", "Eacute"], created: ["Eacute"] }),
    "Imported 2 outlines, with 1 new glyph. 1 file could not be imported: x.pdf.");
  assert.equal(importMessage({ files: [P], imported: [] }), "Nothing was imported: x.pdf, PDF cannot be read here: save the artwork as SVG or EPS.");
});

test("the message after Insert font", () => {
  assert.equal(insertFontMessage({ added: 3, renamed: {}, subfont: "Extra-Regular" }),
    "Inserted Extra-Regular as a new subfont with 3 glyphs; its features were not brought.");
  assert.match(insertFontMessage({ added: 1, renamed: { A: "A.2" }, subfont: "X" }), /1 glyph got a new name, since another subfont has the name: A → A\.2\.$/);
});
