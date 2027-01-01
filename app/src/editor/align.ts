// Align and distribute. Fully selected contours move as objects, as in Illustrator: a group is one object, and a
// shape with its counters is one (an O's hole stays in it); any other selected point is an object of its own and
// carries its handles along.
import type { Contour } from "../engine.ts";
import { contourKeys, isOn, key, moveSelection, outlineBounds, parseKey, type PointKey } from "./geometry.ts";
import { listObjects } from "./objects.ts";

export type AlignEdge = "left" | "hcenter" | "right" | "bottom" | "vcenter" | "top";
type Box = [number, number, number, number];

interface Item {
  keys: Set<PointKey>;
  box: Box;
}

function items(contours: Contour[], sel: Set<PointKey>): Item[] {
  const byContour = new Map<number, number[]>();
  for (const k of sel) {
    const [ci, pi] = parseKey(k);
    if (contours[ci]?.points[pi]) byContour.set(ci, [...(byContour.get(ci) ?? []), pi]);
  }
  const out: Item[] = [];
  const full = new Set([...byContour].filter(([ci, picked]) => picked.length === contours[ci].points.length).map(([ci]) => ci));
  const push = (indices: number[]) => {
    const box = outlineBounds(indices.map((i) => contours[i]));
    if (box) out.push({ keys: contourKeys(contours, indices), box });
    indices.forEach((i) => full.delete(i));
  };
  // Whole objects first: a group when all of it is picked, else the shapes of it that are (in isolation mode).
  for (const obj of listObjects(contours)) {
    const all = (o: { indices: number[] }) => o.indices.every((i) => full.has(i));
    if (all(obj)) push(obj.indices);
    else if (obj.kind === "group") obj.members.filter(all).forEach((m) => push(m.indices));
  }
  for (const ci of [...full]) push([ci]);
  for (const [ci, picked] of byContour) {
    const c = contours[ci];
    if (picked.length === c.points.length) continue;
    // Loose points: on-curve points are the objects; a lone handle counts only if its anchor is not selected.
    for (const pi of picked) {
      const p = c.points[pi];
      if (!isOn(p) && picked.some((o) => o !== pi && isOn(c.points[o]))) continue;
      out.push({ keys: new Set([key(ci, pi)]), box: [p.x, p.y, p.x, p.y] });
    }
  }
  return out;
}

/** How many objects align and distribute would move: distribute needs three. */
export function alignObjectCount(contours: Contour[], sel: Set<PointKey>): number {
  return items(contours, sel).length;
}

function union(list: Item[]): Box {
  return list.reduce<Box>(
    (b, it) => [Math.min(b[0], it.box[0]), Math.min(b[1], it.box[1]), Math.max(b[2], it.box[2]), Math.max(b[3], it.box[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
}

function moveItems(contours: Contour[], moves: { item: Item; dx: number; dy: number }[]): Contour[] {
  let next = contours;
  for (const { item, dx, dy } of moves) {
    if (Math.round(dx) || Math.round(dy)) next = moveSelection(next, item.keys, Math.round(dx), Math.round(dy));
  }
  return next;
}

/**
 * Line the selected objects up on one edge or center line of their combined bounds; a single object lines up with
 * `glyphBox` instead (the advance width across, baseline to cap height up).
 */
export function alignSelection(contours: Contour[], sel: Set<PointKey>, edge: AlignEdge, glyphBox: Box): Contour[] {
  const list = items(contours, sel);
  if (!list.length) return contours;
  const [x0, y0, x1, y1] = list.length > 1 ? union(list) : glyphBox;
  const target = { left: x0, hcenter: (x0 + x1) / 2, right: x1, bottom: y0, vcenter: (y0 + y1) / 2, top: y1 }[edge];
  const across = edge === "left" || edge === "hcenter" || edge === "right";
  return moveItems(
    contours,
    list.map((item) => {
      const [a0, b0, a1, b1] = item.box;
      const at = { left: a0, hcenter: (a0 + a1) / 2, right: a1, bottom: b0, vcenter: (b0 + b1) / 2, top: b1 }[edge];
      return across ? { item, dx: target - at, dy: 0 } : { item, dx: 0, dy: target - at };
    }),
  );
}

/** Even out the gaps between three or more objects along one axis; the outermost two stay where they are. */
export function distributeSelection(contours: Contour[], sel: Set<PointKey>, axis: "x" | "y"): Contour[] {
  const list = items(contours, sel);
  if (list.length < 3) return contours;
  const [lo, hi] = axis === "x" ? [0, 2] : [1, 3];
  list.sort((a, b) => a.box[lo] + a.box[hi] - (b.box[lo] + b.box[hi]));
  const start = Math.min(...list.map((it) => it.box[lo]));
  const end = Math.max(...list.map((it) => it.box[hi]));
  const sizes = list.reduce((s, it) => s + it.box[hi] - it.box[lo], 0);
  const gap = (end - start - sizes) / (list.length - 1);
  let at = start;
  return moveItems(
    contours,
    list.map((item) => {
      const d = at - item.box[lo];
      at += item.box[hi] - item.box[lo] + gap;
      return axis === "x" ? { item, dx: d, dy: 0 } : { item, dx: 0, dy: d };
    }),
  );
}
