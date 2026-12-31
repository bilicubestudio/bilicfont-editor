// Other masters drawn behind the glyph being edited (M15.3), and the lines joining the points that interpolate.
import type { Contour } from "./engine";

/** The on/off-curve run of a contour, as the engine compares it ("o" on-curve, "." off-curve). */
export const contourPattern = (c: Contour) => (c.closed ? "c:" : "o:") + c.points.map((p) => (p.type ? "o" : ".")).join("");

/** Exported contours only: stroke skeletons are editor data. */
export const exported = (cs: Contour[]) => cs.filter((c) => c.stroke !== true);

/**
 * Pairs of matching on-curve points between this outline and another master's, when the two interpolate
 * (same contours, same point runs, same order); null when they do not. A line per pair shows where each point
 * travels, so a start point or contour order that differs shows as crossing lines.
 */
export function masterLinks(current: Contour[], other: Contour[]): [{ x: number; y: number }, { x: number; y: number }][] | null {
  const a = exported(current);
  const b = exported(other);
  if (a.length !== b.length) return null;
  const out: [{ x: number; y: number }, { x: number; y: number }][] = [];
  for (let i = 0; i < a.length; i++) {
    if (contourPattern(a[i]) !== contourPattern(b[i])) return null;
    a[i].points.forEach((p, k) => {
      if (p.type) out.push([{ x: p.x, y: p.y }, { x: b[i].points[k].x, y: b[i].points[k].y }]);
    });
  }
  return out;
}

export interface MasterOutline {
  name: string;
  contours: Contour[];
  /** Matching points, or null when this master does not interpolate with the outline being edited. */
  links: ReturnType<typeof masterLinks>;
}
