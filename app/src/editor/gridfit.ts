// Grid fit preview (M20.3): the engine's FreeType result turned into things to draw. A fitted outline comes as
// contours of [x, y, kind] in pixels (kind 1 on the curve, 0 a quadratic control point, 2 a cubic one); the bitmap
// as rows of hex bytes, top down, placed by its left and top pixel.

export type FitPoint = [number, number, 0 | 1 | 2];
export type Segment =
  | { k: "M"; x: number; y: number }
  | { k: "L"; x: number; y: number }
  | { k: "Q"; cx: number; cy: number; x: number; y: number }
  | { k: "C"; c1x: number; c1y: number; c2x: number; c2y: number; x: number; y: number }
  | { k: "Z" };

/** One contour as path segments. Two quadratic controls in a row have an on-curve point between them (TrueType). */
export function contourSegments(pts: FitPoint[]): Segment[] {
  const n = pts.length;
  if (!n) return [];
  let first = pts.findIndex((p) => p[2] === 1);
  const ring: FitPoint[] = [];
  if (first < 0) {
    // Only quadratic controls: start halfway between the first two.
    const [a, b] = [pts[0], pts[1 % n]];
    ring.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1]);
    for (let i = 1; i <= n; i++) ring.push(pts[i % n]);
    first = 0;
  } else {
    for (let i = 0; i <= n; i++) ring.push(pts[(first + i) % n]);
  }
  const out: Segment[] = [{ k: "M", x: ring[0][0], y: ring[0][1] }];
  let i = 1;
  while (i < ring.length) {
    const p = ring[i];
    if (p[2] === 1) {
      out.push({ k: "L", x: p[0], y: p[1] });
      i += 1;
    } else if (p[2] === 2) {
      const c2 = ring[i + 1], end = ring[i + 2];
      if (!c2 || !end) break;
      out.push({ k: "C", c1x: p[0], c1y: p[1], c2x: c2[0], c2y: c2[1], x: end[0], y: end[1] });
      i += 3;
    } else {
      const next = ring[i + 1] ?? ring[0];
      if (next[2] === 1) {
        out.push({ k: "Q", cx: p[0], cy: p[1], x: next[0], y: next[1] });
        i += 2;
      } else {
        out.push({ k: "Q", cx: p[0], cy: p[1], x: (p[0] + next[0]) / 2, y: (p[1] + next[1]) / 2 });
        i += 1;
      }
    }
  }
  out.push({ k: "Z" });
  return out;
}

/** The bitmap's coverage as numbers 0 to 255, row by row (top first). */
export function bitmapRows(rows: string[]): number[][] {
  return rows.map((r) => {
    const out: number[] = [];
    for (let i = 0; i < r.length; i += 2) out.push(parseInt(r.slice(i, i + 2), 16));
    return out;
  });
}

/** Pixels on screen for one pixel of the glyph, so a glyph at ppem fills about `room` screen pixels of height. */
export function cellSize(ppem: number, room = 220): number {
  return Math.max(3, Math.min(28, Math.floor(room / ppem)));
}
