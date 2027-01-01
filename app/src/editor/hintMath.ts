// Stem hints from picked points (Hints → Add hint): a horizontal or vertical stem spans the points' lowest to
// highest y (or x); a diagonal stem needs two points on each of its two parallel edges.

export type Stem = [number, number];
/** A diagonal stem: a point on each edge and the unit vector along them, as hints.set takes it. */
export type Diagonal = [number, number, number, number, number, number];
type Pt = { x: number; y: number };

/** [start, width] of the stem through the points, or an error in words. */
export function stemFromPoints(dir: "h" | "v", pts: Pt[]): Stem | string {
  if (pts.length < 2) return "Select two points, one on each edge of the stem.";
  const vals = pts.map((p) => (dir === "h" ? p.y : p.x));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1) {
    return dir === "h"
      ? "The points are at one height: a horizontal hint needs one point on the bottom edge and one on the top."
      : "The points are in one column: a vertical hint needs one point on the left edge and one on the right.";
  }
  return [Math.round(lo), Math.round(hi - lo)];
}

/** The diagonal stem through four points, two on each edge, or an error in words. The pairing whose two lines are
 * closest to parallel (and not one line) is taken, so the points can be picked in any order. */
export function diagonalFromPoints(pts: Pt[]): Diagonal | string {
  if (pts.length !== 4) return "Select four points: two on each edge of the slanted stem.";
  const [a, b, c, d] = pts;
  let best: { e1: [Pt, Pt]; e2: [Pt, Pt]; score: number } | null = null;
  for (const [e1, e2] of [[[a, b], [c, d]], [[a, c], [b, d]], [[a, d], [b, c]]] as [[Pt, Pt], [Pt, Pt]][]) {
    const u1 = unit(e1[0], e1[1]), u2 = unit(e2[0], e2[1]);
    if (!u1 || !u2) continue;
    const cross = Math.abs(u1.x * u2.y - u1.y * u2.x);
    // the distance between the two lines: they must be apart to make a stem
    const apart = Math.abs((e2[0].x - e1[0].x) * u1.y - (e2[0].y - e1[0].y) * u1.x);
    if (apart < 1) continue;
    if (!best || cross < best.score) best = { e1, e2, score: cross };
  }
  if (!best || best.score > 0.1) return "The four points do not lie on two parallel edges.";
  const u = unit(best.e1[0], best.e1[1])!;
  let ux = u.x, uy = u.y;
  if (ux < 0) [ux, uy] = [-ux, -uy];
  if (Math.abs(ux) < 1e-3 || Math.abs(uy) < 1e-3) {
    return "That stem is straight: use a horizontal or vertical hint for it.";
  }
  const [l, r] = [best.e1[0], best.e2[0]];
  const round = (v: number) => Math.round(v * 10000) / 10000;
  return [Math.round(l.x), Math.round(l.y), Math.round(r.x), Math.round(r.y), round(ux), round(uy)];
}

function unit(p: Pt, q: Pt): Pt | null {
  const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy);
  return len < 1 ? null : { x: dx / len, y: dy / len };
}

/** The stems with one more, unless it is there already. */
export function withStem(stems: Stem[], stem: Stem): Stem[] {
  return stems.some(([s, w]) => s === stem[0] && w === stem[1]) ? stems : [...stems, stem].sort((p, q) => p[0] - q[0]);
}
