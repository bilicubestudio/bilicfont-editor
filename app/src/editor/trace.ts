// Auto-trace: turn the dark areas of a bitmap into outlines. Boundary edges between ink and paper are linked into
// loops (ink on the right, so outer loops run clockwise and holes the other way), then each loop is fitted with
// curves the way the pencil fits a stroke.
import type { Contour } from "../engine.ts";
import { reverseContour } from "./geometry.ts";
import { fitPencil } from "./pencil.ts";

type Pt = { x: number; y: number };

/** Ink cells of an RGBA image: darker than `threshold` (0-255) and not transparent. Row 0 is the top. */
export function inkMask(rgba: Uint8ClampedArray, w: number, h: number, threshold: number): Uint8Array {
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3];
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    // Transparent pixels count as paper: blend over white.
    const seen = (lum * a + 255 * (255 - a)) / 255;
    ink[i] = seen < threshold ? 1 : 0;
  }
  return ink;
}

/**
 * The boundary loops of the ink, in grid units with y up (0 at the bottom edge of the grid). Each loop lists its
 * corner vertices once, ink on the right of travel.
 */
export function boundaryLoops(ink: Uint8Array, w: number, h: number): Pt[][] {
  const at = (c: number, r: number) => (c >= 0 && r >= 0 && c < w && r < h ? ink[r * w + c] : 0);
  const key = (x: number, y: number) => y * (w + 1) + x;
  const edges = new Map<number, Pt[]>(); // from vertex -> ends of the unused edges leaving it
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    const k = key(x0, y0);
    const list = edges.get(k);
    if (list) list.push({ x: x1, y: y1 });
    else edges.set(k, [{ x: x1, y: y1 }]);
  };
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (!at(c, r)) continue;
      const top = h - r, bottom = h - r - 1; // y up
      if (!at(c, r - 1)) add(c, top, c + 1, top);
      if (!at(c + 1, r)) add(c + 1, top, c + 1, bottom);
      if (!at(c, r + 1)) add(c + 1, bottom, c, bottom);
      if (!at(c - 1, r)) add(c, bottom, c, top);
    }
  }
  const loops: Pt[][] = [];
  for (const [k0, list0] of edges) {
    while (list0.length) {
      const start = { x: k0 % (w + 1), y: Math.floor(k0 / (w + 1)) };
      const loop: Pt[] = [start];
      let prev = start;
      let cur = list0.pop()!;
      for (let guard = 0; guard < 4 * w * h + 4; guard++) {
        if (cur.x === start.x && cur.y === start.y) break;
        loop.push(cur);
        const outs = edges.get(key(cur.x, cur.y))!;
        // Where two ink cells touch only at a corner, turn right: diagonal neighbours stay apart.
        let pick = 0;
        if (outs.length > 1) {
          const dx = cur.x - prev.x, dy = cur.y - prev.y;
          pick = outs.findIndex((o) => (o.x - cur.x) * dy - (o.y - cur.y) * dx > 0);
          if (pick < 0) pick = 0;
        }
        prev = cur;
        cur = outs.splice(pick, 1)[0];
      }
      loops.push(loop);
    }
  }
  return loops;
}

const signedArea = (p: Pt[]) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length].y - p[(i + 1) % p.length].x * a.y, 0) / 2;

export type TraceOptions = {
  /** Font units per grid cell, and where the grid's bottom-left corner lands in font units. */
  scale: number;
  origin: Pt;
  /** Loops enclosing fewer grid cells than this are dropped as specks. */
  minArea?: number;
  /** How far the curves may stray from the pixel edges, in grid cells. */
  tolerance?: number;
};

/** Trace an ink mask into closed contours in font units: outer contours clockwise, holes counter-clockwise. */
export function traceMask(ink: Uint8Array, w: number, h: number, o: TraceOptions): Contour[] {
  const minArea = o.minArea ?? 6;
  const tol = (o.tolerance ?? 1.2) * o.scale;
  const out: Contour[] = [];
  for (const loop of boundaryLoops(ink, w, h)) {
    const area = signedArea(loop);
    if (Math.abs(area) < minArea) continue;
    // Edge midpoints iron out the pixel staircase; the first one repeats at the end so the stroke closes.
    const mids = loop.map((p, i) => {
      const q = loop[(i + 1) % loop.length];
      return { x: o.origin.x + ((p.x + q.x) / 2) * o.scale, y: o.origin.y + ((p.y + q.y) / 2) * o.scale };
    });
    const c = fitPencil([...mids, mids[0]], tol, o.scale * 2);
    if (!c || !c.closed) continue;
    out.push(area > 0 ? reverseContour(c) : c); // fitPencil runs clockwise; a hole (counter-clockwise loop) turns back
  }
  return out;
}
