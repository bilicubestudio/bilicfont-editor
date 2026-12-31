import { test } from "node:test";
import assert from "node:assert/strict";
import { clampDockWidth, DOCK_WIDTH, storedDockWidth } from "../src/dock/dockWidth.ts";

test("the dock widens and narrows within its limits", () => {
  assert.equal(clampDockWidth(300, 1600), 300);
  assert.equal(clampDockWidth(100, 1600), DOCK_WIDTH.min);
  assert.equal(clampDockWidth(900, 1600), DOCK_WIDTH.max);
});

test("the dock leaves the work area its room, but never goes under its least width", () => {
  assert.equal(clampDockWidth(500, 800), 800 - DOCK_WIDTH.work);
  assert.equal(clampDockWidth(500, 400), DOCK_WIDTH.min);
});

test("a stored width is read safely", () => {
  assert.equal(storedDockWidth(null), DOCK_WIDTH.initial);
  assert.equal(storedDockWidth("abc"), DOCK_WIDTH.initial);
  assert.equal(storedDockWidth("320"), 320);
  assert.equal(storedDockWidth("5000"), DOCK_WIDTH.max);
});
