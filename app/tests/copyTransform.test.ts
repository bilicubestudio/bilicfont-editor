// Alt while dragging with Rotate or Reflect turns copies and leaves the originals, as in drawing apps.
import assert from "node:assert/strict";
import test from "node:test";
import type { Contour } from "../src/engine.ts";
import { contourKeys, rectangleContour, selectionBounds, type PointKey } from "../src/editor/geometry.ts";
import { boxCenter, reflectAround, rotateAround, type Box } from "../src/editor/transform.ts";
import { register } from "node:module";
import type { Drag } from "../src/components/glyphEditor/shared.ts";

// The editor's modules import each other without the .ts ending (Vite adds it); let Node try it too.
register(
  "data:text/javascript," +
    encodeURIComponent(`export async function resolve(s, c, next) {
  try { return await next(s, c); } catch (e) {
    if (e.code !== "ERR_MODULE_NOT_FOUND" || !/^\\.\\.?\\//.test(s) || /\\.[a-z]+$/.test(s)) throw e;
    return next(s + ".ts", c);
  }
}`),
);
// The editor bus keeps its settings in localStorage.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const { createMouseHandlers } = await import("../src/components/glyphEditor/mouse.ts");

type Pt = { x: number; y: number };

/** A stand-in for the glyph editor: its state, and handlers made again after each change, as React would. */
function editor(tool: "rotate" | "reflect") {
  const s = {
    contours: [rectangleContour(0, 0, 100, 50)] as Contour[],
    sel: contourKeys([rectangleContour(0, 0, 100, 50)], [0]) as Set<PointKey>,
    drag: null as Drag | null,
    refPoint: null as Pt | null,
    numeric: null as { op: string; origin: Pt } | null,
    commits: [] as string[],
  };
  const view = { ox: 0, oy: 0, scale: 1 };
  const selBox = (): Box => selectionBounds(s.contours, s.sel)!;
  const handlers = () => {
    const given: Record<string, unknown> = {
      tool, view, contours: s.contours, sel: s.sel, drag: s.drag, refPoint: s.refPoint, selBox: selBox(),
      canvasRef: { current: null }, builderRemove: { current: false }, dragTransform: { current: null },
      guides: { glyph: [], font: [] },
      pos: (e: { clientX: number; clientY: number }) => ({ sx: e.clientX, sy: e.clientY }),
      toFont: (sx: number, sy: number) => ({ x: sx - 200, y: 300 - sy }),
      toScreenPt: (p: Pt) => ({ x: p.x + 200, y: 300 - p.y }),
      setContours: (c: Contour[]) => (s.contours = c),
      setSel: (k: Set<PointKey>) => (s.sel = k),
      setDrag: (d: Drag | null) => (s.drag = d),
      setRefPoint: (p: Pt | null) => (s.refPoint = p),
      setNumeric: (n: { op: string; origin: Pt } | null) => (s.numeric = n),
      commit: (c: Contour[], label: string) => {
        s.contours = c;
        s.commits.push(label);
      },
      transformFor: (d: Extract<Drag, { kind: "transform" }>, f: Pt, e: { shiftKey: boolean }) =>
        d.op === "rotate" ? rotateAround(d.origin, d.from, f, e.shiftKey) : reflectAround(d.origin, f, e.shiftKey),
    };
    // Everything else the handlers ask for does nothing and finds nothing here.
    const ctx = new Proxy(given, { get: (t, k: string) => (k in t ? t[k] : /^(set|hit)|At$|^(remember|zoomAt|commitWidth|moveComponent|changeAnchor|saveGuides|run)/.test(k) ? () => null : undefined) });
    return createMouseHandlers(ctx as never);
  };
  const ev = (p: Pt, alt = false) => ({ clientX: p.x + 200, clientY: 300 - p.y, button: 0, altKey: alt, shiftKey: false, ctrlKey: false, metaKey: false, detail: 1 }) as never;
  return {
    s,
    center: () => boxCenter(selBox()),
    drag(from: Pt, to: Pt, alt: { press: boolean; move: boolean }) {
      handlers().onMouseDown(ev(from, alt.press));
      handlers().onMouseMove(ev({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, alt.move));
      handlers().onMouseMove(ev(to, alt.move));
      handlers().onMouseUp(ev(to, alt.move));
    },
  };
}

// The box is 0..100 × 0..50, its centre (50, 25). A drag from the right edge to the top turns it a quarter.
const quarter = { from: { x: 100, y: 25 }, to: { x: 50, y: 125 } };

test("a plain Rotate drag turns the selection itself", () => {
  const ed = editor("rotate");
  ed.drag(quarter.from, quarter.to, { press: false, move: false });
  assert.equal(ed.s.contours.length, 1);
  assert.deepEqual(ed.s.commits, ["Rotate"]);
});

test("Alt held during a Rotate drag turns a copy and keeps the original", () => {
  const ed = editor("rotate");
  ed.drag(quarter.from, quarter.to, { press: false, move: true });
  assert.equal(ed.s.contours.length, 2);
  assert.deepEqual(ed.s.contours[0].points.map((p) => [p.x, p.y]), rectangleContour(0, 0, 100, 50).points.map((p) => [p.x, p.y]));
  const xs = ed.s.contours[1].points.map((p) => p.x);
  assert.equal(Math.max(...xs) - Math.min(...xs), 50, "the copy stands upright");
  assert.deepEqual(ed.s.commits, ["Rotate copy"]);
  assert.deepEqual([...ed.s.sel].sort(), [...contourKeys(ed.s.contours, [1])].sort(), "the copy is selected");
});

test("Alt held from the press makes a copy too, not the dialog", () => {
  const ed = editor("rotate");
  ed.drag(quarter.from, quarter.to, { press: true, move: true });
  assert.equal(ed.s.contours.length, 2);
  assert.equal(ed.s.numeric, null);
  assert.deepEqual(ed.s.commits, ["Rotate copy"]);
});

test("Alt+click without a drag still opens the dialog", () => {
  const ed = editor("rotate");
  ed.drag(quarter.from, quarter.from, { press: true, move: true });
  assert.equal(ed.s.contours.length, 1);
  assert.equal(ed.s.numeric?.op, "rotate");
  assert.deepEqual(ed.s.commits, []);
});

test("Alt during a Reflect drag mirrors a copy", () => {
  const ed = editor("reflect");
  ed.drag({ x: 50, y: 60 }, { x: 50, y: 120 }, { press: false, move: true });
  assert.equal(ed.s.contours.length, 2);
  assert.deepEqual(ed.s.commits, ["Reflect copy"]);
  const a = ed.s.contours[0].points.map((p) => p.x).sort((x, y) => x - y);
  const b = ed.s.contours[1].points.map((p) => p.x + 0).sort((x, y) => x - y);
  assert.deepEqual(b, a, "mirrored across the vertical axis through the centre");
});
