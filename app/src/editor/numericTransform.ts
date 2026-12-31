// Exact values for Rotate, Reflect and Scale, typed in the dialog that Alt+click opens.
import { reflection, rotation, scaling, type Mat } from "./geometry.ts";

export type NumericOp = "rotate" | "reflect" | "scale";

/** What the dialog holds: kept between openings, as in a drawing app. */
export interface NumericValues {
  /** Rotate: degrees, counterclockwise. */
  angle: number;
  /** Reflect: mirror across the horizontal axis, the vertical one, or a line at `axisAngle` degrees. */
  axis: "horizontal" | "vertical" | "angle";
  axisAngle: number;
  /** Scale: one percentage for both directions, or one each. */
  uniform: boolean;
  percent: number;
  percentH: number;
  percentV: number;
}

export const DEFAULT_NUMERIC: NumericValues = { angle: 90, axis: "vertical", axisAngle: 45, uniform: true, percent: 100, percentH: 100, percentV: 100 };

/** The matrix the dialog's values make, or null when they don't make one (a scale of 0%, a value that isn't a number). */
export function numericMatrix(op: NumericOp, v: NumericValues): Mat | null {
  const ok = (...n: number[]) => n.every(Number.isFinite);
  if (op === "rotate") return ok(v.angle) ? rotation(v.angle) : null;
  if (op === "reflect") {
    const deg = v.axis === "horizontal" ? 0 : v.axis === "vertical" ? 90 : v.axisAngle;
    return ok(deg) ? reflection(deg) : null;
  }
  const [h, vv] = v.uniform ? [v.percent, v.percent] : [v.percentH, v.percentV];
  return ok(h, vv) && h !== 0 && vv !== 0 ? scaling(h / 100, vv / 100) : null;
}

/** The Undo label for a numeric transform. */
export function numericLabel(op: NumericOp, copy: boolean): string {
  const name = op === "rotate" ? "Rotate" : op === "reflect" ? "Reflect" : "Scale";
  return copy ? `${name} copy` : name;
}
