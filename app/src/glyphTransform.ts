// Transform glyphs (M17.12): the steps of the Transform glyphs dialog, applied in order to whole glyphs.

export type StepOp = "move" | "scale" | "rotate" | "skew" | "flip" | "rotate3d";

export interface Step {
  op: StepOp;
  /** move: dx, dy; scale: x, y percent; skew and rotate3d: x, y degrees. */
  x: string;
  y: string;
  /** rotate: degrees. */
  angle: string;
  /** flip: mirror left-right (horizontal) or upside down (vertical). */
  axis: "horizontal" | "vertical";
}

export type Origin = "origin" | "center";

export interface TransformOptions {
  origin: Origin;
  width: boolean;
  kerning: boolean;
  background: boolean;
  round: boolean;
}

export const OPS: { op: StepOp; label: string }[] = [
  { op: "move", label: "Move" },
  { op: "scale", label: "Scale" },
  { op: "rotate", label: "Rotate" },
  { op: "skew", label: "Skew" },
  { op: "flip", label: "Flip" },
  { op: "rotate3d", label: "Rotate in 3D" },
];

export const DEFAULT_OPTIONS: TransformOptions = { origin: "origin", width: true, kerning: false, background: false, round: true };

/** A new step with the values that change nothing yet (scale 100%). */
export function newStep(op: StepOp): Step {
  return { op, x: op === "scale" ? "100" : "0", y: op === "scale" ? "100" : "0", angle: "0", axis: "horizontal" };
}

/** What the two number fields of a step are called, and their unit; null for steps with one or no number. */
export function fieldsOf(op: StepOp): { x: string; y: string; unit: string } | null {
  if (op === "move") return { x: "Horizontal", y: "Vertical", unit: "units" };
  if (op === "scale") return { x: "Horizontal", y: "Vertical", unit: "%" };
  if (op === "skew") return { x: "Horizontal", y: "Vertical", unit: "°" };
  if (op === "rotate3d") return { x: "Around horizontal", y: "Around vertical", unit: "°" };
  return null;
}

const num = (s: string) => {
  const v = Number(s.trim().replace(",", "."));
  return s.trim() !== "" && Number.isFinite(v) ? v : null;
};

/** The glyphs.transform steps, or the first problem with them. */
export function toSteps(steps: Step[]): { steps: Record<string, unknown>[]; problem: string | null } {
  const out: Record<string, unknown>[] = [];
  for (const [i, s] of steps.entries()) {
    const at = steps.length > 1 ? `Step ${i + 1}: ` : "";
    if (s.op === "flip") {
      out.push({ op: "flip", axis: s.axis });
      continue;
    }
    if (s.op === "rotate") {
      const a = num(s.angle);
      if (a === null) return { steps: out, problem: `${at}the angle must be a number.` };
      out.push({ op: "rotate", angle: a });
      continue;
    }
    const x = num(s.x);
    const y = num(s.y);
    if (x === null || y === null) return { steps: out, problem: `${at}both values must be numbers.` };
    if (s.op === "scale" && (x === 0 || y === 0)) return { steps: out, problem: `${at}a scale of 0% would flatten the glyphs.` };
    if (s.op === "rotate3d" && (Math.abs(x) % 180 === 90 || Math.abs(y) % 180 === 90)) return { steps: out, problem: `${at}90° turns the glyphs edge-on.` };
    out.push(s.op === "move" ? { op: "move", dx: x, dy: y } : { op: s.op, x, y });
  }
  if (!out.length) return { steps: out, problem: "Add a step." };
  const still = (s: Record<string, unknown>) =>
    s.op === "move" ? s.dx === 0 && s.dy === 0 : s.op === "scale" ? s.x === 100 && s.y === 100 : s.op === "rotate" ? s.angle === 0 : s.op === "flip" ? false : s.x === 0 && s.y === 0;
  return { steps: out, problem: out.every(still) ? "These steps leave the glyphs as they are." : null };
}
