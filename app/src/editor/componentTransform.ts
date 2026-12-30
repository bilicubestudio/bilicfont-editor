// A component's transform [xx, xy, yx, yy, dx, dy] (x' = xx·x + yx·y + dx, y' = xy·x + yy·y + dy) read as scale and
// rotation, and changed around a fixed point, so a component scales, turns or flips in place.

type Pt = { x: number; y: number };
export type Matrix = number[];
export type Shape = { scaleX: number; scaleY: number; rotate: number };

const clean = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};

/** Scale (a flip shows as a negative scaleY) and rotation in degrees, counter-clockwise. */
export function readShape(m: Matrix): Shape {
  const [a, b, c, d] = m;
  const scaleX = Math.hypot(a, b);
  if (scaleX < 1e-12) return { scaleX: 0, scaleY: 0, rotate: 0 };
  let sx = scaleX, sy = (a * d - b * c) / scaleX, rot = (Math.atan2(b, a) * 180) / Math.PI;
  // (sx, sy, θ) and (−sx, −sy, θ ± 180) are the same transform: show the one with the smaller angle, so a
  // horizontal flip reads as a negative width rather than a half turn.
  if (Math.abs(rot) > 90 + 1e-9) {
    sx = -sx;
    sy = -sy;
    rot += rot > 0 ? -180 : 180;
  }
  return { scaleX: clean(Math.round(sx * 1e4) / 1e4), scaleY: clean(Math.round(sy * 1e4) / 1e4), rotate: clean(Math.round(rot * 1e4) / 1e4) };
}

const apply = (m: Matrix, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

/** The matrix with a new scale and rotation, keeping `pivot` (in glyph units) where it is. */
export function withShape(m: Matrix, s: Shape, pivot: Pt): Matrix {
  const [a, b, c, d] = m;
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return m;
  // Where the pivot sits in the component's own units, so it can be put back at the same place.
  const lx = (d * (pivot.x - m[4]) - c * (pivot.y - m[5])) / det;
  const ly = (-b * (pivot.x - m[4]) + a * (pivot.y - m[5])) / det;
  const r = (s.rotate * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  // Rotation times scale: x axis scaled by scaleX, y axis by scaleY.
  const n: Matrix = [cos * s.scaleX, sin * s.scaleX, -sin * s.scaleY, cos * s.scaleY, 0, 0];
  const at = apply(n, { x: lx, y: ly });
  n[4] = pivot.x - at.x;
  n[5] = pivot.y - at.y;
  return n.map(clean);
}

/** Mirror the component across a vertical (horizontal flip) or horizontal line through `pivot`. */
export function flipped(m: Matrix, axis: "x" | "y", pivot: Pt): Matrix {
  const [a, b, c, d, e, f] = m;
  const out = axis === "x"
    ? [-a, b, -c, d, 2 * pivot.x - e, f]
    : [a, -b, c, -d, e, 2 * pivot.y - f];
  return out.map(clean);
}
